/**
 * webdav.js —— WebDAV 配置同步（替代原 GitHub Gist）
 *
 * 规则：
 * - 单任务串行，不会并发推拉
 * - 本地变更后防抖 1500ms 再推
 * - 失败退避 5s / 15s / 45s，最多 3 次（认证/权限/路径类错误不重试）
 * - 冲突只看 updatedAt，远端更新则覆盖本地
 * - 用户名/密码只存本机 storage（tinytab.dav），不会写进配置与导出文件
 * - 远程只保存轻量配置 JSON；本地壁纸二进制保存在 IndexedDB，不参与同步
 * - 任意 WebDAV 域名通过 optional_host_permissions 在用户点击连接时按 origin 申请访问权限
 */

import { storage } from './platform.js';
import * as store from './store.js';

const RETRY_DELAYS = [5000, 15000, 45000];
const PUSH_DEBOUNCE = 1500;
export const DEFAULT_REMOTE_PATH = 'tinytab/tinytab.json';

const DEFAULT_CREDS = {
  url: '',
  path: DEFAULT_REMOTE_PATH,
  username: '',
  password: '',
  etag: '',
  lastSyncAt: 0
};

let creds = { ...DEFAULT_CREDS };
let pushTimer = 0;
let retryTimer = 0;
let chain = Promise.resolve();
let retryCount = 0;
let statusState = { state: 'off', message: '未配置 WebDAV', at: 0 };

function timeStr() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function status() {
  return statusState;
}

function emit(state, message) {
  statusState = { state, message, at: Date.now() };
  try {
    if (typeof window !== 'undefined' && window.dispatchEvent && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('tinytab:sync', { detail: statusState }));
    }
  } catch {
    /* 非页面环境忽略 */
  }
}

function enqueue(task) {
  chain = chain.then(task, task);
  return chain;
}

export function getCreds() {
  return { ...creds };
}

/** 规范化 WebDAV 目录地址：补 https://、去 query/hash、保证以 / 结尾 */
export function normalizeDavBase(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try {
    u = new URL(s);
  } catch {
    return '';
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  u.search = '';
  u.hash = '';
  let path = u.pathname || '/';
  if (!path.endsWith('/')) path += '/';
  return u.origin + path;
}

export function normalizeRemotePath(raw) {
  let p = String(raw || '').trim();
  p = p.replace(/\\/g, '/');
  const segs = p
    .split('/')
    .map((x) => x.trim())
    .filter((x) => x && x !== '.' && x !== '..');
  if (!segs.length) p = DEFAULT_REMOTE_PATH;
  else p = segs.join('/');
  return p;
}

/** 把目录地址与远程路径拼成目标文件 URL（路径逐段编码） */
export function joinDavUrl(base, path) {
  const normalizedBase = normalizeDavBase(base);
  if (!normalizedBase) return '';
  const normalizedPath = normalizeRemotePath(path);
  const u = new URL(normalizedBase);
  const segs = normalizedPath.split('/').filter(Boolean).map(encodeURIComponent);
  return u.origin + u.pathname + segs.join('/');
}

function directoryUrls(base, path) {
  const normalizedBase = normalizeDavBase(base);
  if (!normalizedBase) return [];
  const normalizedPath = normalizeRemotePath(path);
  const u = new URL(normalizedBase);
  const segs = normalizedPath.split('/').filter(Boolean).map(encodeURIComponent);
  const dirs = [];
  for (let i = 1; i < segs.length; i += 1) {
    dirs.push(u.origin + u.pathname + segs.slice(0, i).join('/') + '/');
  }
  return dirs;
}

function targetUrl() {
  return joinDavUrl(creds.url, creds.path);
}

function authHeader() {
  if (!creds.username && !creds.password) return {};
  try {
    const bytes = new TextEncoder().encode(`${creds.username}:${creds.password}`);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
    return { Authorization: `Basic ${btoa(bin)}` };
  } catch {
    return {};
  }
}

/* ---------- 可选域名权限 ---------- */

function originPattern(rawUrl) {
  try {
    const base = normalizeDavBase(rawUrl);
    if (!base) return '';
    return new URL(base).origin + '/*';
  } catch {
    return '';
  }
}

function permissionContains(pattern) {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.permissions || !chrome.permissions.contains) {
      resolve(true);
      return;
    }
    try {
      chrome.permissions.contains({ origins: [pattern] }, (granted) => {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(!!granted);
      });
    } catch {
      resolve(false);
    }
  });
}

function permissionRequest(pattern) {
  return new Promise((resolve) => {
    if (typeof chrome === 'undefined' || !chrome.permissions || !chrome.permissions.request) {
      resolve(true);
      return;
    }
    try {
      chrome.permissions.request({ origins: [pattern] }, (granted) => {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(!!granted);
      });
    } catch {
      resolve(false);
    }
  });
}

/** 必须在用户点击事件里调用一次，申请访问该 WebDAV 域名的 host 权限 */
export async function requestHostAccess(rawUrl) {
  const pattern = originPattern(rawUrl);
  if (!pattern) throw Object.assign(new Error('WebDAV 地址无效'), { code: 'NO_URL' });
  if (await permissionContains(pattern)) return true;
  return permissionRequest(pattern);
}

async function ensureAccess() {
  const base = normalizeDavBase(creds.url);
  if (!base) throw Object.assign(new Error('未配置 WebDAV 地址'), { code: 'NO_URL' });
  const pattern = originPattern(base);
  if (!(await permissionContains(pattern))) {
    throw Object.assign(new Error('未授权访问该 WebDAV 域名'), { code: 'NO_PERM' });
  }
  return base;
}

/* ---------- 凭证 ---------- */

export async function loadCreds() {
  // 迁移清理：v0.3.x 的 Gist Token 存在 tinytab.creds，已放弃 Gist 同步，读到新版本时顺手删除旧凭证
  try {
    await storage.remove('tinytab.creds');
  } catch {
    /* ignore */
  }
  let raw = null;
  try {
    raw = await storage.get(store.CREDS_KEY);
  } catch {
    raw = null;
  }
  if (raw && typeof raw === 'object') {
    creds = {
      ...DEFAULT_CREDS,
      ...raw,
      url: normalizeDavBase(raw.url || ''),
      path: normalizeRemotePath(raw.path || DEFAULT_REMOTE_PATH),
      username: String(raw.username || ''),
      password: String(raw.password || ''),
      etag: String(raw.etag || ''),
      lastSyncAt: Number(raw.lastSyncAt) || 0
    };
  }
  if (creds.url) emit('idle', creds.lastSyncAt ? '待同步' : '已配置，待首次连接');
  else emit('off', '未配置 WebDAV');
  return getCreds();
}

export async function saveCreds(patch = {}) {
  const prev = { ...creds };
  const next = { ...creds, ...patch };
  next.url = normalizeDavBase(next.url || '');
  next.path = normalizeRemotePath(next.path || DEFAULT_REMOTE_PATH);
  next.username = String(next.username || '');
  next.password = String(next.password || '');
  const endpointChanged =
    next.url !== prev.url || next.path !== prev.path || next.username !== prev.username || next.password !== prev.password;
  if (endpointChanged) {
    next.lastSyncAt = 0;
    next.etag = '';
  }
  creds = next;
  await storage.set(store.CREDS_KEY, creds);
  if (creds.url) emit('idle', creds.lastSyncAt ? '凭证已保存' : '已保存，待首次连接');
  else emit('off', '未配置 WebDAV');
  return getCreds();
}

async function markSynced(etag) {
  creds = { ...creds, lastSyncAt: Date.now(), etag: etag || creds.etag || '' };
  await storage.set(store.CREDS_KEY, creds);
}

/* ---------- 请求 ---------- */

async function davFetch(url, options = {}) {
  await ensureAccess();
  const headers = {
    ...authHeader(),
    ...(options.headers || {})
  };
  try {
    return await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'follow'
    });
  } catch (err) {
    const e = new Error(err && err.message ? err.message : 'network error');
    e.network = true;
    throw e;
  }
}

async function statusError(res, kind) {
  let detail = '';
  try {
    const text = await res.text();
    detail = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  } catch {
    /* ignore */
  }
  const err = new Error(`${res.status}${detail ? ' ' + detail : ''}`);
  err.status = res.status;
  err.kind = kind;
  return err;
}

function describeError(err, kind) {
  if (err && err.code === 'NO_PERM') return '未授权访问该 WebDAV 域名，请在设置中重新点击「保存并连接」并允许';
  if (err && err.code === 'NO_URL') return 'WebDAV 地址无效，请填写 http(s) 目录地址';
  if (err && err.network) return `${kind === 'push' ? '推送' : '拉取'}失败：无法连接 WebDAV（检查地址、网络与 HTTPS 证书）`;
  if (err.status === 401 || err.status === 403) return '用户名或密码错误，或没有文件读写权限';
  if (err.status === 404) return 'WebDAV 地址或远程路径不存在（检查目录地址）';
  if (err.status === 405) return '服务器不允许该操作（请确认地址是 WebDAV 目录，并支持 GET/PUT）';
  if (err.status === 409 || err.status === 412) return '远端目录不存在或被其他设备修改，请重试';
  if (err.status === 507) return 'WebDAV 空间不足（507）';
  return `${kind === 'push' ? '推送' : '拉取'}失败：${err.message}`;
}

function handleFailure(err, kind) {
  const fatal =
    (err && (err.code === 'NO_PERM' || err.code === 'NO_URL')) ||
    [401, 403, 404, 405, 507].includes(err && err.status);
  if (!fatal && retryCount < RETRY_DELAYS.length) {
    const wait = RETRY_DELAYS[retryCount];
    retryCount += 1;
    emit('error', `${describeError(err, kind)}，${Math.round(wait / 1000)}s 后重试`);
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => {
      if (kind === 'push') push();
      else pull();
    }, wait);
    return false;
  }
  retryCount = 0;
  emit('error', describeError(err, kind));
  return false;
}

async function ensureDirs() {
  const dirs = directoryUrls(creds.url, creds.path);
  for (const dir of dirs) {
    // eslint-disable-next-line no-await-in-loop
    const res = await davFetch(dir, { method: 'MKCOL' });
    if ([200, 201, 204, 301, 302, 405, 409].includes(res.status)) continue;
    throw await statusError(res, 'push');
  }
}

async function getRemote() {
  const url = targetUrl();
  if (!url) throw Object.assign(new Error('WebDAV 地址无效'), { code: 'NO_URL' });
  const res = await davFetch(url, { method: 'GET', headers: { Accept: 'application/json' } });
  if (res.status === 404) return null;
  if (!res.ok) throw await statusError(res, 'pull');
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('远端文件不是合法的 JSON');
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.groups)) {
    throw new Error('远端配置格式不正确（缺少 groups）');
  }
  return { data, etag: res.headers.get('etag') || '' };
}

async function putRemote(config) {
  const url = targetUrl();
  if (!url) throw Object.assign(new Error('WebDAV 地址无效'), { code: 'NO_URL' });
  const body = JSON.stringify(config, null, 2);
  const doPut = () =>
    davFetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body
    });
  let res = await doPut();
  if ([404, 409].includes(res.status) && directoryUrls(creds.url, creds.path).length) {
    await ensureDirs();
    res = await doPut();
  }
  if (!res.ok) throw await statusError(res, 'push');
  return res.headers.get('etag') || '';
}

/* ---------- 同步 ---------- */

export function schedulePush() {
  if (!creds.url) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    push();
  }, PUSH_DEBOUNCE);
}

export function push() {
  if (!creds.url) {
    emit('off', '未配置 WebDAV');
    return Promise.resolve(false);
  }
  return enqueue(async () => {
    emit('syncing', '正在推送');
    try {
      const etag = await putRemote(store.get());
      retryCount = 0;
      await markSynced(etag);
      emit('ok', `已推送 ${timeStr()}`);
      return true;
    } catch (err) {
      return handleFailure(err, 'push');
    }
  });
}

/**
 * 拉取远端配置
 * @returns {Promise<true|false|'missing'>} 'missing' 表示远端 404、还没有配置文件
 */
export function pull({ silent = false, force = false } = {}) {
  if (!creds.url) {
    emit('off', '未配置 WebDAV');
    return Promise.resolve(false);
  }
  return enqueue(async () => {
    if (!silent) emit('syncing', '正在拉取');
    try {
      await ensureAccess();
      const remote = await getRemote();
      if (!remote) {
        retryCount = 0;
        emit('idle', '远端暂无配置文件，可点击「立即推送」上传');
        return 'missing';
      }
      const local = store.get();
      const remoteAt = Number(remote.data.updatedAt) || 0;
      const localAt = Number(local.updatedAt) || 0;

      // 首次连接/绑定新地址时强制以远端为准，避免本地种子数据覆盖已有配置
      if (force || remoteAt > localAt) {
        store.replace(remote.data, 'remote');
        await markSynced(remote.etag);
        emit('ok', `已拉取远端配置 ${timeStr()}`);
      } else if (localAt > remoteAt) {
        emit('ok', '本地比远端新');
        schedulePush();
      } else {
        await markSynced(remote.etag);
        emit('ok', `已是最新 ${timeStr()}`);
      }
      retryCount = 0;
      return true;
    } catch (err) {
      return handleFailure(err, 'pull');
    }
  });
}

/**
 * 定时同步一次（先拉后推）：远端比本机新就覆盖本机；否则本地有改动或远端为空就推送
 * @returns {Promise<'pull'|'push'|'same'|false>}
 */
export function syncNow({ silent = false } = {}) {
  if (!creds.url) {
    emit('off', '未配置 WebDAV');
    return Promise.resolve(false);
  }
  return enqueue(async () => {
    if (!silent) emit('syncing', '正在定时同步');
    try {
      await ensureAccess();
      const remote = await getRemote();
      const local = store.get();
      const remoteAt = Number(remote && remote.data && remote.data.updatedAt) || 0;
      const localAt = Number(local.updatedAt) || 0;
      if (remote && remoteAt > localAt) {
        store.replace(remote.data, 'remote');
        await markSynced(remote.etag);
        emit('ok', `已拉取远端配置 ${timeStr()}`);
        return 'pull';
      }
      if (!remote || localAt > remoteAt) {
        const etag = await putRemote(store.get());
        retryCount = 0;
        await markSynced(etag);
        emit('ok', `已推送 ${timeStr()}`);
        return 'push';
      }
      await markSynced(remote.etag);
      emit('ok', `已是最新 ${timeStr()}`);
      return 'same';
    } catch (err) {
      return handleFailure(err, 'push');
    }
  });
}

export async function autoStart() {
  if (!creds.url) {
    emit('off', '未配置 WebDAV');
    return;
  }
  try {
    if (!creds.lastSyncAt) {
      const r = await pull({ silent: true, force: true });
      if (r === 'missing') await push();
    } else {
      await pull({ silent: true });
    }
  } catch {
    /* 状态由 pull/push 内部更新 */
  }
}

export async function disconnect() {
  clearTimeout(pushTimer);
  clearTimeout(retryTimer);
  creds = { ...DEFAULT_CREDS };
  await storage.set(store.CREDS_KEY, creds);
  emit('off', '已断开 WebDAV');
}

/** 停止调度（切换同步方式时由 sync.js 调用，不清凭证） */
export function stop() {
  clearTimeout(pushTimer);
  clearTimeout(retryTimer);
}