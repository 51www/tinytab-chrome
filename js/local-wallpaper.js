/**
 * local-wallpaper.js —— 本地壁纸库（IndexedDB）
 *
 * - 图片上传：自动压缩为最长边 2560px 的高质量 WebP，并生成最长边 480px 的预览图（GIF 保留原始动画）
 * - 视频上传：保留原文件，最长 80MB；抽取首帧作为列表缩略图
 * - 配置里只保存 `local:<id>` 引用；图片/视频二进制不写入 tinytab.config、导出 JSON 或 WebDAV 同步
 * - 首屏快照只镜像小尺寸 preview，避免异步读取 IndexedDB 造成新标签页闪屏
 */

const DB_NAME = 'tinytab-wallpapers';
const DB_VERSION = 1;
const META_STORE = 'meta';
const FILE_STORE = 'files';

export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 80 * 1024 * 1024;
export const MAX_IMAGE_EDGE = 2560;
export const PREVIEW_EDGE = 480;
export const IMAGE_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';
export const VIDEO_ACCEPT = 'video/mp4,video/webm,video/ogg';

let dbPromise = null;
const urlCache = new Map(); // id -> objectURL
const previewCache = new Map(); // id -> dataURL
const metaCache = new Map(); // id -> meta

export function isLocalRef(value) {
  return typeof value === 'string' && /^local:[A-Za-z0-9_-]+$/.test(value);
}

export function localIdOf(ref) {
  return isLocalRef(ref) ? ref.slice(6) : '';
}

export function localRefOf(id) {
  return id ? `local:${id}` : '';
}

function newId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return 'wp-' + crypto.randomUUID();
  return 'wp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined' || (typeof location !== 'undefined' && location.protocol === 'file:')) {
      // file:// 下部分 Chromium 会挂起 indexedDB.open，不等待也不影响主界面启动
      reject(new Error('本地壁纸库需要在扩展页面或 http(s) 页面中使用（file:// 只读预览不支持上传）'));
      return;
    }
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(FILE_STORE)) db.createObjectStore(FILE_STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('本地壁纸库打开失败'));
    req.onblocked = () => reject(new Error('本地壁纸库被其他标签页占用'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function idbGet(storeName, key) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error || new Error('本地壁纸读取失败'));
      })
  );
}

function idbGetAll(storeName) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readonly');
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => reject(req.error || new Error('本地壁纸读取失败'));
      })
  );
}

function idbPut(storeName, value) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve(value);
        tx.onerror = () => reject(tx.error || new Error('本地壁纸保存失败'));
        tx.onabort = () => reject(tx.error || new Error('本地壁纸保存中止'));
      })
  );
}

function idbDelete(storeName, key) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, 'readwrite');
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error || new Error('本地壁纸删除失败'));
      })
  );
}

function revokeId(id) {
  const u = urlCache.get(id);
  if (u) {
    try {
      URL.revokeObjectURL(u);
    } catch {
      /* ignore */
    }
  }
  urlCache.delete(id);
}

/** 同步读取预览图（供首屏快照 / 主题应用使用） */
export function getLocalPreviewSync(refOrId) {
  const id = localIdOf(refOrId) || String(refOrId || '');
  return id ? previewCache.get(id) || '' : '';
}

export function getLocalMetaSync(refOrId) {
  const id = localIdOf(refOrId) || String(refOrId || '');
  return id ? metaCache.get(id) || null : null;
}

/** 同步读取已解析的 objectURL（启动时由 prepareLocalWallpaper 预热） */
export function resolveLocalUrlSync(refOrId) {
  const id = localIdOf(refOrId) || String(refOrId || '');
  return id ? urlCache.get(id) || '' : '';
}

async function ensureUrlForId(id) {
  if (!id) return '';
  if (urlCache.has(id)) return urlCache.get(id);
  const rec = await idbGet(FILE_STORE, id);
  if (!rec || !rec.blob) return '';
  const url = URL.createObjectURL(rec.blob);
  urlCache.set(id, url);
  return url;
}

/** 把配置里的 local:<id> 解析为当前页面可用的 objectURL；失败返回空字符串 */
export async function resolveLocalUrl(refOrId) {
  if (!isLocalRef(refOrId)) return refOrId || '';
  const id = localIdOf(refOrId);
  try {
    return await ensureUrlForId(id);
  } catch {
    return '';
  }
}

/** 启动时预热元数据与预览图缓存（必须在 store.load() 之前调用） */
export async function preloadLocalWallpapers() {
  try {
    const metas = await idbGetAll(META_STORE);
    for (const meta of metas) {
      if (!meta || !meta.id) continue;
      metaCache.set(meta.id, meta);
      if (meta.preview) previewCache.set(meta.id, meta.preview);
    }
    return metas.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch {
    return [];
  }
}

/** 启动时把当前壁纸引用解析为 objectURL，之后 theme.apply 可完全同步渲染 */
export async function prepareLocalWallpaper(wp) {
  if (!wp || typeof wp !== 'object') return '';
  const ref = wp.type === 'video' ? wp.value || wp.video : wp.value;
  if (!isLocalRef(ref)) return '';
  return resolveLocalUrl(ref);
}

export async function listLocalWallpapers() {
  let metas = [];
  try {
    metas = await idbGetAll(META_STORE);
  } catch {
    return [];
  }
  for (const meta of metas) {
    if (!meta || !meta.id) continue;
    metaCache.set(meta.id, meta);
    if (meta.preview) previewCache.set(meta.id, meta.preview);
  }
  return metas.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

/* ---------- 上传处理 ---------- */

function kindOfFile(file) {
  const type = String((file && file.type) || '').toLowerCase();
  if (type.startsWith('image/')) return 'image';
  if (type.startsWith('video/')) return 'video';
  const ext = String((file && file.name) || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  if (ext) {
    if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext[1])) return 'image';
    if (['mp4', 'webm', 'ogv', 'ogg', 'mov', 'm4v'].includes(ext[1])) return 'video';
  }
  return '';
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片解码失败，请换一张 JPG / PNG / WebP / GIF'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas, mime, quality) {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob || null), mime, quality);
    } catch {
      resolve(null);
    }
  });
}

function drawPreview(img, w, h) {
  try {
    const scale = Math.min(1, PREVIEW_EDGE / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, cw, ch);
    const webp = c.toDataURL('image/webp', 0.72);
    if (webp && webp.startsWith('data:image/webp')) return webp;
    return c.toDataURL('image/jpeg', 0.72);
  } catch {
    return '';
  }
}

async function processImage(file) {
  const { img, url } = await loadImage(file);
  try {
    const w = img.naturalWidth || img.width || 1;
    const h = img.naturalHeight || img.height || 1;
    const type = String(file.type || '').toLowerCase();
    const isGif = type === 'image/gif' || /\.gif$/i.test(file.name || '');
    let blob = file;
    let mime = type || 'image/jpeg';

    if (!isGif) {
      const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(w, h));
      const shouldReencode = scale < 1 || file.size > 1.2 * 1024 * 1024 || type !== 'image/webp';
      if (shouldReencode) {
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, cw, ch);
        const out = (await canvasToBlob(canvas, 'image/webp', 0.86)) || (await canvasToBlob(canvas, 'image/jpeg', 0.88));
        if (out && out.size > 0 && (out.size < file.size || scale < 1 || type !== 'image/webp')) {
          blob = out;
          mime = out.type || 'image/webp';
        }
      }
    }

    return { kind: 'image', blob, mime, width: w, height: h, preview: drawPreview(img, w, h) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function extractVideoPreview(blob) {
  return new Promise((resolve) => {
    let url = '';
    let settled = false;
    let timer = 0;
    const cleanup = () => {
      clearTimeout(timer);
      try {
        video.removeAttribute('src');
        video.load();
      } catch {
        /* ignore */
      }
      if (url) URL.revokeObjectURL(url);
    };
    const finish = (data) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(data || '');
    };
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    const draw = () => {
      try {
        const w = video.videoWidth || 1280;
        const h = video.videoHeight || 720;
        const scale = Math.min(1, PREVIEW_EDGE / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        canvas.getContext('2d').drawImage(video, 0, 0, cw, ch);
        const webp = canvas.toDataURL('image/webp', 0.72);
        const data = webp && webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.72);
        finish(data && data.startsWith('data:image') ? data : '');
      } catch {
        finish('');
      }
    };
    timer = setTimeout(() => finish(''), 3000);
    video.onloadeddata = draw;
    video.onseeked = draw;
    video.onerror = () => finish('');
    try {
      url = URL.createObjectURL(blob);
      video.src = url;
      video.load();
    } catch {
      finish('');
    }
  });
}

async function processVideo(file) {
  const type = String(file.type || '').toLowerCase();
  const mime = type || 'video/mp4';
  let width = 0;
  let height = 0;
  let preview = '';
  try {
    preview = await extractVideoPreview(file);
  } catch {
    preview = '';
  }
  return { kind: 'video', blob: file, mime, width, height, preview };
}

/**
 * 导入一张本地图片或视频。返回 meta（不含 blob）。
 * @param {File|Blob} file
 */
export async function importLocalWallpaper(file) {
  if (!file) throw new Error('没有选择文件');
  const kind = kindOfFile(file);
  if (!kind) throw new Error('仅支持 JPG / PNG / WebP / GIF 图片，或 MP4 / WebM / Ogg 视频');
  if (kind === 'image') {
    if (file.size > MAX_IMAGE_BYTES) throw new Error('图片超过 25MB 上限，请压缩后再上传');
    if (!/^(image\/(jpeg|png|webp|gif)|)$/i.test(String(file.type || ''))) {
      throw new Error('图片仅支持 JPG / PNG / WebP / GIF');
    }
  } else {
    if (file.size > MAX_VIDEO_BYTES) throw new Error('视频超过 80MB 上限，请压缩后再上传');
    if (file.type && !/^video\//i.test(file.type)) throw new Error('视频仅支持 MP4 / WebM / Ogg');
  }

  const processed = kind === 'image' ? await processImage(file) : await processVideo(file);
  if (!processed.blob || !processed.blob.size) throw new Error('文件内容为空');

  const id = newId();
  const meta = {
    id,
    name: String(file.name || (kind === 'image' ? '本地图片' : '本地视频')).slice(0, 80),
    kind: processed.kind,
    mime: processed.mime || processed.blob.type || '',
    size: processed.blob.size,
    originalSize: file.size || processed.blob.size,
    width: processed.width || 0,
    height: processed.height || 0,
    preview: processed.preview || '',
    createdAt: Date.now()
  };

  try {
    await idbPut(FILE_STORE, { id, blob: processed.blob, mime: meta.mime });
    await idbPut(META_STORE, meta);
  } catch (err) {
    // 清理半成品记录
    try {
      await idbDelete(FILE_STORE, id);
      await idbDelete(META_STORE, id);
    } catch {
      /* ignore */
    }
    if (err && /quota/i.test(String(err.name || err.message || ''))) {
      throw new Error('本地存储空间不足，请删除不用的本地壁纸后再试');
    }
    throw err;
  }

  metaCache.set(id, meta);
  if (meta.preview) previewCache.set(id, meta.preview);
  return meta;
}

export async function deleteLocalWallpaper(refOrId) {
  const id = localIdOf(refOrId) || String(refOrId || '');
  if (!id) return false;
  revokeId(id);
  previewCache.delete(id);
  metaCache.delete(id);
  try {
    await idbDelete(FILE_STORE, id);
    await idbDelete(META_STORE, id);
  } catch {
    return false;
  }
  return true;
}

export async function downloadLocalWallpaper(refOrId) {
  const id = localIdOf(refOrId) || String(refOrId || '');
  if (!id) throw new Error('本地壁纸不存在');
  const rec = await idbGet(FILE_STORE, id);
  if (!rec || !rec.blob) throw new Error('本地壁纸文件不存在');
  const meta = metaCache.get(id) || (await idbGet(META_STORE, id)) || {};
  const url = URL.createObjectURL(rec.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = meta.name || `tinytab-local-${id}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  return true;
}

export function formatLocalSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}