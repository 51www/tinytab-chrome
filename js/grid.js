/**
 * grid.js —— 图标栅格
 * B1 同栅格、B2 组件尺寸、B3 拖动排序（流式）、B5 自由布局、B6 一键整理、
 * C1/C15 右键菜单、C11/C12 图标尺寸与横条宽度、C16 打开方式、
 * B16 文件夹 / B17 从文件夹释放 / B18 拖拽（含拖入文件夹）/ I19 空状态引导
 */

import * as store from './store.js';
import { el, svgIcon, toast } from './ui.js';
import { paintIcon } from './icons.js';
import { openMenu } from './menu.js';
import { openLinkDialog } from './dialog.js';
import { openPrompt } from './prompt.js';
import { buildWidgetTile, disposeWidgets } from './widgets.js';
import { openWidgetStore } from './widget-store.js';
import { openBookmarksApp } from './bookmarks.js';
import { openUrl } from './platform.js';

const GAP = 12;
const FREE_ROW = 104;
/* 流式布局：组件高度按行计（184px/行），宽度每 1 档多占 1 列 */
const FLOW_ROW = 184;
const FLOW_GAP_Y = 14;
const FLOW_GAP_X = 10;

let dragging = null;
let draggingItem = null;
let freeTarget = null;
let ghost = null;
let activeFolderPop = null;

function openItem(link, forceNewTab) {
  const cfg = store.get();
  const newTab = forceNewTab === undefined ? !!cfg.settings.openInNewTab : forceNewTab;
  openUrl(link.url, newTab);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('链接已复制');
  } catch {
    toast('复制失败，请手动复制', 'error');
  }
}

/* 右键菜单只保留没有其它入口的关键操作：
 * 打开/新标签页由单击、Ctrl/⌘+单击、中键承担；图标重取/改文字图标在编辑弹窗；
 * 上移/下移由拖拽或方向键完成。 */
function linkMenu(event, link) {
  const foldersOn = store.get().settings.experimental ? store.get().settings.experimental.folders !== false : true;
  const items = [
    { label: '编辑', kbd: 'E', onSelect: () => openLinkDialog({ mode: 'edit', link }) },
    { label: '复制链接', onSelect: () => copyText(link.url) }
  ];
  if (foldersOn) {
    items.push({
      label: '收进文件夹…',
      onSelect: () => {
        const folders = store.get().links.filter((l) => l.kind === 'folder');
        if (!folders.length) {
          const folder = store.addFolder('新建文件夹');
          const ok = store.foldLink(folder.id, link.id);
          toast(ok ? '已创建文件夹并收入' : '收入失败');
          return;
        }
        openMenu(event.clientX, event.clientY, [
          { label: '选择目标文件夹', heading: true },
          ...folders.map((f) => ({
            label: `${f.title}（${(f.children || []).length}）`,
            onSelect: () => {
              const ok = store.foldLink(f.id, link.id);
              toast(ok ? `已收进「${f.title}」` : '该文件夹里已有相同链接');
            }
          }))
        ]);
      }
    });
  }
  items.push(
    { sep: true },
    {
      label: '删除',
      danger: true,
      onSelect: () => {
        store.removeLink(link.id);
        toast('已删除');
      }
    }
  );
  openMenu(event.clientX, event.clientY, items);
}

/* ---------- 自由布局定位 ---------- */

function applyFreePos(tile, item) {
  const sp = store.itemSpan(item);
  if (!item.pos) return;
  tile.style.gridColumn = `${item.pos.c + 1} / span ${sp.w}`;
  tile.style.gridRow = `${item.pos.r + 1} / span ${sp.h}`;
}

/* ---------- 流式布局尺寸与组件自由拉伸 ---------- */

function flowExtraOf(item) {
  return item && item.type === 'translate' ? 2 : 1;
}

function flowSpanOf(item, w) {
  return Math.max(1, w + flowExtraOf(item));
}

function flowMetrics(grid) {
  const cs = getComputedStyle(grid);
  const tracks = (cs.gridTemplateColumns || '').trim().split(/\s+/).filter(Boolean);
  const first = tracks.length ? parseFloat(tracks[0]) : NaN;
  const gap = parseFloat(cs.columnGap) || FLOW_GAP_X;
  return {
    cols: tracks.length || Math.max(1, Math.floor((grid.clientWidth + gap) / (106 + gap))),
    colW: Number.isFinite(first) && first > 0 ? first : 106,
    gap
  };
}

function applyFlowSize(tile, item) {
  const grid = document.getElementById('grid');
  if (!grid) return;
  const { w, h } = store.itemSpan(item);
  const m = flowMetrics(grid);
  const span = Math.max(1, Math.min(flowSpanOf(item, w), m.cols));
  tile.style.removeProperty('grid-column');
  tile.style.setProperty('--widget-span', String(span));
  tile.style.height = `${h * FLOW_ROW + (h - 1) * FLOW_GAP_Y}px`;
}

function attachWidgetResize(tile, widget) {
  if (!widget || widget.locked) return;
  const dirs = [
    ['e', '拖动调整宽度'],
    ['s', '拖动调整高度'],
    ['se', '拖动自由调整宽高']
  ];
  for (const [dir, title] of dirs) {
    const handle = el('span', {
      class: `widget-resize widget-resize-${dir}`,
      dataset: { dir },
      title,
      'aria-hidden': 'true'
    });
    handle.addEventListener('pointerdown', (e) => startWidgetResize(e, tile, widget, dir));
    handle.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    tile.append(handle);
  }
}

function startWidgetResize(e, tile, widget, dir) {
  if (e.button !== undefined && e.button !== 0) return;
  const live = store.get().widgets.find((w) => w.id === widget.id);
  if (!live || live.locked) return;
  const grid = document.getElementById('grid');
  if (!grid) return;

  e.preventDefault();
  e.stopPropagation();

  const free = store.get().settings.layout === 'free';
  const item = store.itemsOfActiveGroup().find((x) => x.id === live.id) || live;
  const start = store.itemSpan(item);
  const startW = start.w;
  const startH = start.h;
  const extra = flowExtraOf(item);
  const pos = item.pos ? { ...item.pos } : { c: 0, r: 0 };
  const cols = store.columns();
  const fm = flowMetrics(grid);
  const cellW = free ? (grid.clientWidth - GAP * (cols - 1)) / cols : fm.colW;
  const gapX = free ? GAP : fm.gap;
  const rowUnit = free ? FREE_ROW + GAP : FLOW_ROW + FLOW_GAP_Y;
  const maxW = free
    ? Math.max(1, cols - pos.c)
    : Math.max(1, Math.min(store.MAX_WIDGET_W, fm.cols - extra));
  const startSpanW = free ? startW : flowSpanOf(item, startW);

  let curW = startW;
  let curH = startH;
  let curFlowSpan = startSpanW;

  const startX = e.clientX;
  const startY = e.clientY;
  const bodyClass = dir === 'e' ? 'widget-resizing-ew' : dir === 's' ? 'widget-resizing-ns' : 'widget-resizing-both';
  const badge = el('span', { class: 'widget-resize-badge', text: `${curW} × ${curH}` });

  tile.classList.add('is-resizing');
  tile.append(badge);
  document.body.classList.add(bodyClass);

  const paint = () => {
    if (free) {
      tile.style.gridColumn = `${pos.c + 1} / span ${curW}`;
      tile.style.gridRow = `${pos.r + 1} / span ${curH}`;
    } else {
      tile.style.removeProperty('grid-column');
      tile.style.setProperty('--widget-span', String(curFlowSpan));
      tile.style.height = `${curH * FLOW_ROW + (curH - 1) * FLOW_GAP_Y}px`;
    }
    badge.textContent = `${curW} × ${curH}`;
  };

  const onMove = (ev) => {
    const dx = ev.clientX - startX;
    const dy = ev.clientY - startY;
    if (dir === 'e' || dir === 'se') {
      if (free) {
        curW = Math.max(1, Math.min(maxW, Math.round(startW + dx / (cellW + gapX))));
      } else {
        const minSpan = 1 + extra;
        const span = Math.max(minSpan, Math.min(fm.cols, Math.round(startSpanW + dx / (cellW + gapX))));
        curFlowSpan = span;
        curW = Math.max(1, Math.min(maxW, span - extra));
      }
    }
    if (dir === 's' || dir === 'se') {
      curH = Math.max(1, Math.min(store.MAX_WIDGET_H, Math.round(startH + dy / rowUnit)));
    }
    paint();
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    tile.classList.remove('is-resizing');
    document.body.classList.remove(bodyClass);
    badge.remove();
    if (curW !== startW || curH !== startH) store.setWidgetSize(live.id, curW, curH);
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}

function removeGhost() {
  if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
  ghost = null;
}

function showGhost(c, r, span) {
  const grid = document.getElementById('grid');
  if (!grid) return;
  if (!ghost) {
    ghost = el('div', { class: 'grid-ghost', 'aria-hidden': 'true' });
    grid.append(ghost);
  }
  ghost.style.gridColumn = `${c + 1} / span ${span.w}`;
  ghost.style.gridRow = `${r + 1} / span ${span.h}`;
}

/* ---------- 文件夹磁贴（B16 / B17） ---------- */

export function closeFolderPop() {
  if (!activeFolderPop) return;
  const { pop, tile, onDocClick, onKey } = activeFolderPop;
  document.removeEventListener('click', onDocClick, true);
  document.removeEventListener('keydown', onKey);
  if (pop.parentNode) pop.parentNode.removeChild(pop);
  if (tile) tile.classList.remove('is-pop-open');
  activeFolderPop = null;
}

export function isFolderPopOpen() {
  return !!activeFolderPop;
}

function openFolderPop(tile, folder) {
  if (activeFolderPop && activeFolderPop.folderId === folder.id) {
    closeFolderPop();
    return;
  }
  closeFolderPop();
  const pop = el('div', { class: 'folder-pop', role: 'menu', 'aria-label': `${folder.title} 内的链接` });
  const children = folder.children || [];
  if (!children.length) {
    pop.append(el('div', { class: 'folder-empty', text: '空文件夹：把桌面图标拖到这里，或在图标右键选「收进文件夹」' }));
  }
  for (const child of children) {
    const openBtn = el('button', { class: 'folder-pop-main', type: 'button', title: child.url, dataset: { id: child.id } }, [
      el('span', { class: 'folder-pop-title', text: child.title || child.url })
    ]);
    openBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeFolderPop();
      openItem(child, e.ctrlKey || e.metaKey ? true : undefined);
    });
    const releaseBtn = el('button', { class: 'folder-pop-btn', type: 'button', title: '释放回桌面（B17）', 'aria-label': `释放 ${child.title} 回桌面`, text: '↗' });
    releaseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      store.unfoldChild(folder.id, child.id);
      toast(`已把「${child.title}」释放回桌面`);
      closeFolderPop();
    });
    const delBtn = el('button', { class: 'folder-pop-btn folder-pop-del', type: 'button', title: '从文件夹删除', 'aria-label': `删除 ${child.title}`, text: '×' });
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      store.removeFolderChild(folder.id, child.id);
      toast('已从文件夹删除');
      closeFolderPop();
    });
    pop.append(el('div', { class: 'folder-pop-item' }, [openBtn, releaseBtn, delBtn]));
  }

  tile.append(pop);
  tile.classList.add('is-pop-open');

  const onDocClick = (e) => {
    if (pop.contains(e.target) || tile.contains(e.target)) return;
    closeFolderPop();
  };
  const onKey = (e) => {
    // 不拦截事件：Esc 先关文件夹弹层，随后由 main.js 继续关闭其它浮层（如快速查找）
    if (e.key === 'Escape') closeFolderPop();
  };
  // 延迟一帧注册，避免当前点击立即触发关闭
  setTimeout(() => {
    if (!activeFolderPop || activeFolderPop.pop !== pop) return;
    document.addEventListener('click', onDocClick, true);
    document.addEventListener('keydown', onKey);
  }, 0);
  activeFolderPop = { folderId: folder.id, pop, tile, onDocClick, onKey };
}

function folderMenu(event, folder) {
  const count = (folder.children || []).length;
  openMenu(event.clientX, event.clientY, [
    {
      label: '重命名',
      onSelect: () =>
        openPrompt({
          title: '重命名文件夹',
          label: '文件夹名称',
          value: folder.title,
          placeholder: '如：工作、学习',
          confirmText: '保存',
          onConfirm: (v) => {
            store.updateLink(folder.id, { title: v });
            toast('已重命名');
          }
        })
    },
    {
      label: `展开文件夹（${count}）`,
      disabled: count === 0,
      onSelect: () => {
        closeFolderPop();
        const n = store.expandFolder(folder.id);
        toast(n ? `已展开 ${n} 个图标` : '文件夹为空');
      }
    },
    {
      label: '释放全部到桌面',
      disabled: count === 0,
      onSelect: () => {
        store.removeFolder(folder.id);
        toast(`已释放 ${count} 个图标`);
      }
    },
    { sep: true },
    {
      label: count ? `删除文件夹（${count} 个图标释放回桌面）` : '删除文件夹',
      danger: true,
      onSelect: () => {
        store.removeFolder(folder.id);
        toast(count ? '文件夹已删除，内部图标已释放回桌面' : '文件夹已删除');
      }
    }
  ]);
}

function buildFolderTile(folder) {
  const count = (folder.children || []).length;
  const tile = el('div', {
    class: 'tile size-md folder-tile',
    role: 'listitem',
    tabindex: '0',
    draggable: 'true',
    title: `${folder.title}（${count} 个链接）· 点击展开，可把桌面图标拖进来`,
    dataset: { id: folder.id, kind: 'folder' }
  });

  const ic = folder.icon || {};
  const icon = el('span', { class: 'icon folder-icon' });
  if (ic.type === 'custom' && ic.value) {
    try {
      paintIcon(icon, folder);
    } catch {
      icon.append(el('span', { html: svgIcon('folder', 24) }));
    }
  } else if (ic.type === 'text' && ic.value) {
    icon.append(el('span', { class: 'folder-glyph', text: String(ic.value).slice(0, 2) }));
  } else {
    icon.append(el('span', { html: svgIcon('folder', 24) }));
  }
  if (count) icon.append(el('span', { class: 'folder-count', text: String(count) }));
  tile.append(icon, el('span', { class: 'label', text: folder.title }));

  tile.addEventListener('click', (e) => {
    e.stopPropagation();
    openFolderPop(tile, folder);
  });
  tile.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openFolderPop(tile, folder);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusNeighbor(tile, e.key);
    }
  });
  tile.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    closeFolderPop();
    folderMenu(e, folder);
  });

  // 拖到文件夹上：收入（B16）
  tile.addEventListener('dragover', (e) => {
    if (!draggingItem || draggingItem.kind !== 'link') return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    tile.classList.add('is-drop-target');
  });
  tile.addEventListener('dragleave', () => tile.classList.remove('is-drop-target'));
  tile.addEventListener('drop', (e) => {
    if (!draggingItem || draggingItem.kind !== 'link') return;
    e.preventDefault();
    e.stopPropagation();
    tile.classList.remove('is-drop-target');
    const ok = store.foldLink(folder.id, draggingItem.id);
    cleanupDrag();
    toast(ok ? `已收进「${folder.title}」` : '该文件夹里已有相同链接');
  });

  return tile;
}

/* ---------- 图标磁贴 ---------- */

function buildLinkTile(link) {
  const cfg = store.get();
  const ic = link.icon || {};
  const sizeKey = ic.size || cfg.settings.iconScale || 'md';

  const tile = el('div', {
    class: `tile size-${sizeKey}` + (ic.width === 2 ? ' wide' : ''),
    role: 'listitem',
    tabindex: '0',
    draggable: 'true',
    title: link.url,
    dataset: { id: link.id, kind: 'link' }
  });

  const icon = el('span', { class: 'icon' });
  paintIcon(icon, link);

  tile.append(icon, el('span', { class: 'label', text: link.title }));

  tile.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      openItem(link, true);
      return;
    }
    openItem(link);
  });

  tile.addEventListener('auxclick', (e) => {
    if (e.button !== 1) return;
    e.preventDefault();
    openItem(link, true);
  });

  tile.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    linkMenu(e, link);
  });

  tile.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openItem(link);
      return;
    }
    if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      openLinkDialog({ mode: 'edit', link });
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      focusNeighbor(tile, e.key);
    }
  });

  return tile;
}

function cleanupDrag() {
  if (dragging) dragging.classList.remove('dragging');
  const grid = document.getElementById('grid');
  if (grid) grid.classList.remove('is-dragging');
  document.querySelectorAll('.folder-tile.is-drop-target').forEach((t) => t.classList.remove('is-drop-target'));
  removeGhost();
  dragging = null;
  draggingItem = null;
  freeTarget = null;
}

function focusNeighbor(current, direction) {
  const tiles = [...document.querySelectorAll('#grid .tile')];
  const base = current.getBoundingClientRect();
  const baseX = base.left + base.width / 2;
  const baseY = base.top + base.height / 2;
  let best = null;
  let bestScore = Infinity;

  for (const tile of tiles) {
    if (tile === current) continue;
    const r = tile.getBoundingClientRect();
    const dx = r.left + r.width / 2 - baseX;
    const dy = r.top + r.height / 2 - baseY;
    let primary;
    let secondary;
    if (direction === 'ArrowRight') {
      if (dx <= 4) continue;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (direction === 'ArrowLeft') {
      if (dx >= -4) continue;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (direction === 'ArrowDown') {
      if (dy <= 4) continue;
      primary = dy;
      secondary = Math.abs(dx);
    } else {
      if (dy >= -4) continue;
      primary = -dy;
      secondary = Math.abs(dx);
    }
    const score = primary + secondary * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = tile;
    }
  }
  if (best) best.focus({ preventScroll: true });
}

function commitOrder() {
  const grid = document.getElementById('grid');
  if (!grid) return;
  const ordered = [...grid.querySelectorAll('.tile[data-id]')].map((t) => ({
    kind: t.dataset.kind === 'widget' ? 'widget' : 'link',
    id: t.dataset.id
  }));
  if (!ordered.length) return;
  store.applyOrder(store.get().activeGroupId, ordered);
}

/* ---------- 拖拽 ---------- */

/** 流式布局：按指针位置实时插入（B3） */
function flowDragOver(e) {
  const grid = document.getElementById('grid');
  const tiles = [...grid.querySelectorAll('.tile')].filter((t) => t !== dragging);
  if (!tiles.length) return;

  const x = e.clientX;
  const y = e.clientY;
  let best = null;
  let bestDist = Infinity;
  let insertBefore = true;

  for (const tile of tiles) {
    const r = tile.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const dx = x - cx;
    const dy = y - cy;
    const dist = dx * dx + dy * dy;
    if (dist < bestDist) {
      bestDist = dist;
      best = tile;
      insertBefore = Math.abs(dy) > r.height / 2 ? dy < 0 : dx < 0;
    }
  }

  if (!best) return;
  const reference = insertBefore ? best : best.nextSibling;
  if (reference === dragging) return;
  grid.insertBefore(dragging, reference);

  const addTile = grid.querySelector('.add-tile');
  if (addTile) grid.append(addTile);
}

/** 自由布局：指针所在格高亮（B5） */
function freeDragOver(e) {
  if (!draggingItem) return;
  const grid = document.getElementById('grid');
  const item = store.itemsOfActiveGroup().find((i) => i.id === draggingItem.id);
  if (!item) return;
  const span = store.itemSpan(item);
  const cols = store.columns();
  const rect = grid.getBoundingClientRect();
  const cellW = (rect.width - GAP * (cols - 1)) / cols;
  const cellH = FREE_ROW;

  let c = Math.round((e.clientX - rect.left - cellW / 2) / (cellW + GAP));
  let r = Math.round((e.clientY - rect.top - cellH / 2) / (cellH + GAP));
  c = Math.max(0, Math.min(cols - span.w, c));
  r = Math.max(0, r);

  freeTarget = { c, r };
  showGhost(c, r, span);
}

function handleDragOver(e) {
  if (!dragging) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  if (store.get().settings.layout === 'free') {
    freeDragOver(e);
    return;
  }
  flowDragOver(e);
}

function handleDrop(e) {
  e.preventDefault();
  if (!draggingItem) return;
  if (store.get().settings.layout === 'free') {
    if (freeTarget) store.placeFreeItem(draggingItem.id, freeTarget);
    cleanupDrag();
    return;
  }
  commitOrder();
}

function buildAddTile() {
  const btn = el(
    'button',
    { class: 'add-tile', type: 'button', title: '添加链接（右键空白处也可以）' },
    [el('span', { html: svgIcon('plus', 18) }), el('span', { text: '添加' })]
  );
  btn.addEventListener('click', () => openLinkDialog({ mode: 'add' }));
  return btn;
}

function buildEmptyState() {
  const wrap = el('div', { class: 'empty-state', role: 'note' });
  wrap.append(
    el('div', { class: 'empty-state-title', text: '这个分组还没有图标' }),
    el('p', { class: 'empty-state-desc', text: '点「添加链接」收录常用网站，或去组件商城挑几个小组件（日历、待办、天气、热搜…）；也可以直接从 Chrome 书签一键导入。' }),
    el('div', { class: 'empty-state-actions' }, [
      el('button', { class: 'btn btn-primary', type: 'button', text: '＋ 添加链接', onclick: () => openLinkDialog({ mode: 'add' }) }),
      el('button', { class: 'btn', type: 'button', text: '🧩 浏览组件商城', onclick: () => openWidgetStore() }),
      el('button', { class: 'btn', type: 'button', text: '从书签导入', onclick: () => openBookmarksApp() })
    ])
  );
  return wrap;
}

/* ---------- 渲染 ---------- */

export function renderGrid() {
  const grid = document.getElementById('grid');
  if (!grid) return;
  closeFolderPop();
  disposeWidgets();
  grid.textContent = '';
  ghost = null;

  const group = store.currentGroup();
  if (!group) return;

  const cfg = store.get();
  const free = cfg.settings.layout === 'free';
  grid.classList.toggle('free', free);
  grid.style.gridTemplateColumns = free ? `repeat(${store.columns()}, minmax(0, 1fr))` : '';

  const items = store.itemsOfActiveGroup();
  if (!items.length) grid.append(buildEmptyState());

  for (const item of items) {
    let tile;
    if (item.type) tile = buildWidgetTile(item);
    else if (item.kind === 'folder') tile = buildFolderTile(item);
    else tile = buildLinkTile(item);
    if (free) applyFreePos(tile, item);
    else if (item.type) applyFlowSize(tile, item);
    grid.append(tile);
    if (item.type) attachWidgetResize(tile, item);
  }

  grid.append(buildAddTile());
}

export function initGrid() {
  const grid = document.getElementById('grid');
  if (!grid) return;

  grid.addEventListener('dragover', handleDragOver);
  grid.addEventListener('drop', handleDrop);
  grid.addEventListener('dragend', () => cleanupDrag());

  // 容器委托 dragstart：链接 / 文件夹磁贴直接可拖，组件只在头部空白处（mousedown 时已设置 draggable）可拖
  grid.addEventListener('dragstart', (e) => {
    const tile = e.target && e.target.closest ? e.target.closest('.tile') : null;
    if (!tile || !grid.contains(tile)) return;
    const kind = tile.dataset.kind || 'link';
    if (kind === 'widget') {
      const head = e.target.closest('.widget-head');
      if (!head || (e.target.closest && e.target.closest('button')) || tile.classList.contains('is-locked')) {
        e.preventDefault();
        return;
      }
      if (head.getAttribute('draggable') !== 'true') {
        e.preventDefault();
        return;
      }
    }
    closeFolderPop();
    const id = tile.dataset.id;
    dragging = tile;
    draggingItem = { kind, id };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
    e.dataTransfer.setData('application/x-tinytab', `${kind}:${id}`);
    setTimeout(() => {
      tile.classList.add('dragging');
      grid.classList.add('is-dragging');
    }, 0);
  });

  // 点空白处关闭文件夹弹层
  grid.addEventListener('click', (e) => {
    if (activeFolderPop && !e.target.closest('.folder-tile')) closeFolderPop();
  });

  // 视口变化后重新计算流式组件的跨列上限，避免拉宽的组件撑出隐式列
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const g = document.getElementById('grid');
      if (g && !g.classList.contains('free') && !activeFolderPop) renderGrid();
    }, 180);
  });
}