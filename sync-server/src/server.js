/**
 * server.js —— TinyTab 自建同步服务（Express + SQLite）
 *
 * 账号：不开放自助注册，只能由管理员在服务端用 src/cli.js 创建（见 users.js）
 * 认证：POST /api/auth/login 换取 Bearer token（库中只存 sha256）；登录后可 POST /api/auth/password 修改自己的密码
 * 同步：GET/PUT /api/sync，按 rev 做乐观锁（PUT 带 baseRev，不一致返回 409 + 最新文档），ETag 支持 304
 */
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, withTransaction } from './db.js';
import { hashPassword, verifyPassword, checkUsername, checkPassword } from './users.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NOW = () => Date.now();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
const etagOf = (rev) => `"rev-${rev}"`;

/* ------------------------------ 登录失败限流（内存） ------------------------------ */

const FAIL_WINDOW_MS = 10 * 60 * 1000;
const FAIL_MAX = 10;

function createLimiter() {
  const hits = new Map();
  const prune = (key, now) => {
    const list = (hits.get(key) || []).filter((t) => now - t < FAIL_WINDOW_MS);
    if (list.length) hits.set(key, list);
    else hits.delete(key);
    return list;
  };
  return {
    blocked(key) {
      return prune(key, NOW()).length >= FAIL_MAX;
    },
    fail(key) {
      const list = prune(key, NOW());
      list.push(NOW());
      hits.set(key, list);
      if (hits.size > 5000) hits.delete(hits.keys().next().value);
    },
    reset(key) {
      hits.delete(key);
    },
  };
}

/* ------------------------------ App ------------------------------ */

export function createApp({ db, config = {} }) {
  const app = express();
  const limiter = createLimiter();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // CORS：扩展页面（chrome-extension:// 或本地预览的 http origin）需要；Bearer token 不放 cookie，允许任意 origin
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      req.headers['access-control-request-headers'] || 'Authorization, Content-Type, If-None-Match'
    );
    res.setHeader('Access-Control-Expose-Headers', 'ETag');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });
  app.use(express.json({ limit: '512kb' }));

  /* ---------- 预编译语句 ---------- */

  const stmt = {
    userByUsername: db.prepare('SELECT id, username, password_hash FROM users WHERE username = ?'),
    userById: db.prepare('SELECT id, username, password_hash FROM users WHERE id = ?'),
    updatePassword: db.prepare('UPDATE users SET password_hash = ? WHERE id = ?'),
    deleteOtherTokens: db.prepare('DELETE FROM tokens WHERE user_id = ? AND token_hash <> ?'),
    insertToken: db.prepare('INSERT INTO tokens (token_hash, user_id, created_at) VALUES (?, ?, ?)'),
    tokenByHash: db.prepare(
      'SELECT t.user_id, u.username FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?'
    ),
    touchToken: db.prepare('UPDATE tokens SET last_used_at = ? WHERE token_hash = ?'),
    deleteToken: db.prepare('DELETE FROM tokens WHERE token_hash = ?'),
    getDoc: db.prepare('SELECT rev, updated_at, data FROM sync_docs WHERE user_id = ?'),
    upsertDoc: db.prepare(
      `INSERT INTO sync_docs (user_id, data, rev, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, rev = excluded.rev, updated_at = excluded.updated_at`
    ),
  };

  function issueToken(user) {
    const token = newToken();
    stmt.insertToken.run(sha256(token), user.id, NOW());
    return { token, user: { id: user.id, username: user.username } };
  }

  function requireAuth(req, res, next) {
    const h = req.headers.authorization || '';
    const m = /^Bearer\s+(.+)$/i.exec(h);
    if (!m) return res.status(401).json({ error: 'missing_token' });
    const hash = sha256(m[1].trim());
    const row = stmt.tokenByHash.get(hash);
    if (!row) return res.status(401).json({ error: 'invalid_token' });
    stmt.touchToken.run(NOW(), hash);
    req.user = { id: row.user_id, username: row.username };
    req.tokenHash = hash;
    next();
  }

  /* ---------- 账号：登录 / 改密 / 退出（不提供自助注册，账号由服务端 CLI 创建） ---------- */

  function readCredentials(req) {
    const username = String(req.body?.username ?? '').trim();
    const password = String(req.body?.password ?? '');
    if (!checkUsername(username).ok) return { error: 'invalid_username' };
    if (!checkPassword(password).ok) return { error: 'invalid_password' };
    return { username, password };
  }

  app.post('/api/auth/login', (req, res) => {
    const cred = readCredentials(req);
    if (cred.error) return res.status(400).json({ error: cred.error });
    const key = `${req.ip || ''}|${cred.username.toLowerCase()}`;
    if (limiter.blocked(key)) return res.status(429).json({ error: 'too_many_attempts' });
    const row = stmt.userByUsername.get(cred.username);
    if (!row || !verifyPassword(cred.password, row.password_hash)) {
      limiter.fail(key);
      return res.status(401).json({ error: 'invalid_credentials' });
    }
    limiter.reset(key);
    res.json(issueToken({ id: row.id, username: row.username }));
  });

  // 登录后修改自己的密码：校验原密码 → 更新哈希 → 吊销该账号其它设备的 token（当前设备保持登录）
  app.post('/api/auth/password', requireAuth, (req, res) => {
    const oldPassword = String(req.body?.oldPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    if (!checkPassword(newPassword).ok) return res.status(400).json({ error: 'invalid_password' });
    const key = `pwd|${req.ip || ''}|${req.user.username.toLowerCase()}`;
    if (limiter.blocked(key)) return res.status(429).json({ error: 'too_many_attempts' });
    const row = stmt.userById.get(req.user.id);
    if (!row || !oldPassword || !verifyPassword(oldPassword, row.password_hash)) {
      limiter.fail(key);
      return res.status(401).json({ error: 'invalid_old_password' });
    }
    if (oldPassword === newPassword) return res.status(400).json({ error: 'same_password' });
    limiter.reset(key);
    stmt.updatePassword.run(hashPassword(newPassword), req.user.id);
    stmt.deleteOtherTokens.run(req.user.id, req.tokenHash);
    res.json({ ok: true });
  });

  app.post('/api/auth/logout', requireAuth, (req, res) => {
    stmt.deleteToken.run(req.tokenHash);
    res.json({ ok: true });
  });

  /* ---------- 业务接口 ---------- */

  app.get('/api/me', requireAuth, (req, res) => {
    const row = stmt.getDoc.get(req.user.id);
    res.json({
      user: req.user,
      rev: row?.rev ?? 0,
      updatedAt: row?.updated_at ?? 0,
    });
  });

  // 拉取
  app.get('/api/sync', requireAuth, (req, res) => {
    const row = stmt.getDoc.get(req.user.id);
    const rev = row?.rev ?? 0;
    const etag = etagOf(rev);
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    res.json({ rev, updatedAt: row?.updated_at ?? 0, data: row ? JSON.parse(row.data) : {} });
  });

  // 推送（乐观锁：baseRev 必须等于服务端当前 rev，否则 409 并带回最新文档）
  app.put('/api/sync', requireAuth, (req, res) => {
    const baseRev = req.body?.baseRev;
    const data = req.body?.data;
    if (!Number.isInteger(baseRev) || baseRev < 0) return res.status(400).json({ error: 'bad_base_rev' });
    if (!data || typeof data !== 'object' || Array.isArray(data)) return res.status(400).json({ error: 'bad_data' });

    const tx = withTransaction(db, () => {
      const row = stmt.getDoc.get(req.user.id);
      const curRev = row?.rev ?? 0;
      if (baseRev !== curRev) {
        return { conflict: true, rev: curRev, updatedAt: row?.updated_at ?? 0, data: row ? JSON.parse(row.data) : {} };
      }
      const newRev = curRev + 1;
      const ts = NOW();
      stmt.upsertDoc.run(req.user.id, JSON.stringify(data), newRev, ts);
      return { conflict: false, rev: newRev, updatedAt: ts };
    });

    if (tx.conflict) {
      res.setHeader('ETag', etagOf(tx.rev));
      return res.status(409).json(tx);
    }
    res.setHeader('ETag', etagOf(tx.rev));
    res.json({ rev: tx.rev, updatedAt: tx.updatedAt });
  });

  app.get('/healthz', (_req, res) => res.json({ ok: true, name: 'tinytab-sync' }));

  // JSON 解析失败 / 请求体过大 统一返回 JSON
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'payload_too_large' });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'bad_json' });
    console.error('[tinytab-sync] error:', err);
    res.status(500).json({ error: 'internal_error' });
  });

  return app;
}

/* ------------------------------ 启动入口 ------------------------------ */

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const config = {
    port: Number(process.env.PORT) || 8787,
    dbPath: process.env.DB_PATH || path.join(__dirname, '..', 'data', 'sync.db'),
  };
  const db = openDb(config.dbPath);
  const app = createApp({ db, config });
  app.listen(config.port, () => {
    console.log(`[tinytab-sync] http://localhost:${config.port}  账号密码登录 · SQLite: ${path.resolve(config.dbPath)}`);
  });
}