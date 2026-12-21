/**
 * store.js —— 唯一数据源
 *
 * 数据结构（M3 / v0.3.0）：
 * {
 *   version, updatedAt, activeGroupId,
 *   settings: { theme, minimal, blur, openInNewTab, searchOpenInNewTab, searchEngine, showSuggest,
 *               quickTranslate, translateSource,
 *               clock, clockSeconds, clock24, showDate, dateFormat, clockFont,
 *               layout, columns, groupLoop, showLabels, labelLines, labelSize, iconScale,
 *               sidebar: { show, autoHide, tint },
 *               experimental: { folders },
 *               customEngines[], customCss,
 *               wallpaper: { type, value, dim, transition, random, video, auto:{enabled,minutes,sources}, favorites[] } },
 *   groups: [{ id, name }],
 *   links:  [{ id, groupId, title, url, icon, order, pos }]   // 文件夹额外带 kind:'folder', children:[]
 *   widgets:[{ id, type, groupId, order, size:{w,h}, pos, locked, data }]
 * }
 * updatedAt（毫秒时间戳）是冲突判定的唯一依据。
 * WebDAV 凭证、搜索历史不放这里：分别存 tinytab.dav / tinytab.history。
 * 本地壁纸二进制存 IndexedDB（local-wallpaper.js），配置里只存 local:<id> 引用。
 */

import { storage } from './platform.js';
import { isLocalRef, getLocalPreviewSync } from './local-wallpaper.js';

export const CONFIG_KEY = 'tinytab.config';
export const CREDS_KEY = 'tinytab.dav';
export const SYNC_MODE_KEY = 'tinytab.syncMode';
export const HISTORY_KEY = 'tinytab.history';
export const DUE_KEY = 'tinytab.wallpaperDue';
export const BACKUPS_KEY = 'tinytab.backups';
export const MAX_BACKUPS = 5;
const BACKUP_GAP = 10 * 60 * 1000;
export const DEFAULT_GROUP_ID = 'g-common';
export const SCHEMA_VERSION = 1;
export const MAX_COLUMNS = 12;
export const MIN_COLUMNS = 4;
export const MAX_WIDGET_W = 12;
export const MAX_WIDGET_H = 6;

let state = null;
const subs = new Set();
let saveTimer = 0;

export function uid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 9);
}

/* ---------- 首屏绘制快照（消除新标签页闪屏） ----------
 * chrome.storage.local 是异步的，模块启动前浏览器已经首帧绘制。
 * 这里把「与首帧有关的视觉字段」同步镜像到 localStorage，
 * newtab.html 里的内联脚本在首次绘制前读取并还原主题 / 壁纸 / 文字色。
 */
export const PAINT_KEY = 'tinytab.paint';

function mirrorInk(wp) {
  const dim = Number(wp.dim) || 0;
  if (dim >= 0.45) return 'light';
  if (wp.type === 'image' || wp.type === 'video') return 'light';
  const hexes = String(wp.value || '').match(/#([0-9a-f]{3}|[0-9a-f]{6})\b/gi);
  if (!hexes || !hexes.length) return 'light';
  let total = 0;
  let n = 0;
  const channel = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  for (const raw of hexes) {
    let hex = raw.slice(1);
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
    if (!/^[0-9a-f]{6}$/i.test(hex)) continue;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    total += 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    n += 1;
  }
  if (!n) return 'light';
  return total / n > 0.55 ? 'dark' : 'light';
}

export function paintSnapshot(cfg = state) {
  if (!cfg || !cfg.settings) return null;
  const s = cfg.settings;
  const wp = s.wallpaper || {};
  const sb = s.sidebar || {};
  // 本地壁纸同步读小预览图（dataURL）用于首帧；完整图在启动后解析 IndexedDB 再替换，避免闪屏
  let paintWpValue = wp.value || '';
  let paintWpVideo = wp.video || '';
  if (isLocalRef(paintWpValue)) paintWpValue = getLocalPreviewSync(paintWpValue) || '';
  if (isLocalRef(paintWpVideo)) paintWpVideo = '';
  return {
    theme: s.theme || 'auto',
    ink: mirrorInk({ ...wp, value: isLocalRef(wp.value) ? '' : wp.value }),
    minimal: !!s.minimal,
    blur: s.blur !== false,
    clock: s.clock !== false,
    showLabels: ['always', 'hover', 'never'].includes(s.showLabels) ? s.showLabels : 'always',
    labelLines: Number(s.labelLines) === 2 ? 2 : 1,
    labelSize: ['sm', 'md', 'lg'].includes(s.labelSize) ? s.labelSize : 'md',
    clockFont: s.clockFont || 'sans',
    sidebar: { show: sb.show !== false, autoHide: !!sb.autoHide, tint: sb.tint !== false, position: sb.position === 'right' ? 'right' : 'left' },
    wallpaper: {
      type: wp.type || 'gradient',
      value: paintWpValue,
      video: paintWpVideo,
      dim: Number(wp.dim) || 0
    }
  };
}

function mirrorPaint() {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PAINT_KEY, JSON.stringify(paintSnapshot(state)));
  } catch {
    /* localStorage 不可用时交给页面启动后的正常渲染 */
  }
}

const DEFAULT_WALLPAPER = {
  type: 'gradient',
  value: 'linear-gradient(135deg, #0b1220 0%, #16233c 48%, #1d3b36 100%)',
  dim: 0.12,
  transition: 'fade', // G16: fade | zoom | slide | none
  random: false,
  video: '', // G7 动态壁纸 URL
  source: '', // 记录当前壁纸来源（bing / picsum / deepin / wallhaven / 360 / url）
  title: '',
  auto: { enabled: false, minutes: 30, sources: ['bing', 'picsum'] }, // G14
  favorites: [] // G11 [{ id, url, thumb, title, source }]
};

/* ---------- 首装预置（B12 / I18） ---------- */

const SEED_LINKS = [
  ['GitHub', 'https://github.com'],
  ['掘金', 'https://juejin.cn'],
  ['MDN', 'https://developer.mozilla.org/zh-CN/'],
  ['V2EX', 'https://www.v2ex.com'],
  ['npm', 'https://www.npmjs.com'],
  ['哔哩哔哩', 'https://www.bilibili.com'],
  ['知乎', 'https://www.zhihu.com'],
  ['豆包', 'https://www.doubao.com']
];

export const PRESET_GROUPS = [
  { id: 'g-common', name: '常用', links: SEED_LINKS },
  {
    id: 'g-design',
    name: '设计',
    links: [
      ['站酷', 'https://www.zcool.com.cn'],
      ['Dribbble', 'https://dribbble.com'],
      ['Figma', 'https://www.figma.com'],
      ['花瓣', 'https://huaban.com'],
      ['Unsplash', 'https://unsplash.com']
    ]
  },
  {
    id: 'g-product',
    name: '产品',
    links: [
      ['人人都是产品经理', 'https://www.woshipm.com'],
      ['36氪', 'https://36kr.com'],
      ['少数派', 'https://sspai.com'],
      ['语雀', 'https://www.yuque.com']
    ]
  },
  {
    id: 'g-moyu',
    name: '摸鱼',
    links: [
      ['豆瓣', 'https://www.douban.com'],
      ['微博', 'https://weibo.com'],
      ['虎扑', 'https://www.hupu.com'],
      ['小红书', 'https://www.xiaohongshu.com']
    ]
  },
  {
    id: 'g-dev',
    name: '程序员',
    links: [
      ['GitHub', 'https://github.com'],
      ['Stack Overflow', 'https://stackoverflow.com'],
      ['MDN', 'https://developer.mozilla.org/zh-CN/'],
      ['掘金', 'https://juejin.cn'],
      ['V2EX', 'https://www.v2ex.com'],
      ['npm', 'https://www.npmjs.com'],
      ['LeetCode', 'https://leetcode.cn'],
      ['阮一峰的网络日志', 'https://www.ruanyifeng.com/blog/']
    ]
  }
];

export function defaultSettings() {
  return {
    theme: 'auto',
    minimal: false,
    blur: true,
    openInNewTab: false,
    searchOpenInNewTab: false,
    searchEngine: 'bing',
    showSuggest: false,
    quickTranslate: true,
    translateSource: 'mymemory', // D7: mymemory | google | bing
    clock: true,
    clockSeconds: false,
    clock24: true,
    showDate: true,
    dateFormat: 'cn',
    clockFont: 'sans', // G18
    layout: 'flow',
    columns: 8,
    groupLoop: true,
    showLabels: 'always',
    labelLines: 1,
    labelSize: 'md',
    iconScale: 'md',
    footerQuote: false,
    sidebar: { show: true, autoHide: false, tint: true, position: 'left' }, // B13 / B14 / B20 / 侧边栏位置 left|right
    experimental: { folders: true }, // I9 / B16
    syncHourly: true,
    customEngines: [],
    customCss: '',
    wallpaper: JSON.parse(JSON.stringify(DEFAULT_WALLPAPER))
  };
}

export function defaultConfig() {
  const now = Date.now();
  const groups = [];
  const links = [];
  for (const g of PRESET_GROUPS) {
    groups.push({ id: g.id, name: g.name });
    g.links.forEach(([title, url], i) => {
      links.push({
        id: uid(),
        groupId: g.id,
        title,
        url,
        icon: { type: 'auto', value: '', bg: '', size: '', width: 1, zoom: 100 },
        order: (i + 1) * 10,
        pos: null
      });
    });
  }
  return {
    version: SCHEMA_VERSION,
    updatedAt: now,
    activeGroupId: DEFAULT_GROUP_ID,
    settings: defaultSettings(),
    groups,
    links,
    widgets: []
  };
}

/* ---------- 规范化 ---------- */

export function titleFromUrl(url) {
  try {
    const { hostname } = new URL(url);
    return hostname.replace(/^www\./, '');
  } catch {
    return url || '未命名';
  }
}

export function normalizeUrl(raw) {
  const input = String(raw || '').trim();
  if (!input) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input)) return input;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(input)) return 'http://' + input;
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/|$)/.test(input)) return 'http://' + input;
  return 'https://' + input;
}

const ICON_TYPES = ['auto', 'text', 'lib', 'image', 'svg'];
const ICON_SIZES = ['', 'sm', 'md', 'lg'];

export function normalizeIcon(raw) {
  const ic = raw && typeof raw === 'object' ? raw : {};
  const zoom = Number(ic.zoom);
  return {
    type: ICON_TYPES.includes(ic.type) ? ic.type : 'auto',
    value: typeof ic.value === 'string' ? ic.value : '',
    bg: typeof ic.bg === 'string' ? ic.bg : '',
    size: ICON_SIZES.includes(ic.size) ? ic.size : '',
    width: ic.width === 2 ? 2 : 1,
    zoom: Number.isFinite(zoom) ? Math.max(60, Math.min(160, zoom)) : 100
  };
}

function normalizePos(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const c = Number(raw.c);
  const r = Number(raw.r);
  if (!Number.isFinite(c) || !Number.isFinite(r) || c < 0 || r < 0) return null;
  return { c: Math.floor(c), r: Math.floor(r) };
}

function normalizeChild(raw) {
  const url = normalizeUrl(raw.url);
  return {
    id: raw.id || uid(),
    title: String(raw.title || '').trim().slice(0, 60) || titleFromUrl(url),
    url,
    icon: normalizeIcon(raw.icon)
  };
}

function normalizeLink(raw, fallbackGroup) {
  const order = Number.isFinite(raw.order) ? raw.order : 0;
  const pos = normalizePos(raw.pos);
  if (raw.kind === 'folder' || Array.isArray(raw.children)) {
    const children = (Array.isArray(raw.children) ? raw.children : [])
      .filter((c) => c && c.url)
      .slice(0, 60)
      .map(normalizeChild);
    return {
      id: raw.id || uid(),
      groupId: raw.groupId || fallbackGroup,
      kind: 'folder',
      title: String(raw.title || '').trim().slice(0, 24) || '新建文件夹',
      url: '',
      icon: normalizeIcon(raw.icon),
      order,
      pos,
      children
    };
  }
  const url = normalizeUrl(raw.url);
  return {
    id: raw.id || uid(),
    groupId: raw.groupId || fallbackGroup,
    title: String(raw.title || '').trim() || titleFromUrl(url),
    url,
    icon: normalizeIcon(raw.icon),
    order,
    pos
  };
}

function normalizeWallpaper(raw) {
  const base = JSON.parse(JSON.stringify(DEFAULT_WALLPAPER));
  const wp = Object.assign(base, raw && typeof raw === 'object' ? raw : {});
  if (!['color', 'gradient', 'image', 'video'].includes(wp.type)) wp.type = 'gradient';
  wp.dim = Math.max(0, Math.min(1, Number(wp.dim) || 0));
  if (!['fade', 'zoom', 'slide', 'none'].includes(wp.transition)) wp.transition = 'fade';
  wp.favorites = (Array.isArray(wp.favorites) ? wp.favorites : [])
    .filter((f) => f && typeof f.url === 'string' && f.url)
    .slice(0, 60)
    .map((f) => ({
      id: String(f.id || uid()),
      url: f.url,
      thumb: String(f.thumb || f.url),
      title: String(f.title || '').slice(0, 80),
      source: String(f.source || 'url')
    }));
  const auto = wp.auto && typeof wp.auto === 'object' ? wp.auto : {};
  wp.auto = {
    enabled: !!auto.enabled,
    minutes: Math.max(1, Math.min(1440, Number(auto.minutes) || 30)),
    sources: (Array.isArray(auto.sources) ? auto.sources : ['bing', 'picsum']).filter((s) => typeof s === 'string')
  };
  if (!Array.isArray(wp.auto.sources) || !wp.auto.sources.length) wp.auto.sources = ['bing', 'picsum'];
  wp.video = typeof wp.video === 'string' ? wp.video : '';
  wp.source = typeof wp.source === 'string' ? wp.source : '';
  wp.title = typeof wp.title === 'string' ? wp.title : '';
  wp.random = !!wp.random;
  return wp;
}

const DATE_FORMATS = ['cn', 'iso', 'short', 'full', 'dot'];
const CLOCK_FONTS = ['sans', 'mono', 'serif', 'rounded', 'kaiti', 'fangsong', 'simhei', 'simsun', 'georgia', 'impact', 'courier'];
const TRANSLATE_SOURCES = ['mymemory', 'google', 'bing'];

export function migrate(raw) {
  const base = defaultConfig();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;

  const settings = Object.assign({}, base.settings, raw.settings || {});
  settings.wallpaper = normalizeWallpaper(settings.wallpaper);
  settings.sidebar = Object.assign({}, base.settings.sidebar, settings.sidebar && typeof settings.sidebar === 'object' ? settings.sidebar : {});
  settings.sidebar.position = settings.sidebar.position === 'right' ? 'right' : 'left';
  settings.experimental = Object.assign({}, base.settings.experimental, settings.experimental && typeof settings.experimental === 'object' ? settings.experimental : {});
  settings.columns = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, Number(settings.columns) || 8));
  if (settings.layout !== 'free') settings.layout = 'flow';
  if (!DATE_FORMATS.includes(settings.dateFormat)) settings.dateFormat = 'cn';
  if (!CLOCK_FONTS.includes(settings.clockFont)) settings.clockFont = 'sans';
  if (!TRANSLATE_SOURCES.includes(settings.translateSource)) settings.translateSource = 'mymemory';
  settings.quickTranslate = settings.quickTranslate !== false;
  settings.footerQuote = settings.footerQuote === true;
  settings.syncHourly = settings.syncHourly !== false;
  if (!Array.isArray(settings.customEngines)) settings.customEngines = [];
  settings.customEngines = settings.customEngines
    .filter((e) => e && typeof e === 'object' && e.id && e.name && typeof e.url === 'string' && e.url.includes('%s'))
    .map((e) => ({ id: String(e.id), name: String(e.name).slice(0, 16), url: e.url, short: e.short || Array.from(String(e.name))[0], color: e.color || '' }));

  const groups =
    Array.isArray(raw.groups) && raw.groups.length
      ? raw.groups
          .filter((g) => g && typeof g === 'object')
          .map((g) => ({ id: g.id || uid(), name: String(g.name || '未命名').slice(0, 24) }))
      : base.groups;

  const groupIds = new Set(groups.map((g) => g.id));
  const fallbackGroup = groups[0].id;

  const links = (Array.isArray(raw.links) ? raw.links : [])
    .filter((l) => l && (l.url || l.kind === 'folder' || Array.isArray(l.children)))
    .map((l) => normalizeLink(l, fallbackGroup))
    .map((l) => (groupIds.has(l.groupId) ? l : { ...l, groupId: fallbackGroup }));

  const widgets = (Array.isArray(raw.widgets) ? raw.widgets : [])
    .filter((w) => w && w.type)
    .map((w) => {
      const size = w.size && typeof w.size === 'object' ? w.size : {};
      return {
        id: w.id || uid(),
        type: String(w.type).slice(0, 32),
        groupId: groupIds.has(w.groupId) ? w.groupId : fallbackGroup,
        order: Number.isFinite(w.order) ? w.order : 0,
        size: {
          w: Math.max(1, Math.min(MAX_WIDGET_W, Number(size.w) || 2)),
          h: Math.max(1, Math.min(MAX_WIDGET_H, Number(size.h) || 1))
        },
        pos: normalizePos(w.pos),
        locked: !!w.locked, // E44
        data: w.data && typeof w.data === 'object' ? w.data : {}
      };
    });

  const cfg = {
    version: SCHEMA_VERSION,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : Date.now(),
    activeGroupId: groupIds.has(raw.activeGroupId) ? raw.activeGroupId : fallbackGroup,
    settings,
    groups,
    links,
    widgets
  };

  // 自由布局：补齐缺失/越界的位置
  if (cfg.settings.layout === 'free') {
    for (const g of cfg.groups) packGroup(cfg, g.id);
  }
  return cfg;
}

/* ---------- 本地历史备份（最多保留最近 5 份，用于误删/误覆盖回滚） ---------- */

let lastBackupAt = 0;
let backupTimer = 0;
let backupBusy = false;
let suppressAutoBackup = false;

function backupSig(cfg) {
  try {
    const copy = { ...(cfg || {}) };
    delete copy.updatedAt;
    delete copy.exportedAt;
    const str = JSON.stringify(copy);
    let hash = 5381;
    for (let i = 0; i < str.length; i += 1) hash = ((hash << 5) + hash + str.charCodeAt(i)) | 0;
    return `${str.length}:${hash}`;
  } catch {
    return '';
  }
}

function snapshotConfig(cfg) {
  try {
    return JSON.parse(JSON.stringify(cfg));
  } catch {
    return null;
  }
}

export async function listBackups() {
  let raw;
  try {
    raw = await storage.get(BACKUPS_KEY);
  } catch {
    raw = null;
  }
  const arr = Array.isArray(raw) ? raw : [];
  return arr
    .filter((b) => b && typeof b === 'object' && b.config && Number.isFinite(Number(b.at)))
    .map((b) => ({ ...b, at: Number(b.at) }))
    .sort((a, b) => b.at - a.at);
}

async function writeBackups(list) {
  await storage.set(BACKUPS_KEY, list.slice(0, MAX_BACKUPS));
}

export async function createBackup(label = '手动备份') {
  const cfg = state;
  if (!cfg) return null;
  const config = snapshotConfig(cfg);
  if (!config) return null;
  const list = await listBackups();
  const at = Math.max(Date.now(), (list[0] && list[0].at ? list[0].at : 0) + 1);
  const entry = {
    at,
    label: String(label || '备份').slice(0, 24),
    size: JSON.stringify(config).length,
    summary: `${(config.links || []).length} 个图标 · ${(config.widgets || []).length} 个组件`,
    sig: backupSig(config),
    config
  };
  await writeBackups([entry, ...list]);
  return entry;
}

async function maybeAutoBackup() {
  if (suppressAutoBackup || backupBusy || !state) return;
  const now = Date.now();
  if (lastBackupAt && now - lastBackupAt < BACKUP_GAP) return;
  const sig = backupSig(state);
  if (!sig) return;
  backupBusy = true;
  try {
    const list = await listBackups();
    if (list[0] && list[0].sig === sig) {
      lastBackupAt = now;
      return;
    }
    const entry = await createBackup('自动备份');
    if (entry) lastBackupAt = entry.at;
  } catch {
    /* 备份失败不影响正常使用 */
  } finally {
    backupBusy = false;
  }
}

function scheduleAutoBackup() {
  if (suppressAutoBackup) return;
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => {
    backupTimer = 0;
    maybeAutoBackup();
  }, 1200);
}

export async function restoreBackup(at) {
  const target = Number(at);
  const list = await listBackups();
  const entry = list.find((b) => b.at === target);
  if (!entry) return { ok: false, error: '备份不存在或已被覆盖' };
  clearTimeout(backupTimer);
  backupTimer = 0;
  suppressAutoBackup = true;
  try {
    replace(entry.config, 'restore', { touch: true });
    await flushSave();
  } finally {
    suppressAutoBackup = false;
  }
  return { ok: true, backup: entry };
}

/* ---------- 生命周期 ---------- */

export async function load() {
  const raw = await storage.get(CONFIG_KEY);
  state = migrate(raw);
  if (!raw) await storage.set(CONFIG_KEY, state); // 首装落盘
  mirrorPaint();
  maybeAutoBackup();
  return state;
}

export function get() {
  return state;
}

export function subscribe(fn) {
  subs.add(fn);
  return () => subs.delete(fn);
}

function notify(reason) {
  for (const fn of subs) {
    try {
      fn(state, reason);
    } catch (err) {
      console.error('[tinytab] subscriber failed', err);
    }
  }
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    storage.set(CONFIG_KEY, state);
  }, 120);
}

export function flushSave() {
  clearTimeout(saveTimer);
  mirrorPaint();
  return storage.set(CONFIG_KEY, state);
}

/** 本地变更入口：统一 bump updatedAt */
export function update(reason, mutator) {
  if (mutator(state) === false) return;
  state.updatedAt = Date.now();
  mirrorPaint();
  notify(reason);
  scheduleSave();
  scheduleAutoBackup();
}

/** 整体替换（远端拉取 / JSON 导入） */
export function replace(cfg, reason = 'remote', { touch = false } = {}) {
  state = migrate(cfg);
  if (touch) state.updatedAt = Date.now();
  mirrorPaint();
  notify(reason);
  scheduleSave();
  if (reason !== 'remote') scheduleAutoBackup();
  return state;
}

/** 跨标签页同步：updatedAt 更大者胜 */
export function watchStorage() {
  storage.onChange((changes) => {
    const entry = changes[CONFIG_KEY];
    if (!entry || !entry.newValue) return;
    const incoming = entry.newValue;
    if (!Number.isFinite(incoming.updatedAt)) return;
    if (state && incoming.updatedAt > state.updatedAt) {
      replace(incoming, 'remote');
    }
  });
}

/* ---------- 查询 ---------- */

export function currentGroup() {
  return state.groups.find((g) => g.id === state.activeGroupId) || state.groups[0] || null;
}

function groupItems(s, groupId) {
  return [
    ...s.links.filter((l) => l.groupId === groupId),
    ...s.widgets.filter((w) => w.groupId === groupId)
  ];
}

function sortedGroupItems(s, groupId) {
  return groupItems(s, groupId).sort((a, b) => (a.order || 0) - (b.order || 0));
}

export function itemsOfActiveGroup() {
  return currentGroup() ? sortedGroupItems(state, currentGroup().id) : [];
}

export function itemsOfGroup(groupId) {
  return sortedGroupItems(state, groupId);
}

function nextOrder(groupId) {
  const max = groupItems(state, groupId).reduce((acc, it) => Math.max(acc, it.order || 0), 0);
  return max + 10;
}

export function columns() {
  return Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, Number(state.settings.columns) || 8));
}

/* ---------- 自由布局几何 ---------- */

/** 条目占用的栅格尺寸：组件看 size，图标看 icon.width（横条占 2 列） */
export function itemSpan(item) {
  if (item && item.type) {
    const w = Math.max(1, Math.min(MAX_WIDGET_W, Number(item.size && item.size.w) || 2));
    const h = Math.max(1, Math.min(MAX_WIDGET_H, Number(item.size && item.size.h) || 1));
    return { w, h };
  }
  return { w: item && item.icon && item.icon.width === 2 ? 2 : 1, h: 1 };
}

function cellsOf(item) {
  const out = [];
  if (!item.pos) return out;
  const { w, h } = itemSpan(item);
  for (let dx = 0; dx < w; dx += 1) {
    for (let dy = 0; dy < h; dy += 1) out.push(`${item.pos.c + dx},${item.pos.r + dy}`);
  }
  return out;
}

function findFreeCell(occ, cols, w, h) {
  for (let r = 0; r < 500; r += 1) {
    for (let c = 0; c <= cols - w; c += 1) {
      let ok = true;
      for (let dx = 0; dx < w && ok; dx += 1) {
        for (let dy = 0; dy < h; dy += 1) {
          if (occ.has(`${c + dx},${r + dy}`)) {
            ok = false;
            break;
          }
        }
      }
      if (ok) return { c, r };
    }
  }
  return { c: 0, r: 0 };
}

/** 给分组内缺少位置、越界或重叠的条目补齐位置（会改传入的 config 对象） */
export function packGroup(s, groupId) {
  const cols = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, Number(s.settings.columns) || 8));
  const items = groupItems(s, groupId).sort((a, b) => {
    const pa = a.pos ? a.pos.r * 1000 + a.pos.c : 1e9;
    const pb = b.pos ? b.pos.r * 1000 + b.pos.c : 1e9;
    return pa - pb || (a.order || 0) - (b.order || 0);
  });
  const occ = new Set();
  let changed = false;
  for (const it of items) {
    const { w, h } = itemSpan(it);
    let valid = !!it.pos && it.pos.c >= 0 && it.pos.r >= 0 && it.pos.c + w <= cols;
    if (valid) {
      for (const k of cellsOf(it)) {
        if (occ.has(k)) {
          valid = false;
          break;
        }
      }
    }
    if (!valid) {
      it.pos = findFreeCell(occ, cols, w, h);
      changed = true;
    }
    for (const k of cellsOf(it)) occ.add(k);
  }
  return changed;
}

export function freeCell(target) {
  // 供拖拽预览校验用
  return !!state && state.settings.layout === 'free' && !!target;
}

/** 把条目放到自由布局的指定格；冲突的条目交换位置或迁移到最近空位 */
export function placeFreeItem(id, target) {
  update('free-move', (s) => {
    const cols = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, Number(s.settings.columns) || 8));
    const items = groupItems(s, s.activeGroupId);
    const item = items.find((x) => x.id === id);
    if (!item) return false;
    const { w, h } = itemSpan(item);
    const c = Math.max(0, Math.min(target.c, cols - w));
    const r = Math.max(0, target.r);
    if (item.pos && item.pos.c === c && item.pos.r === r) return false;

    const old = item.pos ? { ...item.pos } : null;
    item.pos = { c, r };
    const mine = new Set(cellsOf(item));
    const conflicts = items.filter((o) => o !== item && cellsOf(o).some((k) => mine.has(k)));
    if (!conflicts.length) return;

    const occ = new Set();
    for (const o of items) {
      if (o !== item && !conflicts.includes(o)) cellsOf(o).forEach((k) => occ.add(k));
    }
    let oldSlot = old && old.c >= 0 && old.c + w <= cols ? old : null;
    for (const o of conflicts) {
      const sp = itemSpan(o);
      if (oldSlot) {
        const cells = [];
        for (let dx = 0; dx < sp.w; dx += 1) for (let dy = 0; dy < sp.h; dy += 1) cells.push(`${oldSlot.c + dx},${oldSlot.r + dy}`);
        const fits = oldSlot.c + sp.w <= cols && cells.every((k) => !occ.has(k) && !mine.has(k));
        if (fits) {
          o.pos = { ...oldSlot };
          cells.forEach((k) => occ.add(k));
          oldSlot = null;
          continue;
        }
      }
      o.pos = findFreeCell(occ, cols, sp.w, sp.h);
      cellsOf(o).forEach((k) => occ.add(k));
    }
  });
}

/** 一键整理（B6）：按阅读顺序紧凑排列，同时重写 order */
export function tidyActiveGroup() {
  update('tidy', (s) => {
    const gid = s.activeGroupId;
    const cols = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, Number(s.settings.columns) || 8));
    const items = groupItems(s, gid);
    if (s.settings.layout === 'free') {
      items.sort((a, b) => {
        const pa = a.pos || { r: 9999, c: 9999 };
        const pb = b.pos || { r: 9999, c: 9999 };
        return pa.r - pb.r || pa.c - pb.c || (a.order || 0) - (b.order || 0);
      });
    } else {
      items.sort((a, b) => (a.order || 0) - (b.order || 0));
    }
    const occ = new Set();
    items.forEach((it, i) => {
      const { w, h } = itemSpan(it);
      const cell = findFreeCell(occ, cols, w, h);
      for (let dx = 0; dx < w; dx += 1) for (let dy = 0; dy < h; dy += 1) occ.add(`${cell.c + dx},${cell.r + dy}`);
      it.pos = cell;
      it.order = (i + 1) * 10;
    });
  });
}

/** 切换布局模式；进入自由布局时把所有分组的位置补齐 */
export function setLayout(mode) {
  const next = mode === 'free' ? 'free' : 'flow';
  if (state.settings.layout === next) return;
  update('layout', (s) => {
    s.settings.layout = next;
    if (next === 'free') {
      for (const g of s.groups) packGroup(s, g.id);
    }
  });
}

/* ---------- 分组 ---------- */

export function setActiveGroup(id) {
  if (!state.groups.some((g) => g.id === id)) return;
  if (state.activeGroupId === id) return;
  update('group-switch', (s) => {
    s.activeGroupId = id;
  });
}

export function cycleGroup(step) {
  const list = state.groups;
  if (list.length < 2) return false;
  const idx = list.findIndex((g) => g.id === state.activeGroupId);
  let next = idx + step;
  if (state.settings.groupLoop === false) {
    if (next < 0 || next >= list.length) return false;
  } else {
    next = (next + list.length) % list.length;
  }
  if (next === idx) return false;
  setActiveGroup(list[next].id);
  return true;
}

export function addGroup(name) {
  const group = { id: uid(), name: (name || '新分组').trim().slice(0, 24) || '新分组' };
  update('group-add', (s) => {
    s.groups.push(group);
  });
  return group.id;
}

export function renameGroup(id, name) {
  const clean = (name || '').trim().slice(0, 24);
  if (!clean) return;
  update('group-rename', (s) => {
    const g = s.groups.find((x) => x.id === id);
    if (g) g.name = clean;
  });
}

/** 分组排序（B9）：把 id 移到 targetIndex（0 起） */
export function moveGroup(id, targetIndex) {
  update('group-move', (s) => {
    const from = s.groups.findIndex((g) => g.id === id);
    if (from < 0) return false;
    const to = Math.max(0, Math.min(targetIndex, s.groups.length - 1));
    if (to === from) return false;
    const [g] = s.groups.splice(from, 1);
    s.groups.splice(to, 0, g);
  });
}

export function shiftGroup(id, delta) {
  const from = state.groups.findIndex((g) => g.id === id);
  if (from < 0) return;
  moveGroup(id, from + delta);
}

export function removeGroup(id) {
  if (id === DEFAULT_GROUP_ID) return false;
  if (state.groups.length <= 1) return false;
  update('group-remove', (s) => {
    const rest = s.groups.filter((g) => g.id !== id);
    const target = s.links.filter((l) => l.groupId !== id);
    let order = target.reduce((acc, l) => Math.max(acc, l.order || 0), 0);
    s.links.forEach((l) => {
      if (l.groupId === id) {
        order += 10;
        l.groupId = DEFAULT_GROUP_ID;
        l.order = order;
        l.pos = null;
      }
    });
    s.widgets = s.widgets.filter((w) => w.groupId !== id);
    s.groups = rest;
    if (s.activeGroupId === id) s.activeGroupId = rest[0].id;
    if (s.settings.layout === 'free') packGroup(s, DEFAULT_GROUP_ID);
  });
  return true;
}

/* ---------- 链接 ---------- */

export function addLink({ title, url, groupId, icon }) {
  const gid = groupId || state.activeGroupId;
  const link = normalizeLink({ title, url, groupId: gid, order: nextOrder(gid), icon }, gid);
  if (!link.url) return null;
  update('link-add', (s) => {
    s.links.push(link);
    if (s.settings.layout === 'free') packGroup(s, gid);
  });
  return link;
}

export function updateLink(id, patch) {
  update('link-update', (s) => {
    const link = s.links.find((l) => l.id === id);
    if (!link) return;
    if (link.kind === 'folder') {
      if (patch.title !== undefined) link.title = String(patch.title).trim().slice(0, 24) || '新建文件夹';
      if (patch.icon !== undefined) link.icon = normalizeIcon({ ...link.icon, ...patch.icon });
      return;
    }
    if (patch.title !== undefined) link.title = String(patch.title).trim().slice(0, 60) || titleFromUrl(link.url);
    if (patch.url !== undefined) link.url = normalizeUrl(patch.url);
    if (patch.icon !== undefined) link.icon = normalizeIcon({ ...link.icon, ...patch.icon });
    if (patch.groupId && s.groups.some((g) => g.id === patch.groupId) && patch.groupId !== link.groupId) {
      link.groupId = patch.groupId;
      link.order = nextOrder(patch.groupId);
      link.pos = null;
      if (s.settings.layout === 'free') packGroup(s, patch.groupId);
    }
  });
}

export function removeLink(id) {
  update('link-remove', (s) => {
    s.links = s.links.filter((l) => l.id !== id);
  });
}

/** 移到指定分组的指定位置（index 为 null 表示追加到末尾） */
export function moveLink(id, groupId, index = null) {
  update('link-move', (s) => {
    const link = s.links.find((l) => l.id === id);
    if (!link || !s.groups.some((g) => g.id === groupId)) return;
    const targetItems = [
      ...s.links.filter((l) => l.groupId === groupId && l.id !== id),
      ...s.widgets.filter((w) => w.groupId === groupId)
    ].sort((a, b) => (a.order || 0) - (b.order || 0));
    const movedGroup = link.groupId !== groupId;
    link.groupId = groupId;
    const at = index == null ? targetItems.length : Math.max(0, Math.min(index, targetItems.length));
    targetItems.splice(at, 0, link);
    targetItems.forEach((it, i) => {
      it.order = (i + 1) * 10;
    });
    if (movedGroup) link.pos = null;
    if (s.settings.layout === 'free') packGroup(s, groupId);
  });
}

/** 拖动结束后按 DOM 顺序回写（流式布局） */
export function applyOrder(groupId, ordered) {
  update('reorder', (s) => {
    const status = ordered.map(({ kind, id }, i) => {
      const pool = kind === 'widget' ? s.widgets : s.links;
      const item = pool.find((x) => x.id === id);
      if (!item) return false;
      item.groupId = groupId;
      item.order = (i + 1) * 10;
      return true;
    });
    if (!status.some(Boolean)) return false;
  });
}

/* ---------- 文件夹（B16 / B17） ---------- */

export function addFolder(name, groupId) {
  const gid = groupId || state.activeGroupId;
  const folder = {
    id: uid(),
    groupId: gid,
    kind: 'folder',
    title: String(name || '新建文件夹').trim().slice(0, 24) || '新建文件夹',
    url: '',
    icon: normalizeIcon({}),
    order: nextOrder(gid),
    pos: null,
    children: []
  };
  update('folder-add', (s) => {
    s.links.push(folder);
    if (s.settings.layout === 'free') packGroup(s, gid);
  });
  return folder;
}

/** 把桌面上的一个图标收进文件夹（B16） */
export function foldLink(folderId, linkId) {
  if (folderId === linkId) return false;
  const folder = state.links.find((l) => l.id === folderId && l.kind === 'folder');
  const link = state.links.find((l) => l.id === linkId && l.kind !== 'folder');
  if (!folder || !link) return false;
  if (folder.children.some((c) => c.url === link.url)) return false;
  update('folder-add-link', (s) => {
    const f = s.links.find((l) => l.id === folderId);
    if (!f) return false;
    f.children.push({ id: uid(), title: link.title, url: link.url, icon: normalizeIcon(link.icon) });
    s.links = s.links.filter((l) => l.id !== linkId);
    if (s.settings.layout === 'free') packGroup(s, f.groupId);
  });
  return true;
}

/** 从文件夹释放图标回桌面（B17） */
export function unfoldChild(folderId, childId, targetGroupId) {
  update('folder-release', (s) => {
    const folder = s.links.find((l) => l.id === folderId && l.kind === 'folder');
    if (!folder) return false;
    const child = folder.children.find((c) => c.id === childId);
    if (!child) return false;
    folder.children = folder.children.filter((c) => c.id !== childId);
    const gid = targetGroupId || folder.groupId;
    s.links.push({
      id: uid(),
      groupId: gid,
      title: child.title,
      url: child.url,
      icon: normalizeIcon(child.icon),
      order: nextOrder(gid),
      pos: null
    });
    if (s.settings.layout === 'free') packGroup(s, gid);
  });
}

/** 展开文件夹（B18）：保留文件夹位置，把子项释放为同级独立图标 */
export function expandFolder(folderId) {
  const folder = state.links.find((l) => l.id === folderId && l.kind === 'folder');
  if (!folder) return 0;
  const children = Array.isArray(folder.children) ? folder.children : [];
  if (!children.length) return 0;
  update('folder-expand', (s) => {
    const f = s.links.find((l) => l.id === folderId && l.kind === 'folder');
    if (!f) return false;
    const kids = Array.isArray(f.children) ? f.children.slice() : [];
    if (!kids.length) return false;
    const gid = f.groupId;
    const items = [
      ...s.links.filter((l) => l.groupId === gid),
      ...s.widgets.filter((w) => w.groupId === gid)
    ].sort((a, b) => (a.order || 0) - (b.order || 0));
    const idx = items.findIndex((x) => x.id === folderId);
    const expanded = kids.map((child) => ({
      id: uid(),
      groupId: gid,
      title: child.title,
      url: child.url,
      icon: normalizeIcon(child.icon),
      order: 0,
      pos: null
    }));
    items.splice(idx < 0 ? items.length : idx, 1, ...expanded);
    items.forEach((it, i) => {
      it.order = (i + 1) * 10;
    });
    s.links = s.links.filter((l) => l.id !== folderId).concat(expanded);
    if (s.settings.layout === 'free') packGroup(s, gid);
  });
  return children.length;
}

/** 彻底删除文件夹内的某一项 */
export function removeFolderChild(folderId, childId) {
  update('folder-child-remove', (s) => {
    const folder = s.links.find((l) => l.id === folderId && l.kind === 'folder');
    if (!folder) return false;
    folder.children = folder.children.filter((c) => c.id !== childId);
  });
}

/** 删除文件夹：里面的图标全部释放回原分组，不丢数据 */
export function removeFolder(folderId) {
  update('folder-remove', (s) => {
    const folder = s.links.find((l) => l.id === folderId && l.kind === 'folder');
    if (!folder) return false;
    const gid = folder.groupId;
    for (const child of folder.children) {
      s.links.push({
        id: uid(),
        groupId: gid,
        title: child.title,
        url: child.url,
        icon: normalizeIcon(child.icon),
        order: nextOrder(gid),
        pos: null
      });
    }
    s.links = s.links.filter((l) => l.id !== folderId);
    if (s.settings.layout === 'free') packGroup(s, gid);
  });
}

/* ---------- 设置 ---------- */

export function setSetting(path, value) {
  update('settings', (s) => {
    setPath(s.settings, path, value);
    if (path === 'layout') {
      if (value === 'free') for (const g of s.groups) packGroup(s, g.id);
    } else if (path === 'columns') {
      s.settings.columns = Math.max(MIN_COLUMNS, Math.min(MAX_COLUMNS, Number(value) || 8));
      if (s.settings.layout === 'free') for (const g of s.groups) packGroup(s, g.id);
    } else if (path.startsWith('wallpaper.')) {
      s.settings.wallpaper = normalizeWallpaper(s.settings.wallpaper);
    } else if (path.startsWith('sidebar.')) {
      s.settings.sidebar = Object.assign({}, s.settings.sidebar, { [path.split('.')[1]]: value });
    }
  });
}

function setPath(obj, path, value) {
  const keys = path.split('.');
  let cur = obj;
  for (let i = 0; i < keys.length - 1; i += 1) {
    if (!cur[keys[i]] || typeof cur[keys[i]] !== 'object') cur[keys[i]] = {};
    cur = cur[keys[i]];
  }
  cur[keys[keys.length - 1]] = value;
}

export function setWallpaper(patch) {
  update('wallpaper', (s) => {
    s.settings.wallpaper = normalizeWallpaper({ ...s.settings.wallpaper, ...patch });
  });
}

export function toggleMinimal(force) {
  update('minimal', (s) => {
    s.settings.minimal = typeof force === 'boolean' ? force : !s.settings.minimal;
  });
}

/* ---------- 自定义搜索引擎（D9） ---------- */

export function addCustomEngine(engine) {
  update('engine-add', (s) => {
    s.settings.customEngines.push(engine);
  });
}

export function removeCustomEngine(id) {
  update('engine-remove', (s) => {
    s.settings.customEngines = s.settings.customEngines.filter((e) => e.id !== id);
    if (s.settings.searchEngine === id) s.settings.searchEngine = 'bing';
  });
}

/* ---------- 组件 ---------- */

/**
 * 新增组件实例（E43 允许同一类型多实例）
 * @param {string} type 组件类型
 * @param {string} [groupId]
 * @param {{w?:number,h?:number,data?:object}} [opts]
 */
export function addWidget(type = 'memo', groupId, opts = {}) {
  const gid = groupId || state.activeGroupId;
  const width = Math.max(1, Math.min(MAX_WIDGET_W, Number(opts.w) || 2));
  const height = Math.max(1, Math.min(MAX_WIDGET_H, Number(opts.h) || 1));
  const widget = {
    id: uid(),
    type,
    groupId: gid,
    order: nextOrder(gid),
    size: { w: width, h: height },
    pos: null,
    locked: false,
    data: opts.data && typeof opts.data === 'object' ? opts.data : type === 'memo' ? { text: '' } : {}
  };
  update('widget-add', (s) => {
    s.widgets.push(widget);
    if (s.settings.layout === 'free') packGroup(s, gid);
  });
  return widget;
}

/** 组件尺寸：w 宽（1–12 栅格列）、h 高（1–6 行）；只传 w 时保留原高度（右键小/中/大仍可用） */
export function setWidgetSize(id, w, h) {
  const width = Math.max(1, Math.min(MAX_WIDGET_W, Number(w) || 2));
  const height = h === undefined || h === null ? null : Math.max(1, Math.min(MAX_WIDGET_H, Number(h) || 1));
  update('widget-size', (s) => {
    const wd = s.widgets.find((x) => x.id === id);
    if (!wd) return false;
    const prevH = Math.max(1, Math.min(MAX_WIDGET_H, Number(wd.size && wd.size.h) || 1));
    const nextH = height === null ? prevH : height;
    if (wd.size && wd.size.w === width && prevH === nextH) return false;
    wd.size = { ...(wd.size || {}), w: width, h: nextH };
    if (s.settings.layout === 'free') packGroup(s, wd.groupId);
  });
}

/** E44 锁定 / 解锁组件 */
export function setWidgetLocked(id, locked) {
  update('widget-lock', (s) => {
    const w = s.widgets.find((x) => x.id === id);
    if (!w) return false;
    w.locked = !!locked;
  });
}

export function removeWidget(id) {
  update('widget-remove', (s) => {
    s.widgets = s.widgets.filter((w) => w.id !== id);
  });
}

/**
 * 更新组件数据。reason 默认 'widget-data'（不触发整页重绘，组件自行刷新视图）
 */
export function updateWidget(id, data, reason = 'widget-data') {
  update(reason, (s) => {
    const w = s.widgets.find((x) => x.id === id);
    if (!w) return false;
    w.data = { ...w.data, ...data };
  });
}

/* ---------- 导入导出 ---------- */

export function exportJSON() {
  return JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2);
}

export function importJSON(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: '不是合法的 JSON 文件' };
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.groups)) {
    return { ok: false, error: '缺少 groups 字段，可能不是 TinyTab 配置' };
  }
  replace(parsed, 'import', { touch: true });
  return { ok: true };
}