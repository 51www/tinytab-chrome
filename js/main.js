/**
 * main.js —— 启动与全局交互装配
 */

import * as store from './store.js';
import * as theme from './theme.js';
import * as sync from './sync.js';
import { preloadLocalWallpapers, prepareLocalWallpaper } from './local-wallpaper.js';
import { renderGroups } from './groups.js';
import { renderGrid, initGrid, closeFolderPop, isFolderPopOpen } from './grid.js';
import { initSidebar, renderSidebar } from './sidebar.js';
import { initWallpaper, openWallpaperApp, closeWallpaperApp, isWallpaperAppOpen, maybeRotate } from './wallpaper.js';
import { openWidgetStore, closeWidgetStore, isWidgetStoreOpen } from './widget-store.js';
import { WIDGETS } from './widget-registry.js';
import { openLinkDialog, closeModal, isModalOpen } from './dialog.js';
import { closePrompt, openPrompt } from './prompt.js';
import {
  initSettings,
  toggleDrawer,
  closeDrawer,
  isOpen as drawerIsOpen,
  refresh as refreshSettings
} from './settings.js';
import { initMenu, closeMenu, openMenu } from './menu.js';
import { allEngines, getEngine } from './search.js';
import { openUrl, storage } from './platform.js';
import { toast } from './ui.js';
import { initSearchbox, submitFromInput, refreshIfOpen as refreshSearchPanel, closePanel as closeSearchPanel } from './searchbox.js';
import { initQuickfind, openQuickfind, closeQuickfind, isQuickfindOpen } from './quickfind.js';
import { openBookmarksApp, closeBookmarksApp, isBookmarksOpen } from './bookmarks.js';

const $ = (id) => document.getElementById(id);
const PENDING_KEY = 'tinytab.pending';

/* ---------- 时钟（I7） ---------- */

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
let clockTimer = 0;

function pad(n) {
  return String(n).padStart(2, '0');
}

function formatDate(now, fmt) {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  const w = WEEK[now.getDay()];
  if (fmt === 'iso') return `${y}-${pad(m)}-${pad(d)} ${w}`;
  if (fmt === 'short') return `${pad(m)}-${pad(d)} ${w}`;
  if (fmt === 'full') return `${y}年${m}月${d}日 ${w}`;
  if (fmt === 'dot') return `${y}.${pad(m)}.${pad(d)} ${w}`;
  return `${m} 月 ${d} 日 · ${w}`;
}

function updateClock() {
  const timeNode = $('clock-time');
  const dateNode = $('clock-date');
  if (!timeNode) return;
  const s = store.get().settings;
  const now = new Date();
  const h24 = now.getHours();
  const h = s.clock24 === false ? h24 % 12 || 12 : h24;
  let text = `${pad(h)}:${pad(now.getMinutes())}`;
  if (s.clockSeconds) text += `:${pad(now.getSeconds())}`;
  timeNode.textContent = text;
  if (dateNode) {
    dateNode.textContent = s.showDate === false ? '' : formatDate(now, s.dateFormat || 'cn');
  }
}

function scheduleClock() {
  clearTimeout(clockTimer);
  const s = store.get().settings;
  const now = new Date();
  let delay;
  if (s.clockSeconds) delay = 1000 - now.getMilliseconds() + 10;
  else delay = (60 - now.getSeconds()) * 1000 - now.getMilliseconds() + 20;
  clockTimer = setTimeout(() => {
    updateClock();
    scheduleClock();
  }, Math.max(200, delay));
}

/* ---------- 底部一言（可选，按日期轮换，不联网） ---------- */

const FOOTER_QUOTES = [
  '把复杂的事做简单，把简单的事做扎实。',
  '今天的进度，比完美的计划更值钱。',
  '慢一点没关系，方向对就行。',
  '与其焦虑，不如把下一步写下来。',
  '工具是手的延伸，习惯才是效率。',
  '做减法，比做加法更难。',
  '先跑通，再跑快。',
  '每一个稳定的系统，都是一次次小修小补攒出来的。',
  '注意力在哪里，产出就在哪里。',
  '不必等状态好，先开始五分钟。',
  '生活的质感，藏在那些顺手的小事里。',
  '留一点空白，脑子才转得动。'
];

function paintFooterQuote() {
  const node = $('footer-quote');
  if (!node) return;
  const on = !!store.get().settings.footerQuote;
  node.hidden = !on;
  if (!on) return;
  const day = Math.floor(new Date().setHours(0, 0, 0, 0) / 86400000);
  node.textContent = `「${FOOTER_QUOTES[day % FOOTER_QUOTES.length]}」`;
}

/* ---------- 搜索引擎按钮 ---------- */

function paintEngineButton() {
  const btn = $('engine-btn');
  if (!btn) return;
  const s = store.get().settings;
  const engine = getEngine(s.searchEngine, s.customEngines || []);
  btn.textContent = engine.short;
  btn.style.background = engine.color;
  btn.title = `当前：${engine.name}（点击切换，搜索框内按 Tab 快速轮换）`;
  btn.setAttribute('aria-label', `当前搜索引擎 ${engine.name}，点击切换`);
}

function engineMenu() {
  const btn = $('engine-btn');
  if (!btn) return;
  const rect = btn.getBoundingClientRect();
  const s = store.get().settings;
  const list = allEngines(s.customEngines || []);
  const items = list.map((engine) => ({
    label: `${engine.name}${engine.id === s.searchEngine ? '  ✓' : ''}`,
    onSelect: () => {
      store.setSetting('searchEngine', engine.id);
      paintEngineButton();
      $('search-input').focus();
    }
  }));
  items.push({ sep: true }, { label: '管理搜索引擎…', onSelect: () => toggleDrawer() });
  openMenu(rect.left, rect.bottom + 8, items);
}

/* ---------- 同步状态点 ---------- */

function paintSyncDot(st) {
  const dot = $('sync-dot');
  if (!dot) return;
  dot.dataset.state = st.state === 'idle' ? 'off' : st.state;
  const label = sync.providerLabel();
  dot.title = label === '同步' ? `同步：${st.message}` : `${label} 同步：${st.message}`;
  dot.setAttribute('aria-label', `同步状态：${st.message}`);
}

/* ---------- 右键空白菜单 ---------- */

function stageMenu(event) {
  const cfg = store.get();
  const foldersOn = !cfg.settings.experimental || cfg.settings.experimental.folders !== false;
  // 空白右键只保留「创建」类入口；壁纸、布局、极简、同步、设置等在设置抽屉或顶栏已有入口
  const items = [
    { label: '添加链接', kbd: 'N', onSelect: () => openLinkDialog({ mode: 'add' }) },
    { label: '添加组件…', onSelect: () => openWidgetStore() },
    ...(foldersOn
      ? [{
          label: '新建文件夹',
          onSelect: () =>
            openPrompt({
              title: '新建文件夹',
              label: '文件夹名称',
              placeholder: '例如 工作 / 学习 / 导航',
              confirmText: '创建',
              onConfirm: (name) => {
                store.addFolder(name);
                toast('已新建文件夹：把桌面图标拖进去即可收纳');
              }
            })
        }]
      : [])
  ];
  openMenu(event.clientX, event.clientY, items);
}

/* ---------- 分组滚轮切换（B10 / B11） ---------- */

let wheelAcc = 0;
let wheelLockUntil = 0;

function bindWheelGroups() {
  const stage = $('stage');
  if (!stage) return;
  stage.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      const target = e.target;
      if (target.closest && target.closest('.searchbar, .search-panel, .drawer, .modal, .menu, textarea, #quickfind, #app-panel, #store-panel, #wallpaper-panel, #sidebar')) return;
      const doc = document.documentElement;
      if (doc.scrollHeight > window.innerHeight + 2) return; // 页面可滚动时不劫持
      const now = Date.now();
      if (now < wheelLockUntil) return;
      // 方向反转时清零，避免来回抖动
      if (wheelAcc && Math.sign(wheelAcc) !== Math.sign(e.deltaY)) wheelAcc = 0;
      wheelAcc += e.deltaY;
      if (Math.abs(wheelAcc) < 60) return;
      const dir = wheelAcc > 0 ? 1 : -1;
      wheelAcc = 0;
      const moved = store.cycleGroup(dir);
      if (moved) {
        wheelLockUntil = now + 420;
      } else if (store.get().settings.groupLoop === false) {
        wheelLockUntil = now + 260;
      }
    },
    { passive: true }
  );
}

/* ---------- 渲染 ---------- */

function renderAll() {
  const cfg = store.get();
  theme.apply(cfg);
  paintEngineButton();
  renderSidebar();
  renderGroups();
  renderGrid();
  paintFooterQuote();
  paintSyncDot(sync.status());
}

/* ---------- 全局键盘 ---------- */

function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function bindKeys() {
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (isModalOpen()) {
        closeModal();
        closePrompt();
        return;
      }
      if ($('menu') && !$('menu').hidden) {
        closeMenu();
        return;
      }
      if (isQuickfindOpen()) {
        closeQuickfind();
        return;
      }
      if (isWidgetStoreOpen()) {
        closeWidgetStore();
        return;
      }
      if (isBookmarksOpen()) {
        closeBookmarksApp();
        return;
      }
      if (isWallpaperAppOpen()) {
        closeWallpaperApp();
        return;
      }
      if (isFolderPopOpen()) {
        closeFolderPop();
        return;
      }
      if (drawerIsOpen()) {
        closeDrawer();
        return;
      }
      if (store.get().settings.minimal) {
        store.toggleMinimal(false);
        return;
      }
      closeSearchPanel();
      const active = document.activeElement;
      if (isTypingTarget(active)) active.blur();
      return;
    }

    // Ctrl/⌘ + F 快速查找（C18），输入框内也生效
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'f' || e.key === 'F')) {
      e.preventDefault();
      closeSearchPanel();
      openQuickfind();
      return;
    }

    // D10 全局搜索 Alt + C：任意位置（含输入框内）呼出页内快速查找
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === 'c' || e.key === 'C' || e.code === 'KeyC')) {
      e.preventDefault();
      closeSearchPanel();
      openQuickfind();
      return;
    }

    if (isTypingTarget(e.target)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (isQuickfindOpen() || isWidgetStoreOpen() || isBookmarksOpen() || isWallpaperAppOpen() || drawerIsOpen() || isModalOpen() || !$('menu').hidden) return;

    if (e.key === '/') {
      e.preventDefault();
      $('search-input').focus();
      $('search-input').select();
    } else if (e.key === ',') {
      e.preventDefault();
      toggleDrawer();
    } else if (e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      openLinkDialog({ mode: 'add' });
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      openQuickfind();
    } else if (e.key === '[' || e.key === ']') {
      e.preventDefault();
      store.cycleGroup(e.key === ']' ? 1 : -1);
    }
  });
}

/* ---------- 右键菜单添加（J3 contextMenus → tinytab.pending） ---------- */

async function consumePending() {
  if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
  if (isModalOpen() || isQuickfindOpen() || isBookmarksOpen()) return;
  let res;
  try {
    res = await chrome.storage.local.get(PENDING_KEY);
  } catch {
    return;
  }
  const list = res && Array.isArray(res[PENDING_KEY]) ? res[PENDING_KEY] : [];
  if (!list.length) return;
  const fresh = list.filter((p) => p && p.url && Date.now() - (p.ts || 0) < 5 * 60 * 1000);
  try {
    await chrome.storage.local.remove(PENDING_KEY);
  } catch {
    /* ignore */
  }
  if (!fresh.length) return;
  const last = fresh[fresh.length - 1];
  openLinkDialog({ mode: 'add', prefill: { url: last.url, title: last.title || '' } });
}

/* ---------- 启动 ---------- */

async function boot() {
  // 先加载本地壁纸预览缓存，再读配置镜像首屏快照；随后解析当前本地壁纸 objectURL，保证首帧不闪
  await preloadLocalWallpapers();
  await store.load();
  await prepareLocalWallpaper(store.get().settings && store.get().settings.wallpaper);
  await sync.loadMode();

  theme.watchSystemTheme(() => theme.apply(store.get()));
  initMenu();
  initSettings();
  initGrid();
  initSearchbox();
  initQuickfind();
  initSidebar();
  initWallpaper();
  renderAll();

  updateClock();
  scheduleClock();

  // 首屏内容已由真实状态渲染完成，再淡入主体，避免显示未初始化的骨架 / 默认主题
  requestAnimationFrame(markPageReady);
  setTimeout(markPageReady, 160);

  // 订阅数据变更
  store.subscribe((cfg, reason) => {
    theme.apply(cfg);
    paintEngineButton();
    renderSidebar();
    renderGroups();
    if (reason !== 'memo' && reason !== 'widget-data' && reason !== 'wallpaper') renderGrid();
    paintFooterQuote();
    refreshSettings();
    if (reason === 'settings' || reason === 'remote' || reason === 'import' || reason === 'engine-add' || reason === 'engine-remove') {
      refreshSearchPanel();
    }
    if (reason === 'settings' || reason === 'remote' || reason === 'import') {
      updateClock();
      scheduleClock();
    }
    if (reason !== 'remote') sync.schedulePush();
  });

  // 跨标签页同步
  store.watchStorage();

  // 搜索
  const form = $('search-form');
  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submitFromInput();
    });
  }
  const engineBtn = $('engine-btn');
  if (engineBtn) engineBtn.addEventListener('click', engineMenu);
  const input = $('search-input');
  if (input) input.addEventListener('blur', () => setTimeout(() => closeSearchPanel(), 120));

  // 空白处右键：主页菜单
  document.addEventListener('contextmenu', (e) => {
    const inTile = e.target.closest && e.target.closest('.tile');
    const inChrome =
      e.target.closest &&
      e.target.closest('.group-tab, .searchbar, .search-panel, .drawer, .modal, .menu, .add-tile, .group-add, .topbar, #quickfind, #app-panel, #store-panel, #wallpaper-panel, #sidebar, .folder-pop');
    if (inTile || inChrome) return;
    e.preventDefault();
    stageMenu(e);
  });

  // 同步状态点
  const dot = $('sync-dot');
  if (dot) {
    dot.addEventListener('click', () => {
      if (!sync.isConfigured()) {
        toggleDrawer();
        toast(sync.getMode() === 'off' ? '先在设置 → 同步里选择并配置同步方式' : '先在设置里完成同步配置');
        return;
      }
      sync.pull();
    });
  }
  window.addEventListener('tinytab:sync', (e) => paintSyncDot(e.detail));
  // 组件弹窗关闭后刷新桌面磁贴，让弹窗里的修改立即同步回首页
  window.addEventListener('tinytab:widget-refresh', () => renderGrid());

  // 极简模式退出
  const exit = $('minimal-exit');
  if (exit) exit.addEventListener('click', () => store.toggleMinimal(false));

  // 组件商城入口
  const storeBtn = $('btn-store');
  if (storeBtn) storeBtn.addEventListener('click', () => openWidgetStore());

  // 书签管理入口
  const bmBtn = $('btn-bookmarks');
  if (bmBtn) bmBtn.addEventListener('click', () => openBookmarksApp());

  // 窗口重新可见/聚焦时刷新时钟并检查待添加队列
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      updateClock();
      consumePending();
    }
  });
  window.addEventListener('focus', () => consumePending());

  bindKeys();
  bindWheelGroups();

  // 开发预览：newtab.html?panel=settings|add|memo|minimal|quickfind|bookmarks|wallpapers|store|widgets
  const panel = new URLSearchParams(location.search).get('panel');
  if (panel === 'settings') toggleDrawer();
  else if (panel === 'add') openLinkDialog({ mode: 'add' });
  else if (panel === 'minimal') store.toggleMinimal(true);
  else if (panel === 'quickfind') openQuickfind();
  else if (panel === 'bookmarks') openBookmarksApp();
  else if (panel === 'wallpapers') openWallpaperApp();
  else if (panel === 'store') openWidgetStore();
  else if (panel === 'memo' && !store.get().widgets.some((x) => x.type === 'memo')) {
    store.addWidget('memo');
  } else if (panel === 'widgets') {
    // 演示：把全部本地/内置组件各放一个（联网组件只展示离线/错误态，不触发额外请求问题）
    const types = Object.keys(WIDGETS);
    for (const t of types) {
      if (!store.get().widgets.some((w) => w.type === t)) store.addWidget(t, store.get().activeGroupId, { w: WIDGETS[t].w || 2 });
    }
  }

  // 首屏同步：本地已配置 WebDAV 才自动拉取/首次推送
  sync.autoStart();
  consumePending();
}

function markPageReady() {
  document.documentElement.classList.add('tt-ready');
}

boot().catch((err) => {
  console.error('[tinytab] boot failed', err);
  markPageReady();
  const clock = document.getElementById('clock-date');
  if (clock) clock.textContent = '启动失败，请打开控制台查看错误';
});