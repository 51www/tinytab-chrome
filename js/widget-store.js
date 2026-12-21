/**
 * widget-store.js —— 组件商城（E42）
 * 列表本地内置（不联网也能打开），点「添加」即把组件实例加入当前分组；同一组件可多次添加（E43）。
 */

import * as store from './store.js';
import { el, svgIcon, toast } from './ui.js';
import { WIDGET_LIST, WIDGET_CATS } from './widget-registry.js';

const state = { cat: '全部', query: '' };
const panelEl = () => document.getElementById('store-panel');
const backdropEl = () => document.getElementById('store-backdrop');

export function isWidgetStoreOpen() {
  const node = panelEl();
  return !!node && node.classList.contains('is-open');
}

export function closeWidgetStore() {
  const node = panelEl();
  if (!node || !node.classList.contains('is-open')) return;
  node.classList.remove('is-open');
  const bd = backdropEl();
  if (bd) bd.classList.remove('is-open');
  setTimeout(() => {
    if (!node.classList.contains('is-open')) {
      node.hidden = true;
      node.textContent = '';
      if (bd) bd.hidden = true;
    }
  }, 200);
}

function addWidgetType(def) {
  const group = store.currentGroup();
  store.addWidget(def.type, store.get().activeGroupId, { w: def.w, h: def.h });
  toast(`已添加「${def.name}」到「${group ? group.name : '当前分组'}」`);
}

function render() {
  const node = panelEl();
  if (!node) return;
  node.textContent = '';

  const head = el('div', { class: 'app-head' }, [
    el('div', { class: 'app-title-wrap' }, [
      el('h2', { class: 'app-title', text: '组件商城' }),
      el('span', { class: 'app-sub', text: `共 ${WIDGET_LIST.length} 个内置组件 · 列表本地离线可用 · 可重复添加同一组件` })
    ]),
    el('button', { class: 'icon-btn', type: 'button', 'aria-label': '关闭组件商城', html: svgIcon('close', 18), onclick: closeWidgetStore })
  ]);

  const search = el('input', {
    class: 'field store-search',
    type: 'search',
    placeholder: '搜索组件名称或功能',
    'aria-label': '搜索组件',
    value: state.query
  });
  const chips = el('div', { class: 'store-cats' });
  const cats = ['全部', ...WIDGET_CATS];
  for (const c of cats) {
    const b = el('button', { class: 'store-chip' + (state.cat === c ? ' is-active' : ''), type: 'button', text: c, dataset: { cat: c } });
    b.addEventListener('click', () => {
      state.cat = c;
      render();
    });
    chips.append(b);
  }
  search.addEventListener('input', () => {
    state.query = search.value;
    renderGrid();
  });

  const grid = el('div', { class: 'store-grid' });
  const renderGrid = () => {
    grid.textContent = '';
    const q = state.query.trim().toLowerCase();
    const rows = WIDGET_LIST.filter((w) => {
      if (state.cat !== '全部' && w.cat !== state.cat) return false;
      if (q && !`${w.name}${w.desc}${w.type}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (!rows.length) {
      grid.append(el('div', { class: 'app-empty', style: 'grid-column:1/-1' }, [el('p', { class: 'row-desc', text: '没有匹配的组件' })]));
      return;
    }
    for (const w of rows) {
      const addBtn = el('button', { class: 'btn btn-primary store-add', type: 'button', text: '添加', dataset: { type: w.type } });
      addBtn.addEventListener('click', () => addWidgetType(w));
      grid.append(
        el('div', { class: 'store-card', dataset: { type: w.type, cat: w.cat } }, [
          el('div', { class: 'store-card-icon', text: w.icon }),
          el('div', { class: 'store-card-main' }, [
            el('div', { class: 'store-card-title' }, [el('span', { text: w.name }), el('span', { class: 'store-card-cat', text: w.cat })]),
            el('p', { class: 'store-card-desc', text: w.desc })
          ]),
          addBtn
        ])
      );
    }
  };
  renderGrid();

  node.append(head, el('div', { class: 'store-toolbar' }, [chips, search]), el('div', { class: 'store-body' }, [grid]));
}

export function openWidgetStore() {
  const node = panelEl();
  if (!node) return;
  node.hidden = false;
  node.textContent = '';
  const bd = backdropEl();
  if (bd) {
    bd.hidden = false;
    bd.onclick = closeWidgetStore;
  }
  void node.offsetWidth;
  node.classList.add('is-open');
  if (bd) bd.classList.add('is-open');
  render();
}