/**
 * bookmarks.js —— 内置「书签管理」应用（C20 批量导入 / C21 导入到指定分组 / C22 书签管理）
 * 数据来自 chrome.bookmarks（需 bookmarks 权限，仅本地读取，不上传）。
 */

import * as store from './store.js';
import { isExtension } from './platform.js';
import { el, svgIcon, toast } from './ui.js';

const state = {
  folders: [], // {id, title, depth, parentId}
  bookmarks: [], // {id, title, url, parentId, folderTitle}
  byId: new Map(),
  all: [], // 每项 {title, url, folderId} 含子书签
  folderId: 'all',
  query: '',
  selected: new Set(),
  loading: false
};

const panelEl = () => document.getElementById('app-panel');
const backdropEl = () => document.getElementById('bookmarks-backdrop');

export function isBookmarksOpen() {
  const node = panelEl();
  return !!node && node.classList.contains('is-open');
}

export function closeBookmarksApp() {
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

/* ---------- 读取 Chrome 书签 ---------- */

function hasBookmarksApi() {
  return isExtension && typeof chrome !== 'undefined' && !!chrome.bookmarks && !!chrome.bookmarks.getTree;
}

function walk(node, depth, parentId, folderTitle, out) {
  if (node.url) {
    out.bookmarks.push({ id: node.id, title: node.title || node.url, url: node.url, parentId, folderTitle });
    return;
  }
  if (!Array.isArray(node.children)) return;
  // 顶层根节点（id '0'）不显示为文件夹，其子节点从 depth 0 开始
  const isVirtualRoot = node.id === '0';
  const nextDepth = isVirtualRoot ? depth : depth + 1;
  if (!isVirtualRoot) {
    out.folders.push({ id: node.id, title: node.title || '未命名文件夹', depth, parentId });
  }
  for (const child of node.children) {
    walk(child, nextDepth, isVirtualRoot ? 'all' : node.id, isVirtualRoot ? '全部' : node.title || '', out);
  }
}

async function loadBookmarks() {
  state.loading = true;
  const out = { folders: [], bookmarks: [] };
  try {
    const tree = await chrome.bookmarks.getTree();
    for (const root of tree) walk(root, 0, 'all', '全部', out);
  } catch (err) {
    console.error('[tinytab] bookmarks load failed', err);
    toast('读取书签失败：' + (err && err.message ? err.message : '未知错误'), 'error');
  }
  state.folders = out.folders;
  state.bookmarks = out.bookmarks;
  state.byId = new Map(out.bookmarks.map((b) => [b.id, b]));
  state.loading = false;
}

/* ---------- 视图 ---------- */

function visibleBookmarks() {
  const q = state.query.trim().toLowerCase();
  if (q) {
    return state.bookmarks.filter((b) => b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q));
  }
  if (state.folderId === 'all') return state.bookmarks;
  return state.bookmarks.filter((b) => b.parentId === state.folderId);
}

function render() {
  const node = panelEl();
  if (!node) return;
  node.textContent = '';

  // 头部
  const head = el('div', { class: 'app-head' }, [
    el('div', { class: 'app-title-wrap' }, [
      el('h2', { class: 'app-title', text: '书签管理' }),
      el('span', { class: 'app-sub', text: '把 Chrome 书签批量导入到 TinyTab 分组' })
    ]),
    el('button', {
      class: 'icon-btn',
      type: 'button',
      'aria-label': '关闭书签管理',
      html: svgIcon('close', 18),
      onclick: closeBookmarksApp
    })
  ]);

  if (!hasBookmarksApi()) {
    node.append(
      head,
      el('div', { class: 'app-empty' }, [
        el('p', { class: 'app-empty-title', text: '书签管理仅在 Chrome 扩展环境中可用' }),
        el('p', { class: 'row-desc', text: '当前是本地 file:// 预览模式，无法读取浏览器书签。把扩展以「加载已解压的扩展程序」方式装入 Chrome 后，点击右上角「书签管理」按钮即可使用。' })
      ])
    );
    return;
  }

  if (state.loading) {
    node.append(head, el('div', { class: 'app-empty' }, [el('p', { class: 'row-desc', text: '正在读取书签…' })]));
    return;
  }

  const selectedCount = () => el('span', { class: 'bm-count', text: `已选 ${state.selected.size} 项` });
  const countBadge = selectedCount();

  const refreshFooter = () => {
    countBadge.textContent = `已选 ${state.selected.size} 项`;
  };

  /* 顶部工具条 */
  const search = el('input', {
    class: 'field bm-search',
    type: 'search',
    placeholder: '搜索书签名称或网址',
    'aria-label': '搜索书签',
    value: state.query
  });
  search.addEventListener('input', () => {
    state.query = search.value;
    renderList();
  });

  const groupSelect = el(
    'select',
    { class: 'field bm-group', 'aria-label': '导入到分组' },
    store.get().groups.map((g) => el('option', { value: g.id, text: g.name }))
  );
  groupSelect.value = store.get().activeGroupId;

  const btnSelectAll = el('button', { class: 'btn', type: 'button', text: '全选当前' });
  const btnSelectNone = el('button', { class: 'btn', type: 'button', text: '取消全选' });
  const btnImport = el('button', { class: 'btn btn-primary', type: 'button', text: '导入所选到分组' });
  const btnDelete = el('button', { class: 'btn btn-danger', type: 'button', text: '删除所选书签' });
  const btnReload = el('button', {
    class: 'btn',
    type: 'button',
    html: `${svgIcon('refresh', 14)}<span>重新读取</span>`
  });
  btnReload.addEventListener('click', async () => {
    await loadBookmarks();
    render();
  });

  const toolbar = el('div', { class: 'bm-toolbar' }, [
    search,
    el('div', { class: 'bm-toolbar-right' }, [
      btnSelectAll,
      btnSelectNone,
      countBadge,
      groupSelect,
      btnImport,
      btnDelete,
      btnReload
    ])
  ]);

  /* 文件夹侧栏 */
  const side = el('aside', { class: 'bm-side', 'aria-label': '书签文件夹' });
  const mkFolder = (id, title, depth) => {
    const b = el('button', {
      type: 'button',
      class: 'bm-folder' + (state.folderId === id ? ' is-active' : ''),
      text: title,
      style: `padding-left:${10 + depth * 14}px`,
      dataset: { folder: id }
    });
    b.addEventListener('click', () => {
      state.folderId = id;
      renderSide();
      renderList();
    });
    return b;
  };
  const renderSide = () => {
    side.textContent = '';
    side.append(mkFolder('all', '全部书签', 0));
    for (const f of state.folders) side.append(mkFolder(f.id, f.title, Math.min(f.depth + 1, 4)));
  };

  /* 列表 */
  const listBox = el('div', { class: 'bm-list', role: 'list' });

  const renderList = () => {
    listBox.textContent = '';
    const rows = visibleBookmarks();
    if (!rows.length) {
      listBox.append(el('p', { class: 'row-desc bm-empty', text: state.bookmarks.length ? '没有匹配的书签' : '没有读到任何书签' }));
      refreshFooter();
      return;
    }
    for (const b of rows) {
      const cb = el('input', { type: 'checkbox', class: 'bm-check', 'aria-label': `选择 ${b.title}` });
      cb.checked = state.selected.has(b.id);
      cb.addEventListener('change', () => {
        if (cb.checked) state.selected.add(b.id);
        else state.selected.delete(b.id);
        refreshFooter();
      });
      const row = el('label', { class: 'bm-row' + (cb.checked ? ' is-checked' : '') }, [
        cb,
        el('div', { class: 'bm-text' }, [
          el('span', { class: 'bm-title', text: b.title }),
          el('span', { class: 'bm-url', text: b.url, title: b.url })
        ]),
        el('span', { class: 'bm-folder-tag', text: b.folderTitle })
      ]);
      row.addEventListener('change', () => row.classList.toggle('is-checked', cb.checked));
      listBox.append(row);
    }
    refreshFooter();
  };

  btnSelectAll.addEventListener('click', () => {
    visibleBookmarks().forEach((b) => state.selected.add(b.id));
    renderList();
  });
  btnSelectNone.addEventListener('click', () => {
    state.selected.clear();
    renderList();
  });

  btnImport.addEventListener('click', () => {
    const target = groupSelect.value;
    const groupName = (store.get().groups.find((g) => g.id === target) || {}).name || '';
    let added = 0;
    let skipped = 0;
    for (const id of [...state.selected]) {
      const bm = state.byId.get(id);
      if (!bm || !bm.url || !/^https?:/i.test(bm.url)) {
        skipped += 1;
        continue;
      }
      const exists = store.get().links.some((l) => l.url === store.normalizeUrl(bm.url));
      if (exists) {
        skipped += 1;
        continue;
      }
      store.addLink({ title: bm.title || store.titleFromUrl(bm.url), url: bm.url, groupId: target, icon: {} });
      added += 1;
    }
    if (added) {
      state.selected.clear();
      renderList();
      toast(`已导入 ${added} 个书签到「${groupName}」${skipped ? `，跳过 ${skipped} 个（重复或不支持）` : ''}`);
    } else {
      toast(skipped ? `没有可导入项：${skipped} 个重复或非网页书签` : '请先勾选要导入的书签', 'info', 3200);
    }
  });

  btnDelete.addEventListener('click', async () => {
    const ids = [...state.selected].filter((id) => state.byId.has(id));
    if (!ids.length) {
      toast('请先勾选要删除的书签', 'info');
      return;
    }
    // eslint-disable-next-line no-alert
    if (!window.confirm(`确定从 Chrome 书签中删除所选 ${ids.length} 个书签吗？此操作不可撤销。`)) return;
    let removed = 0;
    for (const id of ids) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await chrome.bookmarks.remove(id);
        removed += 1;
      } catch {
        /* 跳过失败项 */
      }
    }
    state.selected.clear();
    await loadBookmarks();
    render();
    toast(`已删除 ${removed} 个书签`);
  });

  renderSide();
  renderList();

  node.append(head, toolbar, el('div', { class: 'bm-body' }, [side, listBox]));
}

/* ---------- 打开 ---------- */

export async function openBookmarksApp() {
  const node = panelEl();
  if (!node) return;
  state.query = '';
  state.folderId = 'all';
  state.selected.clear();
  node.hidden = false;
  node.textContent = '';
  node.append(el('div', { class: 'app-empty' }, [el('p', { class: 'row-desc', text: '正在读取书签…' })]));
  const bd = backdropEl();
  if (bd) {
    bd.hidden = false;
    bd.onclick = closeBookmarksApp;
  }
  void node.offsetWidth;
  node.classList.add('is-open');
  if (bd) bd.classList.add('is-open');
  if (hasBookmarksApi()) await loadBookmarks();
  render();
}