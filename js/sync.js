/**
 * sync.js —— 同步总入口：按用户选择的同步方式把调用路由到对应 provider
 *   off     关闭同步
 *   webdav  任意标准 WebDAV 目录（webdav.js）
 *   backend 自建同步服务（sync-backend.js，Node + SQLite，账号密码登录）
 *
 * main.js / settings.js 只认这一层：loadMode / setMode / status / schedulePush / pull / push / autoStart。
 * 两个 provider 各自把凭证存在本机 storage（tinytab.dav / tinytab.backend），切换方式不会丢失配置。
 */

import { storage } from './platform.js';
import * as store from './store.js';
import * as webdav from './webdav.js';
import * as backend from './sync-backend.js';

export const MODES = ['off', 'webdav', 'backend'];

export const HOURLY_MS = 60 * 60 * 1000;
const HOURLY_KEY = 'tinytab.sync.lastHourly';

let mode = 'off';
let hourlyTimer = 0;
let hourlyRunning = false;
let hourlyListenersBound = false;

export function getMode() {
  return mode;
}

export function providerLabel() {
  if (mode === 'webdav') return 'WebDAV';
  if (mode === 'backend') return '自建服务';
  return '同步';
}

export function provider() {
  if (mode === 'webdav') return webdav;
  if (mode === 'backend') return backend;
  return null;
}

/** 启动时调用：加载两边凭证，再读出当前同步方式（旧版本用户自动迁移为 webdav） */
export async function loadMode() {
  await webdav.loadCreds();
  await backend.loadCreds();
  let saved = null;
  try {
    saved = await storage.get(store.SYNC_MODE_KEY);
  } catch {
    saved = null;
  }
  if (MODES.includes(saved)) {
    mode = saved;
  } else {
    mode = webdav.getCreds().url ? 'webdav' : 'off';
    try {
      await storage.set(store.SYNC_MODE_KEY, mode);
    } catch {
      /* ignore */
    }
  }
  return mode;
}

export async function setMode(next) {
  if (!MODES.includes(next)) next = 'off';
  mode = next;
  if (mode !== 'webdav') {
    webdav.stop();
    stopHourlyTimer();
  }
  if (mode !== 'backend') backend.stop();
  try {
    await storage.set(store.SYNC_MODE_KEY, mode);
  } catch {
    /* ignore */
  }
  if (mode === 'webdav' && webdav.getCreds().url) startHourlyTimer();
  return mode;
}

export function isConfigured() {
  if (mode === 'webdav') return !!webdav.getCreds().url;
  if (mode === 'backend') return backend.isLoggedIn();
  return false;
}

export function status() {
  if (mode === 'webdav') return webdav.status();
  if (mode === 'backend') return backend.status();
  return { state: 'off', message: '同步未开启', at: 0 };
}

export function schedulePush() {
  if (!isConfigured()) return;
  provider().schedulePush();
}

export function pull(opts) {
  if (!isConfigured()) return Promise.resolve(false);
  return provider().pull(opts);
}

export function push() {
  if (!isConfigured()) return Promise.resolve(false);
  return provider().push();
}

export async function autoStart() {
  if (!isConfigured()) return Promise.resolve();
  const result = await provider().autoStart();
  if (mode === 'webdav') {
    markHourlyDone();
    startHourlyTimer();
  }
  return result;
}

/* ---------- WebDAV 每小时定时同步 ---------- */

function markHourlyDone(at = Date.now()) {
  try {
    localStorage.setItem(HOURLY_KEY, String(at));
  } catch {
    /* ignore */
  }
}

export function lastHourlyTime() {
  try {
    return Number(localStorage.getItem(HOURLY_KEY) || 0);
  } catch {
    return 0;
  }
}

export function hourlyEnabled() {
  const cfg = store.get();
  return !!(cfg && cfg.settings && cfg.settings.syncHourly !== false);
}

/** 定时同步一次：先拉后推；跨标签页用 localStorage 记录上次时间，避免每次开新标签都请求 */
export async function syncNow() {
  if (mode !== 'webdav' || !isConfigured()) return { skipped: 'off' };
  const result = await webdav.syncNow({ silent: true });
  return { action: result };
}

export async function hourlyTick(force = false) {
  if (mode !== 'webdav' || !isConfigured() || !hourlyEnabled()) return { skipped: 'off' };
  if (hourlyRunning) return { skipped: 'busy' };
  const last = lastHourlyTime();
  if (!force && Date.now() - last < HOURLY_MS) return { skipped: 'not-due' };
  hourlyRunning = true;
  try {
    return await syncNow();
  } catch (err) {
    return { error: err && err.message ? err.message : String(err) };
  } finally {
    hourlyRunning = false;
    markHourlyDone();
  }
}

export function startHourlyTimer() {
  if (hourlyTimer || typeof window === 'undefined') return;
  if (mode !== 'webdav' || !isConfigured()) return;
  // 后台标签页定时器会被节流，每分钟检查一次是否已满一小时
  hourlyTimer = setInterval(() => {
    hourlyTick();
  }, 60 * 1000);
  if (!hourlyListenersBound) {
    hourlyListenersBound = true;
    window.addEventListener('online', () => hourlyTick());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) hourlyTick();
    });
  }
}

export function stopHourlyTimer() {
  if (!hourlyTimer) return;
  clearInterval(hourlyTimer);
  hourlyTimer = 0;
}

export { webdav, backend };