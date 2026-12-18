/**
 * db.js —— 使用 Node 22 内置的 node:sqlite（DatabaseSync），零原生依赖、免编译。
 * 只用到 DatabaseSync 的 exec / prepare / get / all / run，表结构与同步契约集中在 SCHEMA。
 *
 * 账号体系：用户名 + 密码（scrypt 加盐哈希），登录成功签发随机 Bearer token（库里只存 sha256）。
 */
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import fs from 'node:fs';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,                   -- scrypt: saltHex:hashHex
  created_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tokens (
  token_hash    TEXT PRIMARY KEY,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    INTEGER NOT NULL,
  last_used_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tokens_user ON tokens(user_id);

CREATE TABLE IF NOT EXISTS sync_docs (
  user_id     INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data        TEXT NOT NULL,
  rev         INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL
);
`;

export function openDb(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  migrateLegacy(db);
  db.exec(SCHEMA);
  return db;
}

/**
 * 旧版本（微信扫码/开发模拟登录）建的库没有 username 列，结构不兼容；
 * 那只是开发期的测试数据，直接重建这几张表（生产数据请自行备份）。
 */
function migrateLegacy(db) {
  const cols = db.prepare('PRAGMA table_info(users)').all();
  if (cols.length && !cols.some((c) => c.name === 'username')) {
    db.exec('DROP TABLE IF EXISTS login_sessions');
    db.exec('DROP TABLE IF EXISTS sync_docs');
    db.exec('DROP TABLE IF EXISTS tokens');
    db.exec('DROP TABLE IF EXISTS users');
  }
}

/** 简单事务包装：node:sqlite 没有 better-sqlite3 的 db.transaction() 辅助 */
export function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw err;
  }
}