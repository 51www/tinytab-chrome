/**
 * quickfind.js —— 图标本地搜索（C18 Ctrl/⌘+F、C19 拼音与首字母）
 * 浮层：按名称 / 网址 / 拼音首字母过滤全部分组的图标，方向键选择，Enter 打开
 */

import * as store from './store.js';
import { paintIcon } from './icons.js';
import { matchesPinyin } from './pinyin.js';
import { openUrl } from './platform.js';
import { el } from './ui.js';

let rows = [];
let activeIndex = 0;
let bookmarkRows = [];
let bookmarksState = 'idle'; // idle | loading | loaded | unavailable

const overlay = () => document.getElementById('quickfind');
const inputEl = () => document.getElementById('quickfind-input');
const listEl = () => document.getElementById('quickfind-list');
const countEl = () => document.getElementById('quickfind-count');

function collect() {
  const cfg = store.get();
  const groupName = new Map(cfg.groups.map((g) => [g.id, g.name]));
  const order = new Map(cfg.groups.map((g, i) => [g.id, i]));
  const links = cfg.links
    .slice()
    .sort((a, b) => (order.get(a.groupId) ?? 99) - (order.get(b.groupId) ?? 99) || (a.order || 0) - (b.order || 0));
  const out = [];
  for (const link of links) {
    const baseGroup = groupName.get(link.groupId) || '';
    if (link.kind === 'folder') {
      // B16/B17 文件夹内的链接也可被查找，分组列显示文件夹名
      for (const child of link.children || []) {
        const fake = { title: child.title || child.url, url: child.url, icon: child.icon || { type: 'auto' } };
        out.push({
          link: fake,
          group: `${baseGroup} / ${link.title}`,
          title: (fake.title || '').toLowerCase(),
          url: (fake.url || '').toLowerCase()
        });
      }
      continue;
    }
    out.push({
      link,
      group: baseGroup,
      title: (link.title || '').toLowerCase(),
      url: (link.url || '').toLowerCase()
    });
  }
  // C18/D10：追加 Chrome 书签（仅扩展环境且已授权 bookmarks）
  for (const b of bookmarkRows) out.push(b);
  return out;
}

/** 异步加载 Chrome 书签（最多 500 条 http(s)），加载完若浮层仍打开则刷新列表 */
function loadBookmarks() {
  if (bookmarksState === 'loading' || bookmarksState === 'loaded') return;
  if (typeof chrome === 'undefined' || !chrome.bookmarks || typeof chrome.bookmarks.search !== 'function') {
    bookmarksState = 'unavailable';
    return;
  }
  bookmarksState = 'loading';
  try {
    chrome.bookmarks.search({}, (nodes) => {
      if (chrome.runtime && chrome.runtime.lastError) {
        bookmarksState = 'unavailable';
        return;
      }
      const list = (nodes || []).filter((n) => n && n.url && /^https?:/i.test(n.url)).slice(0, 500);
      const parentName = new Map();
      const roots = (nodes || []).filter((n) => !n.url);
      void roots;
      bookmarkRows = list.map((n) => ({
        bookmark: true,
        link: { title: n.title || n.url, url: n.url, icon: { type: 'auto' } },
        group: 'Chrome 书签',
        title: (n.title || '').toLowerCase(),
        url: (n.url || '').toLowerCase()
      }));
      bookmarksState = 'loaded';
      if (isQuickfindOpen()) {
        const input = inputEl();
        const q = input ? input.value : '';
        const keep = q;
        render(keep);
      }
    });
  } catch {
    bookmarksState = 'unavailable';
  }
}

function filter(all, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return all;
  return all.filter(
    (r) =>
      r.title.includes(q) ||
      r.url.includes(q) ||
      r.group.toLowerCase().includes(q) ||
      matchesPinyin(r.link.title, q)
  );
}

function setActive(index) {
  if (!rows.length) {
    activeIndex = -1;
    return;
  }
  activeIndex = (index + rows.length) % rows.length;
  const list = listEl();
  if (!list) return;
  list.querySelectorAll('.qf-item').forEach((node, i) => {
    const on = i === activeIndex;
    node.classList.toggle('is-active', on);
    node.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) node.scrollIntoView({ block: 'nearest' });
  });
}

function render(preserveQuery) {
  const list = listEl();
  const input = inputEl();
  if (!list) return;
  list.textContent = '';
  const all = collect();
  void preserveQuery;
  rows = filter(all, input ? input.value : '');

  if (!rows.length) {
    list.append(el('p', { class: 'qf-empty', text: '没有匹配的图标或书签。可以搜名称、网址或拼音首字母（如 jj → 掘金）。' }));
    if (countEl()) countEl().textContent = '0 个结果';
    activeIndex = -1;
    return;
  }

  rows.forEach((r, i) => {
    const mini = el('span', { class: 'mini' });
    paintIcon(mini, r.link);
    const item = el(
      'div',
      { class: 'qf-item' + (r.bookmark ? ' is-bookmark' : ''), role: 'option', id: `qf-item-${i}`, 'aria-selected': 'false' },
      [
        mini,
        el('div', { class: 'qf-text' }, [
          el('span', { class: 'qf-title', text: r.link.title }),
          el('span', { class: 'qf-url', text: r.link.url })
        ]),
        el('span', { class: 'qf-group', text: r.group })
      ]
    );
    item.addEventListener('mousemove', () => {
      if (activeIndex !== i) setActive(i);
    });
    item.addEventListener('click', () => launch(i));
    list.append(item);
  });

  if (countEl()) {
    const bm = rows.filter((r) => r.bookmark).length;
    countEl().textContent = `${rows.length} 个结果${bookmarksState === 'loading' ? ' · 正在加载书签…' : bm ? ` · 含 ${bm} 个书签` : ''}`;
  }
  setActive(0);
}

function launch(index) {
  const r = rows[index];
  if (!r) return;
  const newTab = !!store.get().settings.openInNewTab;
  closeQuickfind();
  openUrl(r.link.url, newTab);
}

export function isQuickfindOpen() {
  const node = overlay();
  return !!node && node.classList.contains('is-open');
}

export function openQuickfind() {
  const node = overlay();
  const input = inputEl();
  if (!node || !input) return;
  node.hidden = false;
  void node.offsetWidth;
  node.classList.add('is-open');
  input.value = '';
  render();
  setTimeout(() => input.focus({ preventScroll: true }), 20);
  // 首次打开时异步拉取 Chrome 书签，加载完成后会再 render 一次
  if (bookmarksState === 'idle') loadBookmarks();
}

export function closeQuickfind() {
  const node = overlay();
  if (!node || !node.classList.contains('is-open')) return;
  node.classList.remove('is-open');
  setTimeout(() => {
    if (!node.classList.contains('is-open')) node.hidden = true;
  }, 180);
}

export function initQuickfind() {
  const node = overlay();
  const input = inputEl();
  if (!node || !input) return;

  input.addEventListener('input', render);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive(activeIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive(activeIndex - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeIndex >= 0) launch(activeIndex);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeQuickfind();
    }
  });
  node.addEventListener('mousedown', (e) => {
    if (e.target === node) closeQuickfind();
  });
}