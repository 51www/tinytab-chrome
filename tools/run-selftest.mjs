#!/usr/bin/env node
/**
 * tools/run-selftest.mjs —— 用本机 Chrome 无头运行 tools/selftest.html
 *
 * selftest 需要真实等待 IndexedDB / 异步渲染，用 CDP 在真实时间下轮询结果，比 --virtual-time-budget 稳定。
 * 用法：node tools/run-selftest.mjs
 * 可选：CHROME_PATH 指定浏览器可执行文件；--verbose 输出全部断言。
 */

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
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

function startServer() {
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

async function main() {
  const chrome = findChrome();
  if (!chrome) throw new Error('未找到 Chrome / Edge，请设置 CHROME_PATH');
  const server = await startServer();
  const appPort = server.address().port;
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tinytab-selftest-'));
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
    let id = 0;
    const pending = new Map();
    let exceptions = [];
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m);
        pending.delete(m.id);
      } else if (m.method === 'Runtime.exceptionThrown') {
        exceptions.push(m.params.exceptionDetails.text || 'exception');
      }
    };
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error('CDP 连接失败'));
    });
    const send = (method, params = {}) =>
      new Promise((resolve) => {
        const i = ++id;
        pending.set(i, resolve);
        ws.send(JSON.stringify({ id: i, method, params }));
      });
    await send('Runtime.enable');
    await send('Page.enable');
    await send('Page.navigate', { url: `http://127.0.0.1:${appPort}/tools/selftest.html` });

    let text = '';
    let lastEval = 0;
    for (let i = 0; i < 150; i += 1) {
      await sleep(400);
      if (i - lastEval < 2) continue;
      lastEval = i;
      const r = await send('Runtime.evaluate', {
        expression: 'document.getElementById("out") ? document.getElementById("out").innerText : ""',
        returnByValue: true
      });
      text = (r.result && r.result.result && r.result.result.value) || '';
      if (text.includes('RESULT')) break;
    }

    const lines = text.split(/\r?\n/).filter(Boolean);
    const fails = lines.filter((x) => x.startsWith('FAIL'));
    if (verbose) console.log(lines.join('\n'));
    else if (fails.length) console.log(fails.join('\n'));
    const resultLine = lines.find((x) => x.includes('RESULT')) || lines[lines.length - 1] || '未取得自测结果';
    console.log(resultLine);
    if (exceptions.length) console.log('EXCEPTIONS:', exceptions.join(' | '));
    if (!text.includes('ALL PASS') || fails.length) process.exitCode = 1;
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
    server.close();
    setTimeout(() => {
      try {
        fs.rmSync(profile, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }, 500).unref();
  }
}

main().catch((err) => {
  console.error('selftest runner failed:', err && err.message ? err.message : err);
  process.exit(1);
});