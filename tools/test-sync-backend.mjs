#!/usr/bin/env node
/**
 * tools/test-sync-backend.mjs —— 自建同步服务 × 扩展「自建服务同步」端到端测试
 *
 * 启动真实的 sync-server（临时 SQLite）+ 静态服务器 + 无头 Chrome，在扩展页面（http 预览模式）里
 * 调用 js/sync.js / js/sync-backend.js 走完整链路：管理员建号（CLI 同款函数）→ 无自助注册 → 登录 →
 * 首次空服务端推送 → ETag 304 → 远端更新拉取 → 本地更新冲突重试 → 远端更新冲突覆盖 → 退出登录 →
 * 旧用户自动迁移 → 设置页 UI → 修改密码（本机保持登录、其它设备下线）。
 *
 * 用法：node --disable-warning=ExperimentalWarning tools/test-sync-backend.mjs [--verbose]
 * 可选：CHROME_PATH 指定浏览器可执行文件。
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openDb } from '../sync-server/src/db.js';
import { createApp } from '../sync-server/src/server.js';
import { createUser } from '../sync-server/src/users.js';

const __filename = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(__filename), '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const verbose = process.argv.includes('--verbose');

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium'
  ];
  return candidates.find((p) => fs.existsSync(p)) || '';
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp'
};

function startStaticServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
        const rel = urlPath === '/' ? '/newtab.html' : urlPath;
        const file = path.resolve(ROOT, '.' + rel);
        if (!file.startsWith(ROOT + path.sep) && file !== ROOT) {
          res.writeHead(403);
          res.end('forbidden');
          return;
        }
        if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          res.writeHead(404);
          res.end('not found');
          return;
        }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': 'no-store'
        });
        fs.createReadStream(file).pipe(res);
      } catch {
        res.writeHead(500);
        res.end('server error');
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

async function waitForCdp(portFile) {
  for (let i = 0; i < 100; i += 1) {
    if (fs.existsSync(portFile)) {
      const text = fs.readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
      if (text[0]) return Number(text[0]);
    }
    await sleep(100);
  }
  throw new Error('Chrome DevTools 端口未就绪');
}

let passed = 0;
const failures = [];
function check(cond, name, extra) {
  if (cond) {
    passed += 1;
    if (verbose) console.log(`ok - ${name}`);
  } else {
    failures.push(name);
    console.log(`FAIL - ${name}${extra !== undefined ? ' :: ' + JSON.stringify(extra) : ''}`);
  }
}

async function main() {
  const chrome = findChrome();
  if (!chrome) throw new Error('未找到 Chrome / Edge，请设置 CHROME_PATH');

  // 1) 真实 sync-server（临时 SQLite 文件）
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tinytab-sync-e2e-'));
  const db = openDb(path.join(tmpDir, 'sync.db'));
  // 管理员在服务端建号（与 `npm run user:add -- alice secret123` 走同一个函数）
  createUser(db, 'alice', 'secret123');
  const api = createApp({ db, config: { port: 0 } });
  const apiServer = await new Promise((resolve) => {
    const s = api.listen(0, '127.0.0.1', () => resolve(s));
  });
  const apiBase = `http://127.0.0.1:${apiServer.address().port}`;

  const staticServer = await startStaticServer();
  const appPort = staticServer.address().port;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tinytab-e2e-chrome-'));
  const portFile = path.join(profile, 'DevToolsActivePort');
  const proc = spawn(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank'
    ],
    { stdio: 'ignore' }
  );

  let ws = null;
  try {
    const cdpPort = await waitForCdp(portFile);
    const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
    const page = targets.find((t) => t.type === 'page');
    if (!page) throw new Error('没有可用的页面 target');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    let seq = 0;
    const pending = new Map();
    const exceptions = [];
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m);
        pending.delete(m.id);
      } else if (m.method === 'Runtime.exceptionThrown') {
        exceptions.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || 'exception');
      }
    };
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error('CDP 连接失败'));
    });
    const send = (method, params = {}) =>
      new Promise((resolve) => {
        const i = ++seq;
        pending.set(i, resolve);
        ws.send(JSON.stringify({ id: i, method, params }));
      });
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Page.navigate', { url: `http://127.0.0.1:${appPort}/newtab.html` });

    const evalPage = async (body) => {
      const r = await send('Runtime.evaluate', {
        expression: `(async () => { ${body} })()`,
        awaitPromise: true,
        returnByValue: true
      });
      if (r.result && r.result.exceptionDetails) {
        const d = r.result.exceptionDetails;
        throw new Error(d.exception?.description || d.text || 'page exception');
      }
      return r.result && r.result.result ? r.result.result.value : undefined;
    };

    // 等页面脚本启动完成（sync.loadMode 已在 boot 中调用）
    for (let i = 0; i < 50; i += 1) {
      const ready = await evalPage(`
        const m = await import('/js/sync.js');
        return m.getMode() !== undefined && document.querySelectorAll('.settings-nav').length >= 0;
      `);
      if (ready) break;
      await sleep(200);
    }
    await sleep(800);

    /* ---------- T1 初始状态 ---------- */
    let r = await evalPage(`
      const sync = await import('/js/sync.js');
      window.__sync = sync;
      window.__store = await import('/js/store.js');
      await sync.loadMode();
      return { mode: sync.getMode(), state: sync.status().state, configured: sync.isConfigured() };
    `);
    check(r.mode === 'off' && r.state === 'off' && r.configured === false, 'T1 初始同步方式为 off', r);

    /* ---------- T2 无自助注册；管理员建号后可登录、落盘 ---------- */
    r = await evalPage(`
      const sync = window.__sync; const b = sync.backend; const base = ${JSON.stringify(apiBase)};
      const hasRegister = typeof b.register === 'function';
      let regStatus = 0;
      try {
        regStatus = (await fetch(base + '/api/auth/register', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: 'hacker', password: 'hacker123' })
        })).status;
      } catch {}
      let wrong = '', short = '', badName = '';
      try { await b.login(base, 'alice', 'wrongpass'); } catch (e) { wrong = e.message; }
      try { await b.login(base, 'alice', '123'); } catch (e) { short = e.message; }
      try { await b.login(base, 'a b', 'secret123'); } catch (e) { badName = e.message; }
      const auth = await b.login(base, 'alice', 'secret123');
      await b.applyAuth(base, auth);
      await sync.setMode('backend');
      const raw = JSON.parse(localStorage.getItem('tinytab.backend'));
      return {
        hasRegister, regStatus, wrong, short, badName,
        user: b.getCreds().user, hasToken: !!b.getCreds().token,
        mode: sync.getMode(), state: sync.status().state,
        stored: raw, passwordLeaked: JSON.stringify(raw).includes('secret123'),
        modeStored: JSON.parse(localStorage.getItem('tinytab.syncMode'))
      };
    `);
    check(r.hasRegister === false && r.regStatus === 404, 'T2 扩展无注册入口且服务端无注册接口', { hasRegister: r.hasRegister, regStatus: r.regStatus });
    check(r.wrong === '用户名或密码错误', 'T2 密码错误提示', r.wrong);
    check(r.short === '密码长度需为 6–128 位', 'T2 密码过短提示', r.short);
    check(/用户名/.test(r.badName), 'T2 非法用户名提示', r.badName);
    check(r.user && r.user.username === 'alice' && r.hasToken, 'T2 管理员所建账号登录成功并保存凭证', r.user);
    check(r.stored && !r.passwordLeaked && r.stored.pass === undefined, 'T2 chrome.storage 不保存密码', r.stored);
    check(r.mode === 'backend' && r.modeStored === 'backend', 'T2 当前同步方式切到 backend', r.mode);

    /* ---------- T3 首次拉取（远端为空）→ 推送 ---------- */
    r = await evalPage(`
      const b = window.__sync.backend;
      const first = await b.pull({ force: true });
      const push1 = await b.push();
      const c = b.getCreds(); const st = b.status();
      return { first, push1, rev: c.rev, etag: c.etag, lastSyncAt: c.lastSyncAt > 0, state: st.state, msg: st.message };
    `);
    check(r.first === 'missing', 'T3 新账号首次拉取返回 missing', r.first);
    check(r.push1 === true && r.rev === 1 && r.etag === '"rev-1"' && r.lastSyncAt, 'T3 首次推送成功 rev=1 并记录 ETag', r);
    check(r.state === 'ok' && /已推送/.test(r.msg), 'T3 推送后状态为 ok', r.msg);

    /* ---------- T4 ETag 304 ---------- */
    r = await evalPage(`
      const b = window.__sync.backend;
      const a = await b.pull();
      const b2 = await b.pull();
      return { a, b2, msg: b.status().message };
    `);
    check(r.a === true && r.b2 === true && /已是最新/.test(r.msg), 'T4 带 If-None-Match 命中 304 显示已是最新', r);

    /* ---------- 工具：Node 侧模拟另一台设备 ---------- */
    const token = await evalPage(`return window.__sync.backend.getCreds().token;`);
    const authHeaders = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const serverGet = async () => (await fetch(`${apiBase}/api/sync`, { headers: { Authorization: `Bearer ${token}` } })).json();
    const serverPut = async (baseRev, doc) => {
      const res = await fetch(`${apiBase}/api/sync`, {
        method: 'PUT',
        headers: authHeaders,
        body: JSON.stringify({ baseRev, data: doc })
      });
      return { status: res.status, json: await res.json() };
    };

    /* ---------- T5 另一台设备更新 → 本机拉取覆盖 ---------- */
    let remote = await serverGet();
    let doc = { ...remote.data, updatedAt: Date.now() + 100000 };
    doc.settings = { ...doc.settings, theme: 'dark' };
    let put = await serverPut(remote.rev, doc);
    check(put.status === 200 && put.json.rev === 2, 'T5 模拟设备 B 推送成功 rev=2', put);

    r = await evalPage(`
      const sync = window.__sync;
      const ok = await sync.backend.pull({ force: true });
      const c = sync.backend.getCreds();
      return { ok, theme: window.__store.get().settings.theme, rev: c.rev, etag: c.etag, msg: sync.backend.status().message };
    `);
    check(r.ok === true && r.theme === 'dark' && r.rev === 2 && r.etag === '"rev-2"', 'T5 拉取后应用远端配置并同步 rev/etag', r);
    check(/已拉取远端配置/.test(r.msg), 'T5 状态文案提示已拉取', r.msg);

    /* ---------- T6 乐观锁冲突：本地更新（updatedAt 更新）→ 重试成功 ---------- */
    put = await serverPut(2, { ...doc, updatedAt: 1, settings: { ...doc.settings, theme: 'sepia' } });
    check(put.status === 200 && put.json.rev === 3, 'T6 模拟设备 B 抢先写入 rev=3（updatedAt 很旧）', put);

    r = await evalPage(`
      const sync = window.__sync; const b = sync.backend;
      window.__store.update('settings', (cfg) => { cfg.settings.theme = 'light'; });
      b.stop(); // 取消防抖自动推送，改由下面手动推
      const push = await b.push();
      const st = b.status();
      return { push, theme: window.__store.get().settings.theme, rev: b.getCreds().rev, state: st.state, msg: st.message };
    `);
    check(r.push === true && r.theme === 'light' && r.rev === 4 && r.state === 'ok', 'T6 冲突后本地较新→带新 rev 重试成功 rev=4', r);
    let serverDoc = await serverGet();
    check(serverDoc.rev === 4 && serverDoc.data.settings.theme === 'light', 'T6 服务端最终为本地较新内容', serverDoc.data.settings.theme);

    /* ---------- T7 乐观锁冲突：远端更新 → 以远端为准 ---------- */
    put = await serverPut(4, { ...serverDoc.data, updatedAt: Date.now() + 500000, settings: { ...serverDoc.data.settings, theme: 'ocean' } });
    check(put.status === 200 && put.json.rev === 5, 'T7 模拟设备 B 写入 rev=5（updatedAt 最新）', put);

    r = await evalPage(`
      const sync = window.__sync; const b = sync.backend;
      window.__store.update('settings', (cfg) => { cfg.settings.theme = 'forest'; });
      b.stop();
      const push = await b.push();
      const st = b.status();
      return { push, theme: window.__store.get().settings.theme, rev: b.getCreds().rev, state: st.state, msg: st.message };
    `);
    check(r.push === true && r.theme === 'ocean' && r.rev === 5 && r.state === 'ok', 'T7 冲突后远端较新→采用远端配置 rev=5', r);
    check(/已拉取/.test(r.msg), 'T7 状态文案提示已拉取远端更新', r.msg);

    /* ---------- T8 退出登录：吊销 token、清本机凭证 ---------- */
    const oldToken = token;
    r = await evalPage(`
      const sync = window.__sync; const b = sync.backend;
      await b.logout();
      const c = b.getCreds();
      return { logged: b.isLoggedIn(), token: c.token, base: c.baseUrl, state: b.status().state, raw: JSON.parse(localStorage.getItem('tinytab.backend')) };
    `);
    check(r.logged === false && !r.token && !r.base && r.state === 'off', 'T8 退出登录清空本机凭证', r);
    let res = await fetch(`${apiBase}/api/me`, { headers: { Authorization: `Bearer ${oldToken}` } });
    check(res.status === 401, 'T8 旧 token 已被服务端吊销', res.status);
    res = await fetch(`${apiBase}/api/sync`);
    check(res.status === 401, 'T8 未带 token 访问同步接口 401', res.status);

    /* ---------- T9 同账号重新登录（多设备模拟）→ 拉回云端配置 ---------- */
    r = await evalPage(`
      const sync = window.__sync; const b = sync.backend; const base = ${JSON.stringify(apiBase)};
      window.__store.update('settings', (cfg) => { cfg.settings.theme = 'vineyard'; });
      const auth = await b.login(base, 'alice', 'secret123');
      await b.applyAuth(base, auth);
      const r1 = await b.pull({ force: true });
      const c = b.getCreds();
      return { r1, theme: window.__store.get().settings.theme, rev: c.rev, etag: c.etag, user: c.user };
    `);
    check(r.r1 === true && r.theme === 'ocean' && r.rev === 5 && r.etag === '"rev-5"' && r.user.username === 'alice', 'T9 重新登录后强制以云端为准并同步 rev', r);

    /* ---------- T10 旧版本升级自动迁移 + 关闭同步 ---------- */
    r = await evalPage(`
      const sync = window.__sync;
      localStorage.removeItem('tinytab.syncMode');
      localStorage.setItem('tinytab.dav', JSON.stringify({ url: 'https://dav.example.com/dav/', path: 'tinytab/tinytab.json' }));
      const m1 = await sync.loadMode();
      const cfg1 = sync.isConfigured();
      await sync.setMode('off');
      const off = { mode: sync.getMode(), state: sync.status().state, msg: sync.status().message, cfg: sync.isConfigured() };
      const stored = JSON.parse(localStorage.getItem('tinytab.syncMode'));
      localStorage.removeItem('tinytab.dav');
      await sync.webdav.disconnect();
      return { m1, cfg1, off, stored };
    `);
    check(r.m1 === 'webdav' && r.cfg1 === true, 'T10 老 WebDAV 用户无 syncMode 时自动迁移为 webdav', r);
    check(r.off.mode === 'off' && r.off.state === 'off' && r.off.cfg === false && r.off.msg === '同步未开启' && r.stored === 'off', 'T10 关闭同步后状态与落盘正确', r.off);

    /* ---------- T11 设置页 UI：同步分区、方式切换、面板显隐、账号回填 ---------- */
    r = await evalPage(`
      const sync = window.__sync; const b = sync.backend; const base = ${JSON.stringify(apiBase)};
      const auth = await b.login(base, 'alice', 'secret123');
      await b.applyAuth(base, auth);
      await b.pull({ force: true });
      await sync.setMode('backend');
      const settings = await import('/js/settings.js');
      settings.openDrawer();
      await new Promise((r) => setTimeout(r, 300));
      const navBtn = [...document.querySelectorAll('.settings-nav-item')].find((x) => x.textContent.trim() === '同步');
      navBtn && navBtn.click();
      await new Promise((r) => setTimeout(r, 100));
      const pane = (n) => document.querySelector('.sync-pane[data-pane="' + n + '"]');
      const vis = (n) => { const el = pane(n); return !!el && !el.hidden && el.offsetParent !== null; };
      const before = { dav: vis('webdav'), backend: vis('backend'), modePressed: document.querySelector('[data-seg="syncMode"] button[aria-pressed="true"]')?.dataset.value };
      const segBtns = [...document.querySelectorAll('[data-seg="syncMode"] button')];
      const segLabels = segBtns.map((x) => x.dataset.value + ':' + x.textContent);
      segBtns.find((x) => x.dataset.value === 'webdav').click();
      await new Promise((r) => setTimeout(r, 200));
      const mid = { dav: vis('webdav'), backend: vis('backend'), mode: sync.getMode(), pressed: document.querySelector('[data-seg="syncMode"] button[aria-pressed="true"]')?.dataset.value };
      segBtns.find((x) => x.dataset.value === 'backend').click();
      await new Promise((r) => setTimeout(r, 200));
      const afterBack = { dav: vis('webdav'), backend: vis('backend'), mode: sync.getMode() };
      const beBase = document.querySelector('[data-backend="baseUrl"]')?.value;
      const beUser = document.querySelector('[data-backend="username"]')?.value;
      const account = document.querySelector('.sync-account')?.textContent || '';
      const line = document.querySelector('.sync-line')?.textContent || '';
      return { before, segLabels, mid, afterBack, beBase, beUser, account, line, base };
    `);
    check(r.segLabels.join(',') === 'off:关闭,webdav:WebDAV,backend:自建服务', 'T11 同步方式分段控件 3 项', r.segLabels);
    check(r.before.backend === true && r.before.dav === false && r.before.modePressed === 'backend', 'T11 backend 模式下只显示自建服务面板', r.before);
    check(r.mid.mode === 'webdav' && r.mid.dav === true && r.mid.backend === false && r.mid.pressed === 'webdav', 'T11 点击 WebDAV 切换面板', r.mid);
    check(r.afterBack.mode === 'backend' && r.afterBack.backend === true && r.afterBack.dav === false, 'T11 切回自建服务', r.afterBack);
    check(r.beBase === r.base && r.beUser === 'alice', 'T11 设置页回填服务地址与用户名', { base: r.beBase, user: r.beUser });
    check(/当前账号：alice/.test(r.account), 'T11 显示当前账号信息', r.account);
    check(r.line.length > 0, 'T11 状态行有文案', r.line);

    /* ---------- T12 设置页 UI 登录流程：退出登录 → 表单登录 → 自动同步 ---------- */
    r = await evalPage(`
      const sync = window.__sync; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const pane = document.querySelector('.sync-pane[data-pane="backend"]');
      const findBtn = (text) => [...pane.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
      findBtn('退出登录').click();
      await sleep(400);
      const afterLogout = { logged: sync.backend.isLoggedIn(), accountHidden: document.querySelector('.sync-account').hidden };
      const baseInput = document.querySelector('[data-backend="baseUrl"]');
      const userInput = document.querySelector('[data-backend="username"]');
      const passInput = document.querySelector('[data-backend="password"]');
      baseInput.value = ${JSON.stringify(apiBase)};
      userInput.value = 'alice';
      passInput.value = 'secret123';
      findBtn('登录').click();
      for (let i = 0; i < 40 && !sync.backend.isLoggedIn(); i += 1) await sleep(100);
      await sleep(600);
      return {
        afterLogout,
        logged: sync.backend.isLoggedIn(),
        passCleared: passInput.value === '',
        passwordStored: JSON.stringify(JSON.parse(localStorage.getItem('tinytab.backend'))).includes('secret123'),
        theme: window.__store.get().settings.theme,
        account: document.querySelector('.sync-account')?.textContent || '',
        line: document.querySelector('.sync-line')?.textContent || '',
        lineState: document.querySelector('.sync-line')?.dataset.state || '',
        rev: sync.backend.getCreds().rev
      };
    `);
    check(r.afterLogout.logged === false && r.afterLogout.accountHidden === true, 'T12 设置页「退出登录」生效并隐藏账号行', r.afterLogout);
    check(r.logged === true && r.passCleared === true && r.passwordStored === false, 'T12 设置页表单登录成功、密码框清空且不落盘', r);
    check(r.theme === 'ocean' && r.rev === 5, 'T12 登录后自动拉取云端配置', { theme: r.theme, rev: r.rev });
    check(/当前账号：alice/.test(r.account) && r.lineState === 'ok', 'T12 登录后账号行与状态行更新', { account: r.account, line: r.line, lineState: r.lineState });

    /* ---------- T13 设置页「修改密码」：原密码校验 → 改密成功 → 其它设备下线、本机保持登录 ---------- */
    // 模拟另一台设备用旧密码登录拿到 token
    let otherRes = await fetch(`${apiBase}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'secret123' })
    });
    const otherToken = (await otherRes.json()).token;
    check(otherRes.status === 200 && !!otherToken, 'T13 预置另一台设备的登录 token', otherRes.status);

    r = await evalPage(`
      const sync = window.__sync; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const pane = document.querySelector('.sync-pane[data-pane="backend"]');
      const toastEl = document.getElementById('toast');
      const findBtn = (text) => [...pane.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
      const toggleBtn = [...document.querySelectorAll('.sync-account button')].find((b) => b.textContent.trim() === '修改密码');
      const beforeHidden = document.querySelector('.sync-pwd').hidden;
      toggleBtn.click();
      await sleep(60);
      const openedHidden = document.querySelector('.sync-pwd').hidden;
      const oldInput = document.querySelector('[data-backend="oldPassword"]');
      const newInput = document.querySelector('[data-backend="newPassword"]');

      // 1) 原密码填错：报错且保持登录、不关闭面板
      oldInput.value = 'wrong-old';
      newInput.value = 'Newpass123';
      findBtn('确认修改').click();
      for (let i = 0; i < 30 && !(toastEl.textContent || '').includes('原密码不正确'); i += 1) await sleep(100);
      const wrongToast = toastEl.textContent;
      const afterWrong = { logged: sync.backend.isLoggedIn(), pwdHidden: document.querySelector('.sync-pwd').hidden };

      // 2) 新密码太短：本地直接拦截
      oldInput.value = 'secret123';
      newInput.value = '123';
      findBtn('确认修改').click();
      await sleep(100);
      const shortToast = toastEl.textContent;

      // 3) 正确修改
      oldInput.value = 'secret123';
      newInput.value = 'Newpass123';
      findBtn('确认修改').click();
      for (let i = 0; i < 40 && !document.querySelector('.sync-pwd').hidden; i += 1) await sleep(100);
      await sleep(200);
      return {
        beforeHidden, openedHidden,
        wrongToast, afterWrong, shortToast,
        doneToast: toastEl.textContent,
        pwdHidden: document.querySelector('.sync-pwd').hidden,
        oldCleared: oldInput.value === '' && newInput.value === '',
        logged: sync.backend.isLoggedIn(),
        passwordStored: JSON.stringify(JSON.parse(localStorage.getItem('tinytab.backend'))).includes('Newpass123'),
        state: sync.backend.status().state,
        account: document.querySelector('.sync-account')?.textContent || ''
      };
    `);
    check(r.beforeHidden === true && r.openedHidden === false, 'T13 点「修改密码」展开改密表单', r);
    check(r.wrongToast === '原密码不正确' && r.afterWrong.logged === true && r.afterWrong.pwdHidden === false, 'T13 原密码错误提示且不退出登录', r);
    check(r.shortToast === '新密码长度需为 6–128 位', 'T13 新密码过短本地校验提示', r.shortToast);
    check(r.pwdHidden === true && r.oldCleared === true && r.logged === true && r.passwordStored === false, 'T13 改密成功后面板收起、输入清空、不落盘、保持登录', r);
    check(r.state === 'ok' && /当前账号：alice/.test(r.account), 'T13 改密后同步状态与账号行正常', { state: r.state, account: r.account });

    // 服务端：其它设备 token 已吊销；旧密码不能登录；新密码可登录
    res = await fetch(`${apiBase}/api/me`, { headers: { Authorization: `Bearer ${otherToken}` } });
    check(res.status === 401, 'T13 其它设备 token 被吊销', res.status);
    res = await fetch(`${apiBase}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'secret123' })
    });
    check(res.status === 401, 'T13 旧密码不能登录', res.status);
    res = await fetch(`${apiBase}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'alice', password: 'Newpass123' })
    });
    check(res.status === 200, 'T13 新密码可登录', res.status);

    r = await evalPage(`
      const sync = window.__sync; const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      const pane = document.querySelector('.sync-pane[data-pane="backend"]');
      const findBtn = (text) => [...pane.querySelectorAll('button')].find((b) => b.textContent.trim() === text);
      findBtn('退出登录').click();
      await sleep(400);
      document.querySelector('[data-backend="baseUrl"]').value = ${JSON.stringify(apiBase)};
      document.querySelector('[data-backend="username"]').value = 'alice';
      document.querySelector('[data-backend="password"]').value = 'Newpass123';
      findBtn('登录').click();
      for (let i = 0; i < 40 && !sync.backend.isLoggedIn(); i += 1) await sleep(100);
      await sleep(600);
      return { logged: sync.backend.isLoggedIn(), theme: window.__store.get().settings.theme, rev: sync.backend.getCreds().rev, state: sync.backend.status().state };
    `);
    check(r.logged === true && r.theme === 'ocean' && r.rev === 5 && r.state === 'ok', 'T13 退出后用新密码在设置页重新登录并拉回云端配置', r);

    if (exceptions.length) {
      console.log('PAGE EXCEPTIONS:', exceptions.join(' | '));
      failures.push('page exceptions');
    }
    console.log(`\n${failures.length ? 'RESULT FAIL' : 'RESULT ALL PASS'}  通过 ${passed} / 失败 ${failures.length}`);
    if (failures.length) process.exitCode = 1;
  } finally {
    try {
      ws && ws.close();
    } catch {
      /* ignore */
    }
    try {
      proc.kill();
    } catch {
      /* ignore */
    }
    apiServer.close();
    staticServer.close();
    try {
      db.close();
    } catch {
      /* ignore */
    }
    setTimeout(() => {
      for (const dir of [profile, tmpDir]) {
        try {
          fs.rmSync(dir, { recursive: true, force: true });
        } catch {
          /* ignore */
        }
      }
    }, 500).unref();
  }
}

main().catch((err) => {
  console.error('e2e failed:', err && err.stack ? err.stack : err);
  process.exit(1);
});