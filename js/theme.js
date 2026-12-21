/**
 * theme.js —— 主题与壁纸
 * G17 明暗主题 · G9 纯色 · G10 图片 URL · G7 动态视频 URL · G16 切换动效 · G18 时钟字体
 * B20 侧边栏随壁纸主色变化（从纯色 / 渐变 / 图片里取主色写入 --wp-tint）
 */

import { isLocalRef, resolveLocalUrlSync, resolveLocalUrl, getLocalPreviewSync } from './local-wallpaper.js';

const wallpaperEl = () => document.getElementById('wallpaper');
const dimEl = () => document.getElementById('wallpaper-dim');
const videoEl = () => document.getElementById('wallpaper-video');

const FALLBACK_WALLPAPER = 'linear-gradient(135deg, #0b1220 0%, #16233c 48%, #1d3b36 100%)';
let systemMql = null;
let lastWallpaperKey = '';
let lastAppliedCfg = null;
let wallpaperAppliedOnce = false;
let tintToken = 0;
const tintCache = new Map();
const pendingLocalRefs = new Set();

export function systemPrefersDark() {
  return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

export function resolvedTheme(cfg) {
  const mode = cfg.settings.theme;
  if (mode === 'dark' || mode === 'light') return mode;
  return systemPrefersDark() ? 'dark' : 'light';
}

function applyTheme(cfg) {
  document.documentElement.dataset.theme = resolvedTheme(cfg);
}

function cssUrl(value) {
  // 防止引号截断样式
  return `url("${String(value).replace(/["\\\n]/g, (m) => encodeURIComponent(m))}")`;
}

function hexToRgb(raw) {
  let hex = String(raw || '').replace('#', '');
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(hex)) return null;
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

function parseColorList(value) {
  const hexes = String(value || '').match(/#([0-9a-f]{3}|[0-9a-f]{6})\b/gi);
  if (!hexes || !hexes.length) return null;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (const raw of hexes) {
    const rgb = hexToRgb(raw);
    if (!rgb) continue;
    r += rgb[0];
    g += rgb[1];
    b += rgb[2];
    n += 1;
  }
  if (!n) return null;
  return [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
}

/** 从 CSS 颜色/渐变里估算亮度（0~1），用于决定文字用浅色还是深色 */
function estimateLuminance(value) {
  const hexes = String(value || '').match(/#([0-9a-f]{3}|[0-9a-f]{6})\b/gi);
  if (!hexes || !hexes.length) return null;
  let total = 0;
  for (const raw of hexes) {
    const rgb = hexToRgb(raw);
    if (!rgb) continue;
    const channel = (c) => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    total += 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  }
  const count = hexes.length || 1;
  return total / count;
}

/**
 * 壁纸上的文字配色：壁纸偏暗用浅字（ink-light），偏亮用深字（ink-dark）。
 * 图片 / 视频壁纸无法取色，按偏暗处理（配合遮罩）；遮罩很重时同样按偏暗处理。
 */
function inkFor(wp) {
  const dim = Number(wp.dim) || 0;
  if (dim >= 0.45) return 'light';
  if (wp.type === 'image' || wp.type === 'video') return 'light';
  const lum = estimateLuminance(wp.value);
  if (lum === null) return 'light';
  return lum > 0.55 ? 'dark' : 'light';
}

function applyInk(cfg) {
  const ink = inkFor(cfg.settings.wallpaper || {});
  document.body.classList.toggle('ink-light', ink === 'light');
  document.body.classList.toggle('ink-dark', ink === 'dark');
}

/* ---------- B20 主色提取 ---------- */

function setTint(rgb) {
  if (!rgb) {
    document.documentElement.style.removeProperty('--wp-tint');
    return;
  }
  document.documentElement.style.setProperty('--wp-tint', `${rgb[0]}, ${rgb[1]}, ${rgb[2]}`);
}

function sampleImageColor(url) {
  return new Promise((resolve) => {
    const src = isLocalRef(url) ? resolveLocalUrlSync(url) || getLocalPreviewSync(url) : url;
    if (!src) {
      resolve(null);
      return;
    }
    if (tintCache.has(src)) {
      resolve(tintCache.get(src));
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';
    const done = (rgb) => {
      tintCache.set(src, rgb);
      resolve(rgb);
    };
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 8;
        c.height = 8;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, 8, 8);
        const data = ctx.getImageData(0, 0, 8, 8).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3] < 16) continue;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          n += 1;
        }
        done(n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : null);
      } catch {
        done(null); // 跨域图片污染 canvas，退化为默认色
      }
    };
    img.onerror = () => done(null);
    img.src = src;
  });
}

function applyTint(cfg) {
  const wp = cfg.settings.wallpaper || {};
  if (!(cfg.settings.sidebar && cfg.settings.sidebar.tint)) {
    setTint(null);
    return;
  }
  if (wp.type === 'color' || wp.type === 'gradient') {
    setTint(parseColorList(wp.value));
    return;
  }
  if (wp.type === 'image' && wp.value) {
    const token = ++tintToken;
    let src = wp.value;
    if (isLocalRef(src)) src = resolveLocalUrlSync(src) || getLocalPreviewSync(src) || '';
    if (!src) {
      setTint(null);
      return;
    }
    sampleImageColor(src).then((rgb) => {
      if (token === tintToken) setTint(rgb);
    });
    return;
  }
  setTint(null);
}

/* ---------- 壁纸 ---------- */

function applyWallpaper(cfg) {
  const wp = cfg.settings.wallpaper || {};
  const node = wallpaperEl();
  const dim = dimEl();
  const video = videoEl();
  if (!node) return;
  lastAppliedCfg = cfg;

  let rawVideoUrl = wp.type === 'video' ? wp.value || wp.video || '' : '';
  let rawImageUrl = wp.type === 'image' ? wp.value || '' : '';
  let localMissing = false;

  const resolveRef = (raw) => {
    if (!isLocalRef(raw)) return raw;
    const syncUrl = resolveLocalUrlSync(raw);
    if (syncUrl) return syncUrl;
    localMissing = true;
    if (!pendingLocalRefs.has(raw)) {
      pendingLocalRefs.add(raw);
      resolveLocalUrl(raw).then((url) => {
        pendingLocalRefs.delete(raw);
        if (url && lastAppliedCfg) applyWallpaper(lastAppliedCfg);
      });
    }
    return '';
  };

  const videoUrl = resolveRef(rawVideoUrl);
  const imageUrl = resolveRef(rawImageUrl);
  const mediaKey = wp.type === 'image' || wp.type === 'video' ? rawImageUrl || rawVideoUrl : wp.value || '';
  const key = `${wp.type}|${mediaKey}|${wp.video || ''}`;
  const changed = key !== lastWallpaperKey;
  const firstPaint = !wallpaperAppliedOnce;
  lastWallpaperKey = key;
  wallpaperAppliedOnce = true;

  node.style.backgroundImage = 'none';
  // 透明让 html 快照（同一壁纸）透出；图片解码期间不会露出主题浅色底
  node.style.backgroundColor = 'transparent';
  document.body.classList.remove('has-wallpaper-image', 'has-wallpaper-video');
  node.style.display = '';

  if (video) {
    if (wp.type === 'video' && videoUrl) {
      if (video.getAttribute('src') !== videoUrl) {
        video.setAttribute('src', videoUrl);
        video.load();
      }
      video.hidden = false;
      const p = video.play();
      if (p && p.catch) p.catch(() => {});
      document.body.classList.add('has-wallpaper-video');
      node.style.display = 'none';
      if (dim) dim.style.display = 'none';
    } else {
      if (!video.hidden) {
        video.pause();
        video.removeAttribute('src');
        video.load();
        video.hidden = true;
      }
      if (dim) dim.style.display = '';
    }
  }

  if (wp.type === 'color' && wp.value) {
    node.style.backgroundColor = wp.value;
  } else if (wp.type === 'gradient' && wp.value) {
    node.style.backgroundImage = wp.value;
  } else if (wp.type === 'image' && imageUrl) {
    node.style.backgroundImage = cssUrl(imageUrl);
    document.body.classList.add('has-wallpaper-image');
  } else if (wp.type === 'image' && localMissing) {
    // 本地壁纸不可用（尚未解析或来自其他设备未同步文件）：退回默认渐变，避免空白
    node.style.backgroundImage = FALLBACK_WALLPAPER;
  } else if (wp.type === 'video' && videoUrl) {
    // 视频层由 #wallpaper-video 承担
  } else if (wp.type === 'video' && localMissing) {
    node.style.display = 'none';
    if (dim) dim.style.display = 'none';
  }

  // G16 切换动效：首次打开标签页不播动效（避免首屏闪动），只在用户换壁纸时播放
  if (changed && !firstPaint && node && wp.transition && wp.transition !== 'none') {
    node.classList.remove('wp-anim-fade', 'wp-anim-zoom', 'wp-anim-slide');
    void node.offsetWidth;
    node.classList.add(`wp-anim-${wp.transition}`);
  }

  if (dim) {
    const opacity = Math.max(0, Math.min(1, Number(wp.dim) || 0));
    dim.style.opacity = String(opacity);
  }
}

/** 一次性应用所有全局视觉状态 */
export function apply(cfg) {
  applyTheme(cfg);
  applyWallpaper(cfg);
  applyInk(cfg);
  applyTint(cfg);

  const s = cfg.settings;
  document.body.classList.toggle('minimal', !!s.minimal);
  document.body.classList.toggle('hide-clock', s.clock === false);
  document.body.classList.toggle('no-blur', s.blur === false);

  // 图标文字显示/行数/字号（C13 / C14）
  document.body.dataset.labels = ['always', 'hover', 'never'].includes(s.showLabels) ? s.showLabels : 'always';
  document.body.dataset.labelLines = String(Number(s.labelLines) === 2 ? 2 : 1);
  document.body.dataset.labelSize = ['sm', 'md', 'lg'].includes(s.labelSize) ? s.labelSize : 'md';

  // G18 时钟字体
  document.body.dataset.clockFont = s.clockFont || 'sans';

  // B13 / B14 侧边栏
  const sb = s.sidebar || {};
  document.body.classList.toggle('no-sidebar', sb.show === false);
  document.body.classList.toggle('sidebar-autohide', !!sb.autoHide);
  document.body.classList.toggle('sidebar-tint', sb.tint !== false);
  document.body.dataset.sidebarPos = sb.position === 'right' ? 'right' : 'left';

  const exit = document.getElementById('minimal-exit');
  if (exit) exit.hidden = !s.minimal;
}

/** 跟随系统时，系统主题变化要实时生效 */
export function watchSystemTheme(onChange) {
  if (!window.matchMedia) return;
  systemMql = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = () => onChange();
  if (systemMql.addEventListener) systemMql.addEventListener('change', handler);
}