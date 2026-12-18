/**
 * searchbox.js —— 搜索框增强
 * D3 Tab 切换引擎 / D4 联想 / D5 历史 / D8 算式 / D11 网址识别 / D12 结果打开方式
 * 下拉面板：空输入显示历史；非空显示 算式结果 / 打开网址 / 联想 / 用当前引擎搜索
 */

import * as store from './store.js';
import { storage } from './platform.js';
import { allEngines, resolveInput } from './search.js';
import { supportsSuggest, fetchSuggest } from './suggest.js';
import { openUrl } from './platform.js';
import { el, toast } from './ui.js';
import { translateText, hasCJK, translatePageUrl, sourceName } from './translate.js';

/** D6 快捷翻译：判断输入是否值得翻译（有字母/中文，且不是纯数字） */
function shouldQuickTranslate(q) {
  if (!q || q.length > 60) return false;
  if (/^[\d\s+\-*/%().,]+$/.test(q)) return false;
  return /[a-zA-Z\u4e00-\u9fff]/.test(q);
}

const HISTORY_MAX = 20;
let history = [];
let historyLoaded = false;

let items = [];
let activeIndex = -1;
let open = false;
let seq = 0;
let suggestTimer = 0;
let abortCtrl = null;

const inputEl = () => document.getElementById('search-input');
const panelEl = () => document.getElementById('search-panel');

/* ---------- 历史（tinytab.history，不同步 WebDAV） ---------- */

export async function loadHistory() {
  const raw = await storage.get(store.HISTORY_KEY);
  history = Array.isArray(raw) ? raw.filter((x) => typeof x === 'string' && x.trim()).slice(0, HISTORY_MAX) : [];
  historyLoaded = true;
  return history;
}

export function getHistory() {
  return [...history];
}

export function addHistory(query) {
  const q = String(query || '').trim();
  if (!q) return;
  history = [q, ...history.filter((x) => x !== q)].slice(0, HISTORY_MAX);
  storage.set(store.HISTORY_KEY, history);
}

export async function clearHistory() {
  history = [];
  await storage.set(store.HISTORY_KEY, []);
}

/* ---------- 面板 ---------- */

export function closePanel() {
  const panel = panelEl();
  const input = inputEl();
  open = false;
  items = [];
  activeIndex = -1;
  if (panel) {
    panel.classList.remove('is-open');
    panel.hidden = true;
    panel.textContent = '';
  }
  if (input) {
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }
}

function panelVisible() {
  return open && items.length > 0;
}

function setActive(index) {
  if (!items.length) return;
  activeIndex = (index + items.length) % items.length;
  const panel = panelEl();
  if (!panel) return;
  panel.querySelectorAll('.search-item').forEach((node, i) => {
    const on = i === activeIndex;
    node.classList.toggle('is-active', on);
    node.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) {
      node.scrollIntoView({ block: 'nearest' });
      inputEl()?.setAttribute('aria-activedescendant', node.id);
    }
  });
}

function renderPanel(list) {
  const panel = panelEl();
  const input = inputEl();
  if (!panel || !input) return;
  panel.textContent = '';
  items = list;
  activeIndex = -1;

  if (!list.length) {
    closePanel();
    return;
  }

  list.forEach((item, i) => {
    const row = el('div', {
      class: `search-item search-item-${item.kind}`,
      id: `search-item-${i}`,
      role: 'option',
      'aria-selected': 'false',
      dataset: { index: String(i) }
    });
    if (item.kind === 'history') {
      row.append(
        el('span', { class: 'si-badge si-history', html: badgeSvg() }),
        el('span', { class: 'si-main', text: item.text }),
        el('span', { class: 'si-hint', text: '历史' })
      );
    } else if (item.kind === 'calc') {
      row.append(
        el('span', { class: 'si-badge si-calc', text: '=' }),
        el('span', { class: 'si-main', text: `${item.raw} = ${item.value}` }),
        el('span', { class: 'si-hint', text: '⏎ 复制结果' })
      );
    } else if (item.kind === 'url') {
      row.append(
        el('span', { class: 'si-badge si-url', text: '↗' }),
        el('span', { class: 'si-main', text: `打开 ${item.url}` }),
        el('span', { class: 'si-hint', text: '网址' })
      );
    } else if (item.kind === 'suggest') {
      row.append(
        el('span', { class: 'si-badge', text: item.short }),
        el('span', { class: 'si-main', text: item.text }),
        el('span', { class: 'si-hint', text: item.hint || '联想' })
      );
    } else if (item.kind === 'translate') {
      row.classList.add('search-item-translate');
      row.append(
        el('span', { class: 'si-badge si-translate', text: '译' }),
        el('span', { class: 'si-main si-translate-out', text: item.text }),
        el('span', { class: 'si-hint', text: item.hint || '⏎ 复制译文' })
      );
    } else if (item.kind === 'translate-open') {
      row.classList.add('search-item-translate');
      row.append(
        el('span', { class: 'si-badge si-translate', text: '译' }),
        el('span', { class: 'si-main', text: item.label }),
        el('span', { class: 'si-hint', text: item.hint || '翻译' })
      );
    } else {
      row.append(
        el('span', { class: 'si-badge', text: item.short }),
        el('span', { class: 'si-main', text: item.label }),
        el('span', { class: 'si-hint', text: item.hint || '回车搜索' })
      );
    }
    row.addEventListener('mousedown', (e) => e.preventDefault());
    row.addEventListener('click', () => execute(item));
    row.addEventListener('mousemove', () => {
      if (activeIndex !== i) setActive(i);
    });
    panel.append(row);
  });

  if (list.some((x) => x.kind === 'history')) {
    const foot = el('div', { class: 'search-panel-foot' }, [
      el('span', { class: 'row-desc', text: '最近搜索只保存在本机，不同步 WebDAV' })
    ]);
    panel.append(foot);
  }

  panel.hidden = false;
  void panel.offsetWidth;
  panel.classList.add('is-open');
  open = true;
  input.setAttribute('aria-expanded', 'true');
  if (list[0].kind !== 'history') setActive(0);
}

function badgeSvg() {
  return '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>';
}

/* ---------- 候选生成 ---------- */

function quickItems(raw) {
  const cfg = store.get();
  const s = cfg.settings;
  const custom = s.customEngines || [];
  const engine = allEngines(custom).find((e) => e.id === s.searchEngine) || allEngines(custom)[0];
  const q = raw.trim();

  if (!q) {
    return { items: history.map((text) => ({ kind: 'history', text, raw: text })), search: null };
  }

  const resolved = resolveInput(q, s.searchEngine, custom);
  if (!resolved) return { items: [], search: null };

  if (resolved.type === 'calc') {
    return { items: [{ kind: 'calc', raw: resolved.raw, value: resolved.value }], search: null };
  }
  if (resolved.type === 'url') {
    return { items: [{ kind: 'url', url: resolved.url, raw: q }], search: null };
  }

  const list = [
    {
      kind: 'search',
      label: `用 ${engine.name} 搜索 “${q}”`,
      url: resolved.url,
      raw: q,
      short: engine.short,
      hint: '回车搜索'
    }
  ];
  return { items: list, search: { q, list, engine } };
}

/** 异步补充翻译行与搜索联想；失败或超时不影响首行搜索立即可用 */
async function enrichSearch(ctx, mySeq) {
  const cfg = store.get();
  const s = cfg.settings;
  const custom = s.customEngines || [];
  const { q, list, engine } = ctx;

  // D6 快捷翻译：与联想并行请求；译文行放在最前，回车即复制译文
  const wantTranslate = s.quickTranslate !== false && shouldQuickTranslate(q);
  const trSource = s.translateSource || 'mymemory';
  const translatePromise = wantTranslate
    ? translateText(q, { to: hasCJK(q) ? 'en' : 'zh-CN', source: trSource }).catch(() => null)
    : Promise.resolve(null);
  const suggestPromise = s.showSuggest && supportsSuggest(s.searchEngine)
    ? fetchSuggest(s.searchEngine, q, abortCtrl ? abortCtrl.signal : undefined).catch(() => [])
    : Promise.resolve(null);
  const withTimeout = (p, ms) => Promise.race([p, new Promise((resolve) => setTimeout(() => resolve(null), ms))]);

  const [trRes, sugRes] = await Promise.all([withTimeout(translatePromise, 1800), withTimeout(suggestPromise, 1800)]);
  if (mySeq !== seq) return null;

  const out = list.slice();
  if (wantTranslate) {
    let transItem;
    if (trRes && trRes.ok && trRes.text && trRes.text.trim() && trRes.text.trim().toLowerCase() !== q.toLowerCase()) {
      transItem = {
        kind: 'translate',
        text: trRes.text.trim(),
        raw: q,
        short: '译',
        hint: '⏎ 复制译文 · 翻译'
      };
    } else {
      const url = (trRes && trRes.fallbackUrl) || translatePageUrl(q, trSource === 'mymemory' ? 'google' : trSource);
      transItem = {
        kind: 'translate-open',
        label: `用 ${sourceName(trSource)} 翻译 “${q}”`,
        url,
        raw: q,
        short: '译',
        hint: '翻译'
      };
    }
    out.unshift(transItem);
  }

  if (Array.isArray(sugRes)) {
    const rows = sugRes
      .filter((t) => t && t !== q)
      .slice(0, 8)
      .map((t) => {
        const r = resolveInput(t, s.searchEngine, custom);
        return {
          kind: 'suggest',
          text: t,
          url: r && r.type === 'search' ? r.url : engine.url.replace('%s', encodeURIComponent(t)),
          raw: t,
          short: engine.short,
          hint: engine.name
        };
      });
    if (rows.length) out.unshift(...rows);
  }
  return out;
}

async function refresh({ fromInput = false } = {}) {
  const input = inputEl();
  if (!input) return;
  if (!historyLoaded) await loadHistory();
  const mySeq = ++seq;
  if (abortCtrl) abortCtrl.abort();
  abortCtrl = typeof AbortController !== 'undefined' ? new AbortController() : null;

  const quick = quickItems(input.value);
  if (mySeq !== seq) return;
  renderPanel(quick.items);
  if (fromInput) {
    const panel = panelEl();
    if (panel) panel.scrollTop = 0;
  }
  if (!quick.search) return;
  const enriched = await enrichSearch(quick.search, mySeq);
  if (mySeq !== seq || !enriched) return;
  renderPanel(enriched);
}

/* ---------- 执行 ---------- */

async function execute(item) {
  const input = inputEl();
  const s = store.get().settings;

  if (item.kind === 'calc') {
    try {
      await navigator.clipboard.writeText(item.value);
      toast(`已复制结果 ${item.value}`);
    } catch {
      toast(`结果：${item.value}`, 'info', 4000);
    }
    closePanel();
    if (input) input.select();
    return;
  }

  // D6 译文行：回车/点击复制译文，不跳转
  if (item.kind === 'translate') {
    try {
      await navigator.clipboard.writeText(item.text);
      toast('已复制译文');
    } catch {
      toast(`译文：${item.text}`, 'info', 4000);
    }
    closePanel();
    if (input) input.select();
    return;
  }

  const text = item.raw != null ? item.raw : item.url;
  addHistory(text);
  closePanel();
  if (input) input.blur();
  openUrl(item.url, !!s.searchOpenInNewTab);
}

/* ---------- 事件 ---------- */

function cycleEngine(step) {
  const s = store.get().settings;
  const list = allEngines(s.customEngines || []);
  const idx = Math.max(0, list.findIndex((e) => e.id === s.searchEngine));
  const next = list[(idx + step + list.length) % list.length];
  if (!next) return;
  store.setSetting('searchEngine', next.id);
  toast(`搜索引擎：${next.name}`, 'info', 1200);
  if (panelVisible() || document.activeElement === inputEl()) refresh();
}

export function submitFromInput() {
  const input = inputEl();
  if (!input) return;
  const q = input.value.trim();
  if (!q) return;
  const s = store.get().settings;
  const resolved = resolveInput(q, s.searchEngine, s.customEngines || []);
  if (!resolved) return;
  if (resolved.type === 'calc') {
    execute({ kind: 'calc', raw: resolved.raw, value: resolved.value });
    return;
  }
  const url = resolved.type === 'url' ? resolved.url : resolved.url;
  addHistory(q);
  closePanel();
  input.blur();
  openUrl(url, !!s.searchOpenInNewTab);
}

export function initSearchbox() {
  const input = inputEl();
  const panel = panelEl();
  if (!input) return;

  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', 'search-panel');
  input.setAttribute('autocomplete', 'off');
  if (panel) {
    panel.setAttribute('role', 'listbox');
    panel.hidden = true;
  }

  input.addEventListener('focus', () => {
    refresh();
  });

  input.addEventListener('input', () => {
    clearTimeout(suggestTimer);
    suggestTimer = setTimeout(() => refresh({ fromInput: true }), 90);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!panelVisible()) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          refresh();
        }
        return;
      }
      e.preventDefault();
      const base = activeIndex < 0 ? (e.key === 'ArrowDown' ? 0 : items.length - 1) : activeIndex + (e.key === 'ArrowDown' ? 1 : -1);
      setActive(base);
      return;
    }
    if (e.key === 'Enter') {
      if (panelVisible() && activeIndex >= 0 && activeIndex < items.length) {
        e.preventDefault();
        execute(items[activeIndex]);
      }
      return;
    }
    if (e.key === 'Escape') {
      if (panelVisible()) {
        e.preventDefault();
        e.stopPropagation();
        seq += 1; // 取消在途联想
        closePanel();
      }
      return;
    }
    if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      cycleEngine(e.shiftKey ? -1 : 1);
    }
  });

  document.addEventListener('mousedown', (e) => {
    if (!open) return;
    if (e.target.closest && e.target.closest('.searchbar')) return;
    closePanel();
  });

  // 面板内滚轮不冒泡到分组切换
  if (panel) panel.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
}

/** 当设置变化（联想开关 / 自定义引擎 / 引擎切换）时刷新打开的面板 */
export function refreshIfOpen() {
  if (open) refresh();
}