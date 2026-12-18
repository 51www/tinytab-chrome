/**
 * icons.js —— 图标渲染
 * 类型：auto（浏览器本地 favicon 缓存，取不到退回文字图标） / text / lib（内置图标库） / image / svg
 * 通用修饰：bg 背景色（'' 自动 / 'transparent' / '#hex'）、zoom 缩放 60~160%
 */

import { faviconUrl } from './platform.js';
import { titleFromUrl } from './store.js';
import { LIB_ICONS, libIconSvg } from './iconlib.js';

const PALETTE = [
  '#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c',
  '#ca8a04', '#16a34a', '#0891b2', '#4f46e5', '#0d9488'
];

export function colorFor(seed) {
  const str = String(seed || '');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) | 0;
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}

/** 取首字：中文取第一个字，英文取首字母（大写） */
export function initialOf(title, url) {
  const source = (title || titleFromUrl(url) || '?').trim();
  const first = Array.from(source)[0] || '?';
  return /[a-z]/i.test(first) ? first.toUpperCase() : first;
}

function clampZoom(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 100;
  return Math.max(60, Math.min(160, n));
}

/**
 * 把图标画进容器
 * @param {HTMLElement} host
 * @param {{title:string,url:string,icon?:object}} item
 */
export function paintIcon(host, item) {
  host.textContent = '';
  host.style.background = '';
  host.style.color = '';
  host.style.fontSize = '';
  host.innerHTML = '';

  const title = item.title || titleFromUrl(item.url);
  const ic = item.icon || {};
  const bg = typeof ic.bg === 'string' ? ic.bg : '';
  const zoom = clampZoom(ic.zoom);
  const scale = zoom / 100;

  const paintText = () => {
    host.dataset.kind = 'text';
    const chars = Array.from(ic.value || initialOf(title, item.url)).slice(0, 4).join('');
    host.textContent = chars;
    if (bg === 'transparent') {
      host.style.background = 'transparent';
      host.style.color = 'var(--fg)';
    } else {
      host.style.background = bg || colorFor(item.url || title);
      host.style.color = '#fff';
    }
    host.style.fontSize = `${Math.round(17 * scale)}px`;
    host.dataset.size = String(chars.length);
  };

  const paintImage = (src) => {
    host.dataset.kind = 'image';
    host.style.background = bg === 'transparent' ? 'transparent' : bg || '';
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.src = src;
    if (zoom !== 100) img.style.transform = `scale(${scale})`;
    img.addEventListener('error', () => {
      // 站点没有缓存 favicon / 图片地址失效 → 退回文字图标
      host.innerHTML = '';
      host.dataset.fallback = '1';
      host.removeAttribute('data-size');
      host.dataset.kind = 'text';
      host.textContent = Array.from(title)[0] || '?';
      host.style.background = bg === 'transparent' ? 'transparent' : colorFor(item.url || title);
      host.style.color = '#fff';
    });
    host.append(img);
  };

  if (ic.type === 'lib' && ic.value && LIB_ICONS[ic.value]) {
    host.dataset.kind = 'lib';
    if (bg === 'transparent') {
      host.style.background = 'transparent';
      host.style.color = 'var(--fg)';
    } else if (bg) {
      host.style.background = bg;
      host.style.color = '#fff';
    } else {
      host.style.background = 'var(--surface-2)';
      host.style.color = 'var(--fg)';
    }
    host.innerHTML = libIconSvg(ic.value, Math.round(24 * scale));
    const svgNode = host.firstElementChild;
    if (svgNode && zoom !== 100) svgNode.style.transform = `scale(${scale})`;
    return;
  }

  if ((ic.type === 'image' || ic.type === 'svg') && ic.value) {
    paintImage(ic.value);
    return;
  }

  if (ic.type === 'text') {
    paintText();
    return;
  }

  // auto：优先浏览器本地 favicon 缓存（C4），失败降级文字
  const src = faviconUrl(item.url, 64);
  if (src) {
    const bgText = bg;
    host.dataset.kind = 'image';
    host.style.background = bgText === 'transparent' ? 'transparent' : bgText || '';
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    img.draggable = false;
    img.src = src;
    if (zoom !== 100) img.style.transform = `scale(${scale})`;
    img.addEventListener('error', () => {
      host.innerHTML = '';
      host.dataset.kind = 'text';
      host.textContent = initialOf(title, item.url);
      host.style.background = bgText === 'transparent' ? 'transparent' : bgText || colorFor(item.url || title);
      host.style.color = '#fff';
      host.style.fontSize = `${Math.round(17 * scale)}px`;
    });
    host.append(img);
    return;
  }

  paintText();
}