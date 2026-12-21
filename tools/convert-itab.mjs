#!/usr/bin/env node
/**
 * convert-itab.mjs —— 把 iTab 导出的 .itabdata 备份转换成 TinyTab 的配置 JSON（供「导入 JSON」或脚本写入使用）
 *
 * 用法：
 *   node tools/convert-itab.mjs <备份.itabdata> [--base <现有 TinyTab 配置.json>] [--out <输出.json>]
 *
 * 说明：
 * - iTab 的 navConfig 每一项是「分组」，children 里的 component 转成 TinyTab 组件、其余转成图标链接
 * - iTab 自带的「添加图标」占位（itab://add）会被跳过
 * - 图标：iTab 文字图标 → TinyTab 文字图标（保留字与背景色）；iTab 提供的图标 URL → 图片图标（加载失败会自动退回首字图标）
 * - 组件：weather → weather、calendar → calendar、daysMatter → countdown（倒数日）、notes → memo、
 *   stock → stock、todo → todo、translate → translate；iTab 组件里的内容（如备忘录正文）不在备份里，转换后为初始空数据
 * - 排序：按 iTab 12 栏布局里的位置（行、列）从上到下、从左到右排成 TinyTab 的 order
 * - --base 传入现有 TinyTab 配置时，沿用其 appearance/settings（壁纸、主题、布局等），只替换分组、图标与组件；
 *   不传则使用 TinyTab 默认设置
 * - 不修改任何线上数据：只输出 JSON 文件或摘要，写入浏览器/同步由调用方决定
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith('--'));
function opt(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
}
if (!input) {
  console.error('用法：node tools/convert-itab.mjs <备份.itabdata> [--base <tinyTab配置.json>] [--out <输出.json>]');
  process.exit(1);
}

const basePath = opt('--base');
const outPath = opt('--out');

const raw = JSON.parse(fs.readFileSync(input, 'utf8'));
if (!raw || !Array.isArray(raw.navConfig)) {
  console.error('不是有效的 iTab 备份：缺少 navConfig');
  process.exit(1);
}

const uid = () => crypto.randomUUID();

/** iTab 里从网页复制的标题可能带有零宽字符 / 方向控制符，这里清掉并压缩空白 */
function cleanText(v, max = 60) {
  return String(v == null ? '' : v)
    .replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function parsePos(pos) {
  // iTab pos 形如 "4:1,13;12:1,5"（4 栏 / 12 栏布局），取 12 栏的 列,行
  const m = String(pos || '').match(/(?:^|;)12:(\d+),(\d+)/);
  if (!m) return { c: 999, r: 999 };
  return { c: Number(m[1]), r: Number(m[2]) };
}

function parseSize(size, fallback = { w: 2, h: 2 }) {
  const m = String(size || '').match(/^(\d+)x(\d+)$/);
  if (!m) return { ...fallback };
  return {
    w: Math.max(1, Math.min(12, Number(m[1]) || fallback.w)),
    h: Math.max(1, Math.min(6, Number(m[2]) || fallback.h))
  };
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function iconOf(child) {
  if (child.type === 'text') {
    const text = cleanText(child.iconText || child.name || '', 4);
    const bg = HEX.test(String(child.backgroundColor || '')) ? child.backgroundColor : '';
    return { type: 'text', value: text, bg, size: '', width: 1, zoom: 100 };
  }
  if (child.src && /^https?:\/\//i.test(child.src)) {
    return { type: 'image', value: child.src, bg: '', size: '', width: 1, zoom: 100 };
  }
  return { type: 'auto', value: '', bg: '', size: '', width: 1, zoom: 100 };
}

/** iTab 组件 → TinyTab 组件定义（type / 初始 data） */
function mapWidget(child) {
  const comp = String(child.component || '').toLowerCase();
  const cfg = child.config && typeof child.config === 'object' ? child.config : {};
  switch (comp) {
    case 'weather':
      return { type: 'weather', data: { city: '北京', lat: 39.9075, lon: 116.3972, cache: null } };
    case 'calendar':
      return { type: 'calendar', data: {} };
    case 'daysmatter': {
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(cfg.target || '')) ? cfg.target : '';
      return {
        type: 'countdown',
        data: { events: date ? [{ id: uid(), name: cleanText(cfg.name || child.name || '倒数日', 24) || '倒数日', date }] : [] }
      };
    }
    case 'notes':
    case 'memo':
      return { type: 'memo', data: { text: '' } };
    case 'stock':
      return { type: 'stock', data: { codes: ['sh000001', 'sz399001', 'sh600519'], holdings: [], screenshot: '', cache: { ts: 0, quotes: {} } } };
    case 'todo':
      return { type: 'todo', data: { todos: [] } };
    case 'translate':
      return { type: 'translate', data: {} };
    default:
      return null;
  }
}

const groups = [];
const links = [];
const widgets = [];
const skipped = [];

for (const nav of raw.navConfig) {
  if (!nav || typeof nav !== 'object') continue;
  const gid = 'g-itab-' + (cleanText(nav.id, 40).replace(/[^A-Za-z0-9_-]/g, '') || groups.length + 1);
  const name = cleanText(nav.name, 24) || '未命名';
  if (groups.some((g) => g.id === gid)) continue;
  groups.push({ id: gid, name });

  const items = [];
  for (const child of Array.isArray(nav.children) ? nav.children : []) {
    if (!child || typeof child !== 'object') continue;
    const { c, r } = parsePos(child.pos);
    const sortKey = r * 1000 + c;
    if (child.type === 'component') {
      const mapped = mapWidget(child);
      if (!mapped) {
        skipped.push(`${name} / 组件 ${child.component || child.name || '?'}（TinyTab 没有对应组件）`);
        continue;
      }
      items.push({
        sortKey,
        widget: {
          id: uid(),
          type: mapped.type,
          groupId: gid,
          order: 0,
          size: parseSize(child.size, { w: 2, h: 2 }),
          pos: null,
          locked: false,
          data: mapped.data
        }
      });
      continue;
    }
    if (!child.url || /^itab:\/\//i.test(String(child.url))) {
      skipped.push(`${name} / ${cleanText(child.name) || '?'}（iTab 占位链接）`);
      continue;
    }
    if (child.type !== 'text' && child.type !== 'icon') {
      skipped.push(`${name} / ${cleanText(child.name) || '?'}（未知类型 ${child.type}）`);
      continue;
    }
    items.push({
      sortKey,
      link: {
        id: uid(),
        groupId: gid,
        title: cleanText(child.name, 60) || cleanText(child.url, 60),
        url: String(child.url).trim(),
        icon: iconOf(child),
        order: 0,
        pos: null
      }
    });
  }
  items.sort((a, b) => a.sortKey - b.sortKey);
  items.forEach((it, i) => {
    const order = (i + 1) * 10;
    if (it.link) {
      it.link.order = order;
      links.push(it.link);
    } else {
      it.widget.order = order;
      widgets.push(it.widget);
    }
  });
}

// 现有配置：只借用 settings（外观/壁纸/搜索等），其余按 iTab 数据重建；不传 --base 时留空对象，TinyTab 导入时会自动补齐默认设置
let settings = {};
const baseCfg = basePath ? JSON.parse(fs.readFileSync(basePath, 'utf8')) : null;
if (baseCfg && baseCfg.settings && typeof baseCfg.settings === 'object') settings = baseCfg.settings;

const config = {
  version: 1,
  updatedAt: Date.now(),
  activeGroupId: groups[0].id,
  settings,
  groups,
  links,
  widgets
};
// updatedAt 至少比 base 新
if (baseCfg && Number(baseCfg.updatedAt) >= config.updatedAt) config.updatedAt = Number(baseCfg.updatedAt) + 1;

if (outPath) {
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(config, null, 2), 'utf8');
}

console.log(`分组 ${groups.length} 个：${groups.map((g) => g.name).join(' / ')}`);
console.log(`图标链接 ${links.length} 个，组件 ${widgets.length} 个：${widgets.map((w) => w.type).join(', ')}`);
if (skipped.length) console.log(`跳过 ${skipped.length} 项：\n  ${skipped.join('\n  ')}`);
if (outPath) console.log(`已写入 ${path.resolve(outPath)}`);
else console.log(JSON.stringify(config));