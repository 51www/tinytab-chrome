/**
 * background.js —— MV3 Service Worker（v0.3.0 / M3）
 * J3 contextMenus：页面右键 / 链接右键添加
 * C3 action：点击扩展图标一键添加当前页（activeTab + scripting 读取页面标题与地址）
 * J7 omnibox：地址栏输入 tt + 空格，搜索并打开 TinyTab 图标
 * J5 alarms：壁纸自动切换节拍，到点写入 tinytab.wallpaperDue，由新标签页执行切换
 * 结果统一暂存 chrome.storage.local 的 tinytab.pending，由新标签页读取后预填添加弹窗。
 */

import { matchesPinyin } from './pinyin.js';

const MENU_PAGE = 'tinytab-add-page';
const MENU_LINK = 'tinytab-add-link';
const PENDING_KEY = 'tinytab.pending';
const CONFIG_KEY = 'tinytab.config';
const DUE_KEY = 'tinytab.wallpaperDue';
const ALARM = 'tinytab-wallpaper';
const MAX_PENDING = 5;

/* ---------- 待添加队列 ---------- */

async function enqueue(url, title) {
  if (!url || !/^https?:/i.test(url)) return false;
  try {
    const res = await chrome.storage.local.get(PENDING_KEY);
    const list = Array.isArray(res[PENDING_KEY]) ? res[PENDING_KEY] : [];
    list.push({ url, title: title || '', ts: Date.now() });
    await chrome.storage.local.set({ [PENDING_KEY]: list.slice(-MAX_PENDING) });
    return true;
  } catch (err) {
    console.warn('[tinytab] pending save failed', err);
    return false;
  }
}

/* ---------- 右键菜单（J3） ---------- */

function createMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_PAGE,
      title: '添加此页到 TinyTab',
      contexts: ['page']
    });
    chrome.contextMenus.create({
      id: MENU_LINK,
      title: '添加此链接到 TinyTab',
      contexts: ['link']
    });
  });
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  let url = '';
  let title = '';
  if (info.menuItemId === MENU_LINK) {
    url = info.linkUrl || '';
    title = info.selectionText || '';
  } else if (info.menuItemId === MENU_PAGE) {
    url = info.pageUrl || (tab && (tab.url || tab.pendingUrl)) || '';
    title = (tab && tab.title) || '';
  }
  await enqueue(url, title);
});

/* ---------- C3 扩展图标一键添加当前页 ---------- */

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || !tab.id) return;
  let url = tab.url || tab.pendingUrl || '';
  let title = tab.title || '';
  try {
    // activeTab + scripting：读取页面真实标题与地址（不注入持久脚本）
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({ url: location.href, title: document.title })
    });
    if (res && res.result && res.result.url) {
      url = res.result.url;
      title = res.result.title || title;
    }
  } catch {
    /* chrome:// 等受限页面无法注入，退回标签页信息 */
  }
  const ok = await enqueue(url, title);
  if (ok) {
    try {
      await chrome.action.setBadgeBackgroundColor({ color: '#3b82f6' });
      await chrome.action.setBadgeText({ text: '+' });
      setTimeout(() => chrome.action.setBadgeText({ text: '' }).catch(() => {}), 2500);
    } catch {
      /* 忽略角标失败 */
    }
  }
});

/* ---------- J7 地址栏关键字 tt（omnibox） ---------- */

function escapeXml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

async function readLinks() {
  try {
    const res = await chrome.storage.local.get(CONFIG_KEY);
    const cfg = res[CONFIG_KEY];
    if (!cfg || !Array.isArray(cfg.links)) return [];
    const out = [];
    const groupName = new Map((cfg.groups || []).map((g) => [g.id, g.name]));
    for (const l of cfg.links) {
      if (!l) continue;
      if (l.kind === 'folder' && Array.isArray(l.children)) {
        for (const c of l.children) out.push({ title: c.title, url: c.url, group: l.title || groupName.get(l.groupId) || '' });
      } else if (l.url) {
        out.push({ title: l.title || l.url, url: l.url, group: groupName.get(l.groupId) || '' });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function findMatches(links, text) {
  const q = String(text || '').trim().toLowerCase();
  if (!q) return links.slice(0, 8);
  return links
    .filter((l) => (l.title || '').toLowerCase().includes(q) || (l.url || '').toLowerCase().includes(q) || matchesPinyin(l.title || '', q) || (l.group || '').toLowerCase().includes(q))
    .slice(0, 8);
}

if (chrome.omnibox) {
  chrome.omnibox.setDefaultSuggestion({ description: '在 TinyTab 图标中搜索并打开（输入 tt 后按空格）' });

  chrome.omnibox.onInputChanged.addListener(async (text, suggest) => {
    const links = await readLinks();
    const hits = findMatches(links, text);
    const list = hits.map((l) => ({
      content: l.url,
      description: `${escapeXml(l.title)} <dim>${escapeXml(l.group)} · ${escapeXml(l.url)}</dim>`
    }));
    const q = String(text || '').trim();
    if (q) list.push({ content: 'q:' + q, description: `用必应搜索 <match>${escapeXml(q)}</match>` });
    suggest(list);
  });

  chrome.omnibox.onInputEntered.addListener(async (text) => {
    const input = String(text || '').trim();
    if (!input) return;
    if (/^q:/i.test(input)) {
      chrome.tabs.create({ url: 'https://cn.bing.com/search?q=' + encodeURIComponent(input.slice(2)) });
      return;
    }
    if (/^https?:\/\//i.test(input)) {
      chrome.tabs.create({ url: input });
      return;
    }
    const links = await readLinks();
    const exact = links.find((l) => (l.title || '').toLowerCase() === input.toLowerCase());
    const hits = findMatches(links, input);
    const target = exact || hits[0];
    if (target && target.url) chrome.tabs.create({ url: target.url });
    else chrome.tabs.create({ url: 'https://cn.bing.com/search?q=' + encodeURIComponent(input) });
  });
}

/* ---------- J5 alarms：壁纸自动切换节拍 ---------- */

async function syncWallpaperAlarm() {
  if (!chrome.alarms) return;
  try {
    const res = await chrome.storage.local.get(CONFIG_KEY);
    const cfg = res[CONFIG_KEY];
    const auto = cfg && cfg.settings && cfg.settings.wallpaper && cfg.settings.wallpaper.auto;
    if (auto && auto.enabled) {
      const minutes = Math.max(1, Math.min(1440, Number(auto.minutes) || 30));
      await chrome.alarms.create(ALARM, { periodInMinutes: minutes });
    } else {
      await chrome.alarms.clear(ALARM);
    }
  } catch (err) {
    console.warn('[tinytab] alarm sync failed', err);
  }
}

if (chrome.alarms) {
  chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name !== ALARM) return;
    try {
      await chrome.storage.local.set({ [DUE_KEY]: Date.now() });
    } catch {
      /* ignore */
    }
  });
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[CONFIG_KEY]) syncWallpaperAlarm();
});

chrome.runtime.onInstalled.addListener(() => {
  createMenus();
  syncWallpaperAlarm();
});

chrome.runtime.onStartup.addListener(() => {
  syncWallpaperAlarm();
});