#!/usr/bin/env node
/**
 * cli.js —— 服务端账号管理（只有能登录服务器 / 打开数据库的人才能创建账号）
 *
 * 用法（在 sync-server 目录）：
 *   npm run user:add -- <用户名> [密码]     创建账号；不写密码则交互输入（隐藏回显）
 *   npm run user:passwd -- <用户名> [密码]  管理员重置密码；该账号所有已登录设备会被强制下线
 *   npm run user:list                       列出全部账号
 *
 * 也可以直接：node --disable-warning=ExperimentalWarning src/cli.js <adduser|passwd|list> ...
 * 数据库路径与服务端一致：优先 DB_PATH（.env 里的也会被 --env-file-if-exists 读入），默认 ./data/sync.db
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { createUser, resetPassword } from './users.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'sync.db');

function askHidden(question) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('当前不是交互终端：请把密码直接写在命令后面，例如 npm run user:add -- alice mypassword'));
      return;
    }
    process.stdout.write(question);
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let buf = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      try {
        stdin.setRawMode(false);
      } catch {
        /* ignore */
      }
      stdin.pause();
    };
    const onData = (chunk) => {
      for (const c of chunk) {
        if (c === '\r' || c === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(buf);
          return;
        }
        if (c === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          process.exit(130);
        }
        if (c === '\u007f' || c === '\b') {
          buf = buf.slice(0, -1);
          continue;
        }
        buf += c;
      }
    };
    stdin.on('data', onData);
  });
}

async function resolvePassword(argvPassword) {
  if (argvPassword !== undefined) return argvPassword;
  const p1 = await askHidden('请输入密码（6–128 位，输入不回显）: ');
  const p2 = await askHidden('请再次输入密码确认: ');
  if (p1 !== p2) throw Object.assign(new Error('两次输入的密码不一致'), { code: 'mismatch' });
  return p1;
}

function usage() {
  console.log(`用法：
  npm run user:add -- <用户名> [密码]     创建账号
  npm run user:passwd -- <用户名> [密码]  重置密码（该账号所有设备需重新登录）
  npm run user:list                       列出账号`);
}

async function main() {
  const [cmd, username, argvPassword] = process.argv.slice(2);
  const names = { adduser: 'adduser', 'user:add': 'adduser', passwd: 'passwd', 'user:passwd': 'passwd', list: 'list', 'user:list': 'list' };
  const action = names[cmd];
  if (!action) {
    usage();
    process.exitCode = cmd ? 1 : 0;
    return;
  }

  const db = openDb(DB_PATH);
  try {
    if (action === 'list') {
      const rows = db.prepare('SELECT id, username, created_at FROM users ORDER BY id').all();
      if (!rows.length) {
        console.log('（还没有账号）用 npm run user:add -- <用户名> 创建');
        return;
      }
      for (const r of rows) {
        console.log(`${String(r.id).padStart(4)}  ${r.username}  创建于 ${new Date(r.created_at).toLocaleString('zh-CN')}`);
      }
      return;
    }

    if (!username) {
      console.error('缺少用户名');
      usage();
      process.exitCode = 1;
      return;
    }

    const password = await resolvePassword(argvPassword);
    if (action === 'adduser') {
      const user = createUser(db, username, password);
      console.log(`已创建账号 ${user.username}（id=${user.id}）。现在可以在扩展「设置 → 同步 → 自建服务」用该账号登录。`);
    } else {
      const user = resetPassword(db, username, password);
      console.log(`已重置 ${user.username} 的密码，该账号此前所有登录均已失效。`);
    }
  } catch (err) {
    console.error(`失败：${err && err.message ? err.message : err}`);
    process.exitCode = 1;
  } finally {
    try {
      db.close();
    } catch {
      /* ignore */
    }
  }
}

main();