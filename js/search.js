/**
 * search.js —— 搜索引擎与输入判定
 * D1 引擎图标切换 / D2 多引擎内置 / D9 自定义引擎 / D11 URL 与关键词判定 / D8 算式
 */

import { evaluate, formatNumber } from './calc.js';

export const ENGINES = [
  { id: 'bing', name: '必应', short: 'B', color: '#0c8484', url: 'https://www.bing.com/search?q=%s' },
  { id: 'google', name: 'Google', short: 'G', color: '#4285f4', url: 'https://www.google.com/search?q=%s' },
  { id: 'baidu', name: '百度', short: '百', color: '#2932e1', url: 'https://www.baidu.com/s?wd=%s' },
  { id: 'ddg', name: 'DuckDuckGo', short: 'DDG', color: '#de5833', url: 'https://duckduckgo.com/?q=%s' },
  { id: 'github', name: 'GitHub', short: 'GH', color: '#24292f', url: 'https://github.com/search?q=%s&type=repositories' },
  { id: 'stackoverflow', name: 'Stack Overflow', short: 'SO', color: '#f48024', url: 'https://stackoverflow.com/search?q=%s' },
  { id: 'mdn', name: 'MDN', short: 'MDN', color: '#1f2937', url: 'https://developer.mozilla.org/zh-CN/search?q=%s' },
  { id: 'npm', name: 'npm', short: 'npm', color: '#cb3837', url: 'https://www.npmjs.com/search?q=%s' },
  { id: 'zhihu', name: '知乎', short: '知', color: '#0084ff', url: 'https://www.zhihu.com/search?type=content&q=%s' },
  { id: 'bilibili', name: '哔哩哔哩', short: 'B', color: '#fb7299', url: 'https://search.bilibili.com/all?keyword=%s' },
  { id: 'juejin', name: '掘金', short: '掘', color: '#1e80ff', url: 'https://juejin.cn/search?query=%s' }
];

const CUSTOM_COLORS = ['#0d9488', '#7c3aed', '#db2777', '#ea580c', '#0891b2', '#4f46e5', '#16a34a', '#be123c'];

/** 内置 + 自定义引擎的完整列表 */
export function allEngines(custom = []) {
  const extra = (Array.isArray(custom) ? custom : [])
    .filter((e) => e && e.id && e.name && e.url && e.url.includes('%s'))
    .map((e) => ({
      id: e.id,
      name: e.name,
      short: e.short || Array.from(e.name)[0].toUpperCase(),
      color: e.color || CUSTOM_COLORS[0],
      url: e.url,
      custom: true
    }));
  return [...ENGINES, ...extra];
}

export function getEngine(id, custom = []) {
  const list = allEngines(custom);
  return list.find((e) => e.id === id) || ENGINES[0];
}

export function customColor(index) {
  return CUSTOM_COLORS[index % CUSTOM_COLORS.length];
}

/** 生成自定义引擎的存储对象 */
export function makeCustomEngine({ name, url, id }) {
  const clean = String(name || '').trim().slice(0, 16) || '自定义';
  let template = String(url || '').trim();
  if (!template.includes('%s')) {
    // 没写占位符就追加查询串
    template += (template.includes('?') ? '&' : '?') + 'q=%s';
  }
  return {
    id: id || 'c-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: clean,
    short: Array.from(clean)[0].toUpperCase(),
    url: template
  };
}

/**
 * 判定输入：返回
 *   { type:'url', url } | { type:'calc', value, raw } | { type:'search', url, query } | null
 */
export function resolveInput(raw, engineId, customEngines = []) {
  const input = String(raw || '').trim();
  if (!input) return null;

  if (/^(https?|file|ftp|chrome|edge):\/\//i.test(input)) {
    return { type: 'url', url: input };
  }
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/i.test(input)) {
    return { type: 'url', url: 'http://' + input };
  }
  if (/^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(input)) {
    return { type: 'url', url: 'http://' + input };
  }
  // 无空格且形如域名
  if (
    !/\s/.test(input) &&
    /^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(input) &&
    /\.(com|cn|net|org|io|dev|co|me|app|ai|info|xyz|top|so|gg|tv|cc|edu|gov|site|tech|pro)(:\d+)?(\/|$)/i.test(input)
  ) {
    return { type: 'url', url: 'https://' + input };
  }
  // 宽松兜底：无空格 + 有点 + 不是纯数字
  if (!/\s/.test(input) && /^[\w-]+(\.[\w-]+)+(\/.*)?$/.test(input) && !/^[\d.]+$/.test(input)) {
    return { type: 'url', url: 'https://' + input };
  }

  // 简单算式（D8）
  const value = evaluate(input);
  if (value !== null) {
    return { type: 'calc', value: formatNumber(value), raw: input };
  }

  const engine = getEngine(engineId, customEngines);
  return {
    type: 'search',
    url: engine.url.replace('%s', encodeURIComponent(input)),
    query: input,
    engine
  };
}