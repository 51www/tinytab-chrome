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

let mode = 'off';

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
  if (mode !== 'webdav') webdav.stop();
  if (mode !== 'backend') backend.stop();
  try {
    await storage.set(store.SYNC_MODE_KEY, mode);
  } catch {
    /* ignore */
  }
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

export function autoStart() {
  if (!isConfigured()) return Promise.resolve();
  return provider().autoStart();
}

export { webdav, backend };