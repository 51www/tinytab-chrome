/**
 * wallpaper.js —— 壁纸源、壁纸库应用（F2）、收藏 / 下载 / 随机 / 自动切换
 * G2 必应 · G3 Unsplash（Picsum 开放接口）· G4 Wallhaven · G5 deepin（GitHub 仓库）· G6 360（接口不可用，占位提示）
 * G11 收藏 · G12 下载 · G13 4K · G14 自动切换 · G15 随机 · G7/G16 由 theme.js 应用
 */

import * as store from './store.js';
import { el, svgIcon, toast } from './ui.js';
import { openUrl, storage, pickFile } from './platform.js';
import {
  isLocalRef,
  localRefOf,
  localIdOf,
  listLocalWallpapers,
  importLocalWallpaper,
  deleteLocalWallpaper,
  downloadLocalWallpaper,
  resolveLocalUrl,
  formatLocalSize,
  IMAGE_ACCEPT,
  VIDEO_ACCEPT
} from './local-wallpaper.js';

const LAST_ROTATE_KEY = 'tinytab.wallpaperRotatedAt';

export const SOURCES = [
  { id: 'bing', name: '必应', desc: '每日一图（cn.bing.com）', available: true },
  { id: 'picsum', name: 'Unsplash', desc: 'Lorem Picsum 的 Unsplash 图库', available: true },
  { id: 'deepin', name: 'deepin', desc: '深度桌面壁纸仓库（GitHub）', available: true },
  { id: 'wallhaven', name: 'Wallhaven', desc: '全球壁纸站（当前网络可能不可达）', available: true },
  { id: '360', name: '360 壁纸', desc: '暂无公开接口，已挂起', available: false }
];

const LABELS = {
  bing: '必应壁纸',
  picsum: 'Unsplash',
  deepin: 'deepin 壁纸',
  wallhaven: 'Wallhaven',
  '360': '360 壁纸',
  image: '图片 URL',
  color: '纯色',
  gradient: '渐变',
  video: '动态视频',
  local: '本地壁纸'
};

export function sourceLabel(id) {
  return LABELS[id] || id || '壁纸';
}

/* ---------- 列表拉取 ---------- */

async function fetchJSON(url, timeout = 12000) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : 0;
  try {
    const res = await fetch(url, { signal: ctrl ? ctrl.signal : undefined, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

const listCache = new Map();
const LIST_TTL = 10 * 60 * 1000;

async function fetchBing(fourK) {
  const j = await fetchJSON('https://cn.bing.com/HPImageArchive.aspx?format=js&idx=0&n=8&mkt=zh-CN');
  const images = (j && j.images) || [];
  return images.map((img) => {
    const m = String(img.url || '').match(/id=([^&]+)/);
    const idBase = m ? m[1].replace(/_\d+x\d+(\.[a-z]+)$/i, '') : '';
    const base = `https://cn.bing.com${img.url || ''}`;
    return {
      id: img.hsh || idBase,
      source: 'bing',
      title: img.title || '必应每日一图',
      thumb: base,
      url: base,
      hd: idBase ? `https://cn.bing.com/th?id=${idBase}_UHD&w=3840&h=2160` : base,
      copyright: img.copyright || ''
    };
  });
}

async function fetchPicsum(fourK) {
  const page = 1 + Math.floor(Math.random() * 8);
  const j = await fetchJSON(`https://picsum.photos/v2/list?page=${page}&limit=24`);
  return (Array.isArray(j) ? j : []).map((p) => ({
    id: String(p.id),
    source: 'picsum',
    title: p.author || `Photo #${p.id}`,
    thumb: `https://picsum.photos/id/${p.id}/480/270`,
    url: fourK ? `https://picsum.photos/id/${p.id}/3840/2160` : `https://picsum.photos/id/${p.id}/1920/1080`,
    hd: `https://picsum.photos/id/${p.id}/3840/2160`,
    page: p.url
  }));
}

let deepinTreeCache = null;

async function fetchDeepin(fourK) {
  if (!deepinTreeCache) {
    const j = await fetchJSON('https://api.github.com/repos/linuxdeepin/deepin-wallpapers/git/trees/master?recursive=1', 15000);
    deepinTreeCache = (j && j.tree) || [];
  }
  const rows = deepinTreeCache.filter((t) => {
    if (t.type !== 'blob') return false;
    if (!/\.(jpe?g|png)$/i.test(t.path)) return false;
    if (/thumbnail|solidwallpapers|\.github/i.test(t.path)) return false;
    if (!/^(deepin|nonfree)\//.test(t.path)) return false;
    if (fourK && (t.size || 0) < 1.2 * 1024 * 1024) return false;
    return true;
  });
  return rows.slice(0, 40).map((t) => {
    const url = `https://raw.githubusercontent.com/linuxdeepin/deepin-wallpapers/master/${t.path.split('/').map(encodeURIComponent).join('/')}`;
    const name = t.path.split('/').pop().replace(/\.[a-z]+$/i, '').replace(/[-_]+/g, ' ');
    return { id: t.path, source: 'deepin', title: name, thumb: url, url, hd: url };
  });
}

async function fetchWallhaven(fourK) {
  const j = await fetchJSON(`https://wallhaven.cc/api/v1/search?categories=111&purity=100&sorting=toplist&atleast=${fourK ? '3840x2160' : '1920x1080'}`, 15000);
  return ((j && j.data) || []).map((w) => ({
    id: String(w.id),
    source: 'wallhaven',
    title: (w.id || '').toString(),
    thumb: w.thumbs && (w.thumbs.large || w.thumbs.original) ? w.thumbs.large || w.thumbs.original : w.path,
    url: w.path,
    hd: w.path,
    page: w.url
  }));
}

const FETCHERS = { bing: fetchBing, picsum: fetchPicsum, deepin: fetchDeepin, wallhaven: fetchWallhaven };

export async function fetchSource(source, { fourK = false, force = false } = {}) {
  if (source === '360') throw new Error('360 壁纸暂无公开接口，已挂起');
  if (source === 'local') {
    const metas = await listLocalWallpapers();
    return metas.map((m) => ({
      id: m.id,
      source: 'local',
      kind: m.kind,
      title: m.name,
      thumb: m.preview || '',
      url: localRefOf(m.id),
      size: m.size,
      createdAt: m.createdAt
    }));
  }
  const fn = FETCHERS[source];
  if (!fn) throw new Error('未知壁纸源');
  const key = `${source}|${fourK ? '4k' : 'std'}`;
  const hit = listCache.get(key);
  if (!force && hit && Date.now() - hit.ts < LIST_TTL) return hit.items;
  const items = await fn(fourK);
  listCache.set(key, { ts: Date.now(), items });
  return items;
}

/* ---------- 应用 / 收藏 / 下载 ---------- */

function currentWallpaper() {
  const cfg = store.get();
  return (cfg && cfg.settings && cfg.settings.wallpaper) || {};
}

export function isFavorite(url) {
  if (!url) return false;
  const wp = currentWallpaper();
  return (wp.favorites || []).some((f) => f.url === url);
}

export function toggleFavoriteCurrent() {
  const wp = currentWallpaper();
  if (wp.type !== 'image' || !wp.value) return null;
  if (isLocalRef(wp.value)) return null;
  const favs = (wp.favorites || []).slice();
  const idx = favs.findIndex((f) => f.url === wp.value);
  if (idx >= 0) {
    favs.splice(idx, 1);
    store.setWallpaper({ favorites: favs });
    return 'removed';
  }
  favs.unshift({ id: store.uid(), url: wp.value, thumb: wp.value, title: wp.title || wp.value.slice(0, 80), source: wp.source || 'image' });
  store.setWallpaper({ favorites: favs.slice(0, 60) });
  return 'added';
}

export function toggleFavorite(item) {
  if (isLocalRef(item.url)) return null;
  const wp = currentWallpaper();
  const favs = (wp.favorites || []).slice();
  const idx = favs.findIndex((f) => f.url === item.url);
  if (idx >= 0) {
    favs.splice(idx, 1);
    store.setWallpaper({ favorites: favs });
    return 'removed';
  }
  favs.unshift({ id: store.uid(), url: item.url, thumb: item.thumb || item.url, title: (item.title || '').slice(0, 80), source: item.source || 'image' });
  store.setWallpaper({ favorites: favs.slice(0, 60) });
  return 'added';
}

export async function applyItem(item) {
  const ref = item.url || '';
  if (isLocalRef(ref)) {
    const url = await resolveLocalUrl(ref);
    if (!url) {
      toast('本地壁纸文件缺失或尚未加载', 'error', 2600);
      return false;
    }
    const local = item.kind === 'video' ? { type: 'video', value: ref, video: ref } : { type: 'image', value: ref, video: '' };
    store.setWallpaper({ ...local, source: 'local', title: item.title || '' });
    return true;
  }
  store.setWallpaper({ type: 'image', value: ref, source: item.source || 'image', title: item.title || '', video: '' });
  return true;
}

export async function downloadWallpaper(url, filename = 'tinytab-wallpaper.jpg') {
  try {
    if (isLocalRef(url)) {
      await downloadLocalWallpaper(url);
      return 'downloaded';
    }
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const u = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = u;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 3000);
    return 'downloaded';
  } catch {
    if (!isLocalRef(url)) openUrl(url, true);
    return isLocalRef(url) ? 'failed' : 'opened';
  }
}

function pickSources(cfg) {
  const auto = cfg.settings.wallpaper.auto || {};
  const list = (auto.sources || []).filter((s) => FETCHERS[s]);
  return list.length ? list : ['bing', 'picsum'];
}

/** G15 随机换一张（优先从自动切换的壁纸源集合里抽） */
export async function randomWallpaper() {
  const cfg = store.get();
  const sources = pickSources(cfg);
  const fourK = false;
  const shuffled = sources.slice().sort(() => Math.random() - 0.5);
  for (const src of shuffled) {
    try {
      // eslint-disable-next-line no-await-in-loop
      const items = await fetchSource(src, { fourK });
      if (!items.length) continue;
      const item = items[Math.floor(Math.random() * items.length)];
      const url = item.url;
      store.setWallpaper({ type: 'image', value: url, source: item.source, title: item.title || '', video: '' });
      await storage.set(LAST_ROTATE_KEY, Date.now());
      return true;
    } catch {
      /* 尝试下一个源 */
    }
  }
  return false;
}

/** G14 自动切换：检查是否到点，到点则随机换一张 */
export async function maybeRotate() {
  const cfg = store.get();
  const auto = cfg.settings.wallpaper.auto || {};
  if (!auto.enabled) return false;
  const last = Number(await storage.get(LAST_ROTATE_KEY)) || 0;
  const due = (Number(auto.minutes) || 30) * 60 * 1000;
  if (Date.now() - last < due) return false;
  return randomWallpaper();
}

/* ---------- F2 壁纸库应用 ---------- */

const appState = {
  source: 'bing',
  fourK: false,
  view: 'source', // source | favorites | local
  items: [],
  loading: false,
  error: ''
};

const panelId = 'wallpaper-panel';
const panelEl = () => document.getElementById(panelId);

export function isWallpaperAppOpen() {
  const node = panelEl();
  return !!node && node.classList.contains('is-open');
}

export function closeWallpaperApp() {
  const node = panelEl();
  if (!node || !node.classList.contains('is-open')) return;
  node.classList.remove('is-open');
  setTimeout(() => {
    if (!node.classList.contains('is-open')) {
      node.hidden = true;
      node.textContent = '';
    }
  }, 200);
}

async function loadSource(force = false) {
  appState.loading = true;
  appState.error = '';
  appState.items = [];
  renderApp();
  try {
    appState.items = await fetchSource(appState.source, { fourK: appState.fourK, force });
  } catch (err) {
    appState.error = err && err.message ? err.message : '壁纸源暂不可用';
  }
  appState.loading = false;
  if (isWallpaperAppOpen()) renderApp();
}

async function importFromPicker(kind) {
  const accept = kind === 'video' ? VIDEO_ACCEPT : IMAGE_ACCEPT;
  const file = await pickFile(accept);
  if (!file) return;
  toast(kind === 'video' ? '正在处理本地视频…' : '正在处理本地图片…', 'info', 1800);
  try {
    const meta = await importLocalWallpaper(file);
    toast(`已加入本地壁纸：${meta.name}`);
    if (appState.view === 'local') {
      appState.items = await fetchSource('local');
      if (isWallpaperAppOpen()) renderApp();
    }
    return meta;
  } catch (err) {
    toast(err && err.message ? err.message : '本地壁纸导入失败', 'error', 3200);
    return null;
  }
}

async function removeLocalItem(id) {
  const ref = localRefOf(id);
  if (!window.confirm('确定删除这张本地壁纸吗？文件会从本机移除。')) return;
  const ok = await deleteLocalWallpaper(id);
  if (!ok) {
    toast('删除失败', 'error', 2400);
    return;
  }
  const wp = store.get().settings.wallpaper || {};
  if (wp.value === ref || wp.video === ref) {
    store.setWallpaper({ type: 'gradient', value: 'linear-gradient(135deg, #0b1220 0%, #16233c 48%, #1d3b36 100%)', source: '', title: '', video: '' });
  }
  toast('已删除本地壁纸');
  if (appState.view === 'local') {
    appState.items = await fetchSource('local');
    if (isWallpaperAppOpen()) renderApp();
  }
}

function renderApp() {
  const node = panelEl();
  if (!node) return;
  node.textContent = '';
  const wp = currentWallpaper();

  const head = el('div', { class: 'app-head' }, [
    el('div', { class: 'app-title-wrap' }, [
      el('h2', { class: 'app-title', text: '壁纸库' }),
      el('span', { class: 'app-sub', text: '选择壁纸来源，一键设为壁纸、收藏、下载' })
    ]),
    el('button', { class: 'icon-btn', type: 'button', 'aria-label': '关闭壁纸库', html: svgIcon('close', 18), onclick: closeWallpaperApp })
  ]);

  // 来源标签
  const tabs = el('div', { class: 'wp-tabs' });
  for (const s of SOURCES) {
    const tab = el('button', {
      class: 'wp-tab' + (appState.view === 'source' && appState.source === s.id ? ' is-active' : ''),
      type: 'button',
      text: s.name,
      title: s.desc,
      dataset: { source: s.id }
    });
    tab.addEventListener('click', () => {
      if (!s.available) {
        toast(`${s.name}壁纸源暂不可用：${s.desc}`, 'info', 2600);
        return;
      }
      appState.view = 'source';
      appState.source = s.id;
      loadSource();
    });
    tabs.append(tab);
  }
  const localTab = el('button', {
    class: 'wp-tab' + (appState.view === 'local' ? ' is-active' : ''),
    type: 'button',
    text: '本地壁纸',
    title: '保存在本机的图片 / 视频，不随 WebDAV 或 JSON 同步',
    dataset: { source: 'local' }
  });
  localTab.addEventListener('click', () => {
    appState.view = 'local';
    appState.source = 'local';
    loadSource();
  });
  tabs.append(localTab);

  const favTab = el('button', {
    class: 'wp-tab' + (appState.view === 'favorites' ? ' is-active' : ''),
    type: 'button',
    text: `我的收藏（${(wp.favorites || []).length}）`,
    dataset: { source: 'favorites' }
  });
  favTab.addEventListener('click', () => {
    appState.view = 'favorites';
    renderApp();
  });
  tabs.append(favTab);

  const currentInfo = el('div', { class: 'wp-current' }, [
    el('span', { class: 'w-hint', text: `当前壁纸：${sourceLabel(wp.source || wp.type)}${wp.title ? ' · ' + wp.title.slice(0, 40) : ''}` })
  ]);

  const actions = el('div', { class: 'wp-actions' });
  if (appState.view === 'local') {
    actions.append(
      el('button', { class: 'btn btn-primary', type: 'button', text: '上传本地图片', onclick: () => importFromPicker('image') }),
      el('button', { class: 'btn', type: 'button', text: '上传本地视频', onclick: () => importFromPicker('video') }),
      el('button', { class: 'btn', type: 'button', text: '刷新列表', onclick: () => loadSource(true) })
    );
  } else {
    actions.append(
      el('button', { class: 'btn', type: 'button', text: appState.fourK ? '4K 已开启' : '开启 4K', 'aria-pressed': String(appState.fourK), onclick: () => {
        appState.fourK = !appState.fourK;
        if (appState.view === 'source') loadSource();
        else renderApp();
      } }),
      el('button', { class: 'btn', type: 'button', text: '随机一张', onclick: async () => {
        const ok = await randomWallpaper();
        toast(ok ? '已随机切换壁纸' : '随机换壁纸失败：壁纸源暂不可用', ok ? 'info' : 'error', 2200);
        renderApp();
      } }),
      appState.view === 'source'
        ? el('button', { class: 'btn', type: 'button', text: '刷新列表', onclick: () => loadSource(true) })
        : null
    );
  }

  const toolbar = el('div', { class: 'wp-toolbar' }, [tabs, el('div', { class: 'wp-toolbar-right' }, [currentInfo, actions])]);

  const grid = el('div', { class: 'wp-grid' });
  if (appState.view === 'favorites') {
    const favs = wp.favorites || [];
    if (!favs.length) {
      grid.append(el('div', { class: 'app-empty wp-empty' }, [
        el('p', { class: 'app-empty-title', text: '还没有收藏的壁纸' }),
        el('p', { class: 'row-desc', text: '在壁纸列表里点 ☆ 收藏，或点壁纸组件上的「收藏」按钮。' })
      ]));
    }
    for (const f of favs) grid.append(buildCard(f, true));
  } else if (appState.loading) {
    grid.append(el('div', { class: 'app-empty wp-empty' }, [el('p', { class: 'row-desc', text: `正在加载${sourceLabel(appState.source)}…` })]));
  } else if (appState.error) {
    grid.append(el('div', { class: 'app-empty wp-empty' }, [
      el('p', { class: 'app-empty-title', text: `${sourceLabel(appState.source)}暂不可用` }),
      el('p', { class: 'row-desc', text: appState.error + '（该源已按「能用的先上」策略保留开关，接口恢复后刷新即可）' })
    ]));
  } else if (appState.view === 'local' && !appState.items.length) {
    grid.append(el('div', { class: 'app-empty wp-empty' }, [
      el('p', { class: 'app-empty-title', text: '还没有本地壁纸' }),
      el('p', { class: 'row-desc', text: '上传 JPG / PNG / WebP / GIF 图片或 MP4 / WebM 视频。图片会自动压缩为最长边 2560px；本地壁纸只保存在本机 IndexedDB，不进入配置备份与 WebDAV 同步。' })
    ]));
  } else {
    for (const item of appState.items) grid.append(buildCard(item, false));
  }

  node.append(head, toolbar, el('div', { class: 'wp-body' }, [grid]));
}

function buildCard(item, isFavView) {
  const wp = currentWallpaper();
  const local = item.source === 'local' || isLocalRef(item.url);
  const fav = isFavorite(item.url);
  const isCurrent = (wp.type === 'image' || wp.type === 'video') && wp.value === item.url;
  const thumb = item.thumb
    ? el('img', { class: 'wp-thumb', src: item.thumb, alt: item.title || '壁纸', loading: 'lazy' })
    : el('div', { class: 'wp-thumb wp-thumb-empty', text: item.kind === 'video' ? '本地视频' : '本地图片' });
  const title = el('div', {
    class: 'wp-card-title',
    text: `${item.title || sourceLabel(item.source)}${item.kind === 'video' ? ' · 视频' : ''}${item.size ? ' · ' + formatLocalSize(item.size) : ''}`,
    title: item.title || ''
  });
  const applyBtn = el('button', { class: 'wp-card-btn wp-card-apply', type: 'button', text: isCurrent ? '当前 ✓' : '设为壁纸' });
  applyBtn.addEventListener('click', async () => {
    const ok = await applyItem(item);
    if (ok) toast('已设为壁纸');
    if (isWallpaperAppOpen()) renderApp();
  });
  const favBtn = local
    ? null
    : el('button', { class: 'wp-card-btn', type: 'button', text: fav ? '★' : '☆', title: fav ? '取消收藏' : '收藏' });
  if (favBtn) {
    favBtn.addEventListener('click', () => {
      const r = toggleFavorite(item);
      toast(r === 'added' ? '已收藏' : '已取消收藏', 'info', 1400);
      if (isWallpaperAppOpen()) renderApp();
    });
  }
  const dlBtn = el('button', { class: 'wp-card-btn', type: 'button', text: '下载', title: local ? '下载原文件' : '下载原图' });
  dlBtn.addEventListener('click', async () => {
    const name = `tinytab-${item.source || 'wallpaper'}-${String(item.id || Date.now()).replace(/[^\w-]/g, '_').slice(-24)}.jpg`;
    const r = await downloadWallpaper(item.url, name);
    if (r === 'opened') toast('跨域限制无法直接下载，已在新标签页打开原图', 'info', 2600);
    else if (r === 'failed') toast('本地壁纸文件不存在', 'error', 2400);
    else toast('已开始下载');
  });
  const delBtn = local
    ? el('button', { class: 'wp-card-btn wp-card-del', type: 'button', text: '删除', title: '从本机删除' })
    : null;
  if (delBtn) {
    delBtn.addEventListener('click', () => removeLocalItem(item.id));
  }
  const tools = [favBtn, dlBtn, delBtn].filter(Boolean);
  return el('div', { class: 'wp-card' + (isCurrent ? ' is-current' : '') }, [
    el('div', { class: 'wp-card-thumb-wrap' }, [thumb, el('div', { class: 'wp-card-hide' }, [applyBtn])]),
    el('div', { class: 'wp-card-foot' }, [title, el('div', { class: 'wp-card-tools' }, tools)])
  ]);
}

export async function openWallpaperApp(view = '') {
  const node = panelEl();
  if (!node) return;
  if (view === 'local') {
    appState.view = 'local';
    appState.source = 'local';
  }
  node.hidden = false;
  node.textContent = '';
  node.append(el('div', { class: 'app-empty' }, [el('p', { class: 'row-desc', text: '正在打开壁纸库…' })]));
  void node.offsetWidth;
  node.classList.add('is-open');
  renderApp();
  if (appState.view === 'local') {
    if (!appState.loading) loadSource();
  } else if (appState.view === 'source' && !appState.items.length && !appState.loading) {
    loadSource();
  }
}

/* ---------- 启动：自动切换节拍 ---------- */

export function initWallpaper() {
  const check = () => {
    maybeRotate()
      .then((done) => {
        if (done) toast('已自动切换壁纸');
      })
      .catch(() => {});
  };
  // 后台 alarms 到点写入 tinytab.wallpaperDue
  storage.onChange((changes) => {
    if (changes && changes[store.DUE_KEY]) check();
    if (changes && changes[LAST_ROTATE_KEY] && Number(changes[LAST_ROTATE_KEY].newValue) > 0) {
      /* 其它标签页已轮换 */
    }
  });
  setInterval(check, 60 * 1000);
  // 页面加载/回到前台时补一次检查
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) check();
  });
  setTimeout(check, 1500);
}