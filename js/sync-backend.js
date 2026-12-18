/**
 * sync-backend.js —— 自建同步服务（Node + SQLite，账号密码登录）
 *
 * 与 webdav.js 同构的对外接口（status / getCreds / saveCreds / pull / push / schedulePush / autoStart / disconnect），
 * 由 sync.js 按当前同步方式路由调用；不一致处只有两点：
 * - 认证：账号由管理员在服务端用 CLI 创建（不开放注册）；这里只做登录换 Bearer token（只存本机 storage 的 tinytab.backend），
 *   不保存密码；登录后可调用 changePassword 修改自己的密码（其它设备会被服务端强制下线）
 * - 冲突：服务端按 rev 做乐观锁（409 返回最新文档），这里再按 updatedAt 谁新谁赢，与 WebDAV 规则保持一致
 *
 * 规则：
 * - 单任务串行，不会并发推拉
 * - 本地变更后防抖 1500ms 再推
 * - 失败退避 5s / 15s / 45s，最多 3 次（认证/权限/路径/超限类错误不重试）
 * - 任意自建服务域名通过 optional_host_permissions 在用户点击「登录」时按 origin 申请访问权限
 */

import { storage } from './platform.js';
import * as store from './store.js';

const RETRY_DELAYS = [5000, 15000, 45000];
const PUSH_DEBOUNCE = 1500;

const DEFAULT_CREDS = {
  baseUrl: '',
  token: '',
  user: null,
  rev: 0,
  etag: '',
  lastSyncAt: 0
};

let creds = { ...DEFAULT_CREDS };
let pushTimer = 0;
let retryTimer = 0;
let chain = Promise.resolve();
let retryCount = 0;
let statusState = { state: 'off', message: '未登录自建服务', at: 0 };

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

export function isLoggedIn() {
  return !!(creds.baseUrl && creds.token);
}

/** 把登录返回的 { token, user } 存成当前凭证（不保存密码） */
export async function applyAuth(baseUrl, auth) {
  return saveCreds({ baseUrl, token: auth.token, user: auth.user });
}

/** 规范化服务地址：补协议（localhost/内网用 http，其余默认 https）、去 query/hash、去尾部斜杠 */
export function normalizeBaseUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    const local = /^(localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?(\/|$)/i.test(s);
    s = (local ? 'http://' : 'https://') + s;
  }
  let u;
  try {
    u = new URL(s);
  } catch {
    return '';
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  u.search = '';
  u.hash = '';
  const pathname = (u.pathname || '/').replace(/\/+$/, '');
  return u.origin + pathname;
}

/* ---------- 可选域名权限 ---------- */

function originPattern(rawUrl) {
  try {
    const base = normalizeBaseUrl(rawUrl);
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

/** 必须在用户点击事件里调用一次，申请访问该服务域名的 host 权限 */
export async function requestHostAccess(rawUrl) {
  const pattern = originPattern(rawUrl);
  if (!pattern) throw Object.assign(new Error('服务地址无效'), { code: 'NO_URL' });
  if (await permissionContains(pattern)) return true;
  return permissionRequest(pattern);
}

async function ensureAccess() {
  const base = normalizeBaseUrl(creds.baseUrl);
  if (!base) throw Object.assign(new Error('未配置服务地址'), { code: 'NO_URL' });
  if (!creds.token) throw Object.assign(new Error('未登录自建服务'), { code: 'AUTH' });
  const pattern = originPattern(base);
  if (!(await permissionContains(pattern))) {
    throw Object.assign(new Error('未授权访问该服务域名'), { code: 'NO_PERM' });
  }
  return base;
}

/* ---------- 凭证 ---------- */

export async function loadCreds() {
  let raw = null;
  try {
    raw = await storage.get(store.BACKEND_KEY);
  } catch {
    raw = null;
  }
  if (raw && typeof raw === 'object') {
    creds = {
      ...DEFAULT_CREDS,
      ...raw,
      baseUrl: normalizeBaseUrl(raw.baseUrl || ''),
      token: String(raw.token || ''),
      user: raw.user && typeof raw.user === 'object' ? raw.user : null,
      rev: Number(raw.rev) || 0,
      etag: String(raw.etag || ''),
      lastSyncAt: Number(raw.lastSyncAt) || 0
    };
  }
  if (isLoggedIn()) emit('idle', creds.lastSyncAt ? '待同步' : '已登录，待首次同步');
  else emit('off', '未登录自建服务');
  return getCreds();
}

export async function saveCreds(patch = {}) {
  const prev = { ...creds };
  const next = { ...creds, ...patch };
  next.baseUrl = normalizeBaseUrl(next.baseUrl || '');
  next.token = String(next.token || '');
  next.user = next.user && typeof next.user === 'object' ? next.user : null;
  const endpointChanged = next.baseUrl !== prev.baseUrl || next.token !== prev.token;
  if (endpointChanged) {
    next.lastSyncAt = 0;
    next.etag = '';
    next.rev = 0;
  }
  creds = next;
  await storage.set(store.BACKEND_KEY, creds);
  if (isLoggedIn()) emit('idle', creds.lastSyncAt ? '凭证已保存' : '已登录，待首次同步');
  else emit('off', '未登录自建服务');
  return getCreds();
}

async function markSynced(rev, etag) {
  creds = {
    ...creds,
    rev: Number.isFinite(Number(rev)) ? Number(rev) : creds.rev,
    etag: etag || creds.etag || '',
    lastSyncAt: Date.now()
  };
  await storage.set(store.BACKEND_KEY, creds);
}

export function stop() {
  clearTimeout(pushTimer);
  clearTimeout(retryTimer);
}

export async function disconnect() {
  stop();
  retryCount = 0;
  creds = { ...DEFAULT_CREDS };
  await storage.set(store.BACKEND_KEY, creds);
  emit('off', '已断开自建服务');
}

/** 退出登录：尽力通知服务端吊销 token，再清本机凭证 */
export async function logout() {
  const { baseUrl, token } = creds;
  if (baseUrl && token) {
    try {
      await fetch(`${baseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
        credentials: 'omit'
      });
    } catch {
      /* 网络失败也照常清本机 */
    }
  }
  await disconnect();
}

/* ---------- 账号登录 / 修改密码（设置页直接调用） ---------- */

const AUTH_ERROR_TEXT = {
  invalid_credentials: '用户名或密码错误',
  invalid_username: '用户名需为 2–32 位字母、数字、中文或 _ . -',
  invalid_password: '密码长度需为 6–128 位',
  invalid_old_password: '原密码不正确',
  same_password: '新密码不能与原密码相同',
  invalid_token: '登录已失效，请重新登录',
  too_many_attempts: '尝试次数过多，请 10 分钟后再试',
  payload_too_large: '请求内容过大'
};

async function authRequest(rawBaseUrl, path, body, token = '') {
  const base = normalizeBaseUrl(rawBaseUrl);
  if (!base) throw Object.assign(new Error('服务地址无效'), { code: 'NO_URL' });
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(`${base}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      cache: 'no-store',
      credentials: 'omit'
    });
  } catch {
    throw Object.assign(new Error('无法连接同步服务（检查地址、网络与证书）'), { network: true });
  }
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  if (!res.ok) {
    const code = json && json.error ? String(json.error) : '';
    const err = new Error(AUTH_ERROR_TEXT[code] || `服务端返回 HTTP ${res.status}`);
    err.status = res.status;
    err.code = code || 'AUTH_FAILED';
    throw err;
  }
  return json;
}

/** 登录 → { token, user: { id, username } }（账号只能由管理员在服务端创建） */
export async function login(rawBaseUrl, username, password) {
  return authRequest(rawBaseUrl, '/api/auth/login', { username, password });
}

/** 登录后修改自己的密码：成功后本机 token 继续有效，其它设备的登录会被服务端吊销 */
export async function changePassword(rawBaseUrl, token, oldPassword, newPassword) {
  const out = await authRequest(rawBaseUrl, '/api/auth/password', { oldPassword, newPassword }, token);
  return !!(out && out.ok);
}

/** 拉一次当前用户信息（校验 token 是否还有效） */
export async function fetchMe(rawBaseUrl, token) {
  const base = normalizeBaseUrl(rawBaseUrl);
  const res = await fetch(`${base}/api/me`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    credentials: 'omit'
  });
  if (!res.ok) throw new Error(`获取用户信息失败 HTTP ${res.status}`);
  return res.json(); // { user:{id,username}, rev, updatedAt }
}

/* ---------- 请求 ---------- */

async function apiFetch(path, options = {}) {
  await ensureAccess();
  const headers = { ...(options.headers || {}) };
  if (creds.token) headers.Authorization = `Bearer ${creds.token}`;
  try {
    return await fetch(`${creds.baseUrl}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body,
      cache: 'no-store',
      credentials: 'omit'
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
  if (err && err.code === 'NO_PERM') return '未授权访问该服务域名，请重新点击「登录」并允许访问';
  if (err && err.code === 'NO_URL') return '服务地址无效，请填写 http(s) 开头的地址';
  if (err && err.code === 'AUTH') return '登录已失效，请重新登录';
  if (err && err.network) return `${kind === 'push' ? '推送' : '拉取'}失败：无法连接同步服务（检查地址、网络与证书）`;
  if (err && err.status === 401) return '登录已失效，请重新登录';
  if (err && err.status === 403) return '没有权限访问该同步服务（403）';
  if (err && err.status === 404) return '服务端接口不存在（检查服务地址是否正确）';
  if (err && err.status === 413) return '配置过大，超出服务端限制（512KB）';
  return `${kind === 'push' ? '推送' : '拉取'}失败：${err.message}`;
}

function handleFailure(err, kind) {
  const fatal =
    (err && (err.code === 'NO_PERM' || err.code === 'NO_URL' || err.code === 'AUTH')) ||
    [400, 401, 403, 404, 413].includes(err && err.status);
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

/* ---------- 远端读写 ---------- */

async function getRemote(conditional) {
  const headers = { Accept: 'application/json' };
  if (conditional && creds.etag) headers['If-None-Match'] = creds.etag;
  const res = await apiFetch('/api/sync', { headers });
  if (res.status === 304) return { notModified: true };
  if (res.status === 401) throw Object.assign(new Error('登录已失效'), { status: 401 });
  if (!res.ok) throw await statusError(res, 'pull');
  const json = await res.json();
  const data = json && json.data;
  const valid = data && typeof data === 'object' && Array.isArray(data.groups);
  return {
    notModified: false,
    rev: Number(json && json.rev) || 0,
    etag: res.headers.get('etag') || '',
    data: valid ? data : null
  };
}

async function putRemote() {
  const local = store.get();
  const res = await apiFetch('/api/sync', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ baseRev: creds.rev || 0, data: local })
  });
  if (res.status === 409) {
    let conflict = null;
    try {
      conflict = await res.json();
    } catch {
      conflict = null;
    }
    return {
      conflict: true,
      rev: Number(conflict && conflict.rev) || creds.rev || 0,
      etag: res.headers.get('etag') || '',
      data: conflict ? conflict.data : null
    };
  }
  if (!res.ok) throw await statusError(res, 'push');
  let out = null;
  try {
    out = await res.json();
  } catch {
    out = null;
  }
  return {
    conflict: false,
    rev: Number(out && out.rev) || (creds.rev || 0) + 1,
    etag: res.headers.get('etag') || ''
  };
}

/* ---------- 同步 ---------- */

export function schedulePush() {
  if (!isLoggedIn()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    push();
  }, PUSH_DEBOUNCE);
}

export function push() {
  if (!isLoggedIn()) {
    emit('off', '未登录自建服务');
    return Promise.resolve(false);
  }
  return enqueue(async () => {
    emit('syncing', '正在推送');
    try {
      await ensureAccess();
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const local = store.get();
        // eslint-disable-next-line no-await-in-loop
        const r = await putRemote();
        if (!r.conflict) {
          await markSynced(r.rev, r.etag);
          retryCount = 0;
          emit('ok', `已推送 ${timeStr()}`);
          return true;
        }
        // 409：远端已被其它设备更新。按 updatedAt 谁新谁赢（与 WebDAV 规则一致）
        const remote = r.data;
        if (remote && Array.isArray(remote.groups)) {
          const remoteAt = Number(remote.updatedAt) || 0;
          const localAt = Number(local.updatedAt) || 0;
          if (remoteAt > localAt) {
            store.replace(remote, 'remote');
            await markSynced(r.rev, r.etag);
            retryCount = 0;
            emit('ok', `远端有更新，已拉取 ${timeStr()}`);
            return true;
          }
        }
        // 本地更新：记住远端 rev 后再推一次
        creds = { ...creds, rev: r.rev };
        await storage.set(store.BACKEND_KEY, creds);
      }
      throw new Error('冲突重试多次仍未成功');
    } catch (err) {
      return handleFailure(err, 'push');
    }
  });
}

/**
 * 拉取远端配置
 * @returns {Promise<true|false|'missing'>} 'missing' 表示远端还没有配置（首次使用）
 */
export function pull({ silent = false, force = false } = {}) {
  if (!isLoggedIn()) {
    emit('off', '未登录自建服务');
    return Promise.resolve(false);
  }
  return enqueue(async () => {
    if (!silent) emit('syncing', '正在拉取');
    try {
      await ensureAccess();
      const remote = await getRemote(!force);
      if (remote.notModified) {
        retryCount = 0;
        await markSynced(creds.rev, creds.etag);
        emit('ok', `已是最新 ${timeStr()}`);
        return true;
      }
      if (!remote.data) {
        await markSynced(remote.rev, remote.etag);
        retryCount = 0;
        emit('idle', '远端暂无配置，可点击「立即推送」上传本地配置');
        return 'missing';
      }
      const local = store.get();
      const remoteAt = Number(remote.data.updatedAt) || 0;
      const localAt = Number(local.updatedAt) || 0;

      // 首次连接/绑定新服务时强制以远端为准，避免本地种子数据覆盖已有配置
      if (force || remoteAt > localAt) {
        store.replace(remote.data, 'remote');
        await markSynced(remote.rev, remote.etag);
        emit('ok', `已拉取远端配置 ${timeStr()}`);
      } else if (localAt > remoteAt) {
        await markSynced(remote.rev, remote.etag); // 记下远端 rev，推送时 baseRev 才能对上
        emit('ok', '本地比远端新');
        schedulePush();
      } else {
        await markSynced(remote.rev, remote.etag);
        emit('ok', `已是最新 ${timeStr()}`);
      }
      retryCount = 0;
      return true;
    } catch (err) {
      return handleFailure(err, 'pull');
    }
  });
}

export async function autoStart() {
  if (!isLoggedIn()) {
    emit('off', '未登录自建服务');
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