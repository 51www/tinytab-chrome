/**
 * users.js —— 账号相关纯逻辑（server.js 与 cli.js 共用）
 * 账号只能由管理员在服务端用 CLI 创建；密码用 scrypt + 随机盐哈希存储（格式 scrypt:盐hex:哈希hex）。
 */
import crypto from 'node:crypto';

export const USERNAME_RE = /^[A-Za-z0-9_.\-\u4e00-\u9fa5]{2,32}$/;
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 128;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const salt = Buffer.from(parts[1], 'hex');
  const expect = Buffer.from(parts[2], 'hex');
  if (!salt.length || !expect.length) return false;
  const actual = crypto.scryptSync(password, salt, expect.length);
  return actual.length === expect.length && crypto.timingSafeEqual(actual, expect);
}

export function checkUsername(username) {
  const name = String(username ?? '').trim();
  return USERNAME_RE.test(name) ? { ok: true, username: name } : { ok: false, error: 'invalid_username' };
}

export function checkPassword(password) {
  const p = String(password ?? '');
  return p.length >= PASSWORD_MIN && p.length <= PASSWORD_MAX ? { ok: true, password: p } : { ok: false, error: 'invalid_password' };
}

/** 管理员创建账号；用户名重复时抛出带 code='username_taken' 的错误 */
export function createUser(db, username, password) {
  const u = checkUsername(username);
  if (!u.ok) throw Object.assign(new Error('用户名需为 2–32 位字母、数字、中文或 _ . -'), { code: 'invalid_username' });
  const p = checkPassword(password);
  if (!p.ok) throw Object.assign(new Error('密码长度需为 6–128 位'), { code: 'invalid_password' });
  try {
    const info = db.prepare('INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)').run(u.username, hashPassword(p.password), Date.now());
    return { id: Number(info.lastInsertRowid), username: u.username };
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) throw Object.assign(new Error('用户名已存在'), { code: 'username_taken' });
    throw e;
  }
}

/** 管理员重置密码：更新哈希并吊销该账号所有 token */
export function resetPassword(db, username, password) {
  const u = checkUsername(username);
  if (!u.ok) throw Object.assign(new Error('用户名需为 2–32 位字母、数字、中文或 _ . -'), { code: 'invalid_username' });
  const p = checkPassword(password);
  if (!p.ok) throw Object.assign(new Error('密码长度需为 6–128 位'), { code: 'invalid_password' });
  const row = db.prepare('SELECT id, username FROM users WHERE username = ?').get(u.username);
  if (!row) throw Object.assign(new Error('账号不存在'), { code: 'not_found' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(p.password), row.id);
  db.prepare('DELETE FROM tokens WHERE user_id = ?').run(row.id);
  return { id: row.id, username: row.username };
}