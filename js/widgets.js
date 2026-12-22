/**
 * widgets.js —— 磁贴组件宿主（B1 同栅格 / B2 三档尺寸 / E42 组件商城 / E43 多实例 / E44 锁定）
 * 具体组件渲染在 widget-registry.js 中注册，这里统一处理头部、拖动手柄、尺寸、右键菜单与生命周期清理。
 */

import * as store from './store.js';
import { el, svgIcon, toast } from './ui.js';
import { openMenu } from './menu.js';
import { getWidgetDef, WIDGET_LIST } from './widget-registry.js';

const SIZE_LABEL = { 1: '小', 2: '中', 3: '大' };

/** tile → { cleanups: [], intervals: [] } */
const mounted = new Map();

let activeWidgetModal = null;

function findWidget(id) {
  return store.get().widgets.find((x) => x.id === id) || null;
}

export function closeWidgetModal() {
  if (!activeWidgetModal) return;
  const cur = activeWidgetModal;
  activeWidgetModal = null;
  cur.close();
}

/** 弹窗放大组件：复用同一组件 mount，提供更大空间；关闭后同步刷新桌面磁贴 */
export function openWidgetModal(widget) {
  closeWidgetModal();
  const initial = findWidget(widget.id) || widget;
  const meta = getWidgetDef(initial.type) || FALLBACK_DEF;
  const lastFocus = document.activeElement;

  const body = el('div', { class: 'widget-body' });
  const stage = el('div', { class: 'widget-modal-body' }, [body]);
  const rec = { cleanups: [], intervals: [] };
  let configHandler = null;

  const cfgBtn = meta.configurable
    ? el('button', {
        class: 'widget-modal-btn widget-modal-cfg',
        type: 'button',
        title: '组件设置',
        'aria-label': `${meta.name}设置`,
        html: '⚙'
      })
    : null;
  if (cfgBtn) cfgBtn.hidden = true;

  const closeBtn = el('button', {
    class: 'widget-modal-btn widget-modal-close',
    type: 'button',
    title: '关闭（Esc）',
    'aria-label': '关闭弹窗',
    html: svgIcon('close', 16)
  });

  const head = el('header', { class: 'widget-modal-head' }, [
    el('div', { class: 'widget-modal-title' }, [
      el('span', { class: 'widget-modal-emoji', text: meta.icon }),
      el('span', { class: 'widget-modal-name', text: meta.name })
    ]),
    el('div', { class: 'widget-modal-actions' }, [cfgBtn, closeBtn].filter(Boolean))
  ]);

  const panel = el('section', {
    class: 'widget widget-modal',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': `${meta.name}弹窗`
  }, [head, stage]);

  const backdrop = el('div', { class: 'widget-modal-backdrop' }, [panel]);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    rec.intervals.forEach((t) => clearInterval(t));
    rec.cleanups.forEach((fn) => {
      try {
        fn();
      } catch {
        /* ignore */
      }
    });
    backdrop.remove();
    document.body.classList.remove('widget-modal-open');
    window.dispatchEvent(new CustomEvent('tinytab:widget-refresh'));
    if (lastFocus && typeof lastFocus.focus === 'function') {
      try {
        lastFocus.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
  };

  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    }
  };

  if (cfgBtn) {
    cfgBtn.addEventListener('click', () => {
      if (configHandler) configHandler();
    });
  }
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  document.addEventListener('keydown', onKey, true);

  const live = () => findWidget(initial.id) || initial;
  const api = {
    tile: panel,
    head,
    body,
    get widget() {
      return live();
    },
    get data() {
      return live().data || {};
    },
    save(patch) {
      store.updateWidget(initial.id, patch, 'widget-data');
    },
    toast,
    onConfig(fn) {
      configHandler = typeof fn === 'function' ? fn : null;
      if (cfgBtn) cfgBtn.hidden = !configHandler;
    },
    every(ms, fn) {
      rec.intervals.push(setInterval(fn, ms));
    },
    setSize(width) {
      store.setWidgetSize(initial.id, width);
    }
  };

  try {
    const cleanup = meta.mount(body, api);
    if (typeof cleanup === 'function') rec.cleanups.push(cleanup);
  } catch (err) {
    console.error('[tinytab] widget modal mount failed', initial.type, err);
    body.append(el('div', { class: 'w-empty', text: `组件渲染出错：${err && err.message ? err.message : err}` }));
  }

  document.body.append(backdrop);
  document.body.classList.add('widget-modal-open');
  activeWidgetModal = { close };
  requestAnimationFrame(() => {
    try {
      closeBtn.focus({ preventScroll: true });
    } catch {
      /* ignore */
    }
  });
}

function disposeTile(tile) {
  const rec = mounted.get(tile);
  if (!rec) return;
  rec.intervals.forEach((t) => clearInterval(t));
  rec.cleanups.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore */
    }
  });
  mounted.delete(tile);
}

/** 清空页面上的全部组件定时器与监听（renderGrid 前调用） */
export function disposeWidgets() {
  for (const tile of [...mounted.keys()]) disposeTile(tile);
}

const FALLBACK_DEF = {
  type: 'unknown',
  name: '未知组件',
  icon: '🧩',
  cat: '工具',
  desc: '当前版本不认识这个组件类型（可能来自更新的版本或导入的配置）',
  w: 2,
  configurable: false,
  clearable: false,
  mount(body) {
    body.append(el('div', { class: 'w-empty', text: '该组件类型暂不支持显示，可右键删除' }));
  }
};

const CLEAR_VALUES = {
  text: '',
  input: '',
  name: '',
  date: '',
  url: '',
  screenshot: '',
  value: '',
  todos: [],
  events: [],
  habits: [],
  cities: [],
  holdings: [],
  codes: [],
  offset: 0,
  cache: null,
  rates: null,
  ts: 0,
  last: null,
  work: 25,
  break: 5
};

function clearWidget(widget) {
  const data = widget.data || {};
  const patch = {};
  for (const [key, empty] of Object.entries(CLEAR_VALUES)) {
    if (key in data) patch[key] = Array.isArray(empty) ? [] : empty;
  }
  if (!Object.keys(patch).length) {
    toast('这个组件没有可清空的内容', 'info', 1600);
    return;
  }
  store.updateWidget(widget.id, patch, 'widget-clear');
  toast('已清空');
}

export function widgetMenu(event, widget) {
  event.preventDefault();
  event.stopPropagation();
  const def = getWidgetDef(widget.type) || FALLBACK_DEF;
  const size = (widget.size && widget.size.w) || 2;
  const locked = !!widget.locked;
  openMenu(event.clientX, event.clientY, [
    { label: '弹窗放大', onSelect: () => openWidgetModal(widget) },
    { sep: true },
    { label: '尺寸', heading: true },
    ...[1, 2, 3].map((w) => ({
      label: `${SIZE_LABEL[w]}${size === w ? '  ✓' : ''}`,
      disabled: locked,
      onSelect: () => store.setWidgetSize(widget.id, w)
    })),
    { sep: true },
    {
      label: locked ? '解锁（允许拖动 / 调整 / 删除）' : '锁定在桌面',
      onSelect: () => {
        store.setWidgetLocked(widget.id, !locked);
        toast(locked ? '已解锁' : '已锁定：不可拖动、调整尺寸或删除');
      }
    },
    {
      label: '清空内容',
      disabled: locked || !def.clearable,
      onSelect: () => clearWidget(widget)
    },
    { sep: true },
    {
      label: locked ? '删除组件（已锁定，先解锁）' : '删除组件',
      danger: !locked,
      disabled: locked,
      onSelect: () => {
        store.removeWidget(widget.id);
        toast('已删除组件');
      }
    }
  ]);
}

export function buildWidgetTile(widget) {
  const def = getWidgetDef(widget.type);
  const meta = def || FALLBACK_DEF;
  const w = (widget.size && widget.size.w) || 2;
  const locked = !!widget.locked;

  const tile = el('div', {
    class: `tile widget w-${w} type-${widget.type}` + (locked ? ' is-locked' : ''),
    role: 'listitem',
    dataset: { id: widget.id, kind: 'widget', type: widget.type }
  });

  const title = el('span', { class: 'widget-title is-expandable', role: 'button', tabindex: '0', title: `查看${meta.name}详情` }, [
    el('span', { class: 'w-emoji', text: meta.icon }),
    el('span', { class: 'w-name', text: meta.name }),
    locked ? el('span', { class: 'w-lock', text: '🔒', title: '已锁定' }) : null
  ]);

  const cfgBtn = meta.configurable
    ? el('button', { class: 'widget-btn widget-cfg', type: 'button', title: '组件设置', 'aria-label': `${meta.name}设置`, text: '⚙' })
    : null;
  const expandBtn = el('button', {
    class: 'widget-btn widget-expand',
    type: 'button',
    title: '弹窗放大',
    'aria-label': `弹窗放大${meta.name}`,
    html: svgIcon('external', 12)
  });
  const sizeBtn = el('button', {
    class: 'widget-size',
    type: 'button',
    title: locked ? '已锁定' : '调整尺寸（小 / 中 / 大）',
    text: SIZE_LABEL[w] || '中',
    disabled: locked || undefined
  });

  const tools = el('span', { class: 'widget-tools' }, [cfgBtn, expandBtn, sizeBtn].filter(Boolean));
  const head = el('div', { class: 'widget-head' }, [title, tools]);
  const body = el('div', { class: 'widget-body' });

  expandBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openWidgetModal(widget);
  });
  // 点标题也能打开弹窗详情；拖拽会触发 dragstart，原生拖拽会吞掉 click，不会误开
  const openByTitle = (e) => {
    e.stopPropagation();
    openWidgetModal(widget);
  };
  title.addEventListener('click', openByTitle);
  title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openByTitle(e);
    }
  });
  head.addEventListener('dblclick', (e) => {
    if (e.target.closest && e.target.closest('button')) return;
    openWidgetModal(widget);
  });

  sizeBtn.addEventListener('click', (e) => {
    if (locked) return;
    widgetMenu(e, widget);
  });

  let configHandler = null;
  if (cfgBtn) {
    cfgBtn.addEventListener('click', () => {
      if (configHandler) configHandler();
    });
  }

  // 只有头部空白处可以拖动（E44 锁定后不可拖动）
  head.addEventListener('mousedown', (e) => {
    if (e.target.closest && e.target.closest('button')) return;
    head.draggable = !locked;
  });
  head.addEventListener('dragstart', (e) => {
    if (locked || (e.target.closest && e.target.closest('button'))) {
      e.preventDefault();
      return;
    }
    tile.classList.add('is-dragging-widget');
  });
  head.addEventListener('dragend', () => tile.classList.remove('is-dragging-widget'));

  head.addEventListener('contextmenu', (e) => widgetMenu(e, widget));
  tile.addEventListener('contextmenu', (e) => widgetMenu(e, widget));

  const rec = { cleanups: [], intervals: [] };
  mounted.set(tile, rec);

  const api = {
    tile,
    head,
    body,
    widget,
    get data() {
      return widget.data || {};
    },
    save(patch) {
      store.updateWidget(widget.id, patch, 'widget-data');
    },
    toast,
    onConfig(fn) {
      configHandler = fn;
    },
    every(ms, fn) {
      rec.intervals.push(setInterval(fn, ms));
    },
    setSize(width) {
      store.setWidgetSize(widget.id, width);
    }
  };

  try {
    const cleanup = meta.mount(body, api);
    if (typeof cleanup === 'function') rec.cleanups.push(cleanup);
  } catch (err) {
    console.error('[tinytab] widget mount failed', widget.type, err);
    body.append(el('div', { class: 'w-empty', text: `组件渲染出错：${err && err.message ? err.message : err}` }));
  }

  tile.append(head, body);
  return tile;
}

export { WIDGET_LIST };