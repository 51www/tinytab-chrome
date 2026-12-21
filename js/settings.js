/**
 * settings.js —— 设置抽屉（M2 分区：主题外观 / 时间日期 / 搜索 / 布局与图标 / 行为 / 同步 / 备份与恢复 / 侧边栏 / 关于）
 * I1 设置入口 · I2 搜索 · I3 主题外观 · I4 侧边栏(占位) · I6 布局与图标 · I7 时间日期 · I8 备份与恢复
 */

import * as store from './store.js';
import * as sync from './sync.js';
import { el, svgIcon, toast } from './ui.js';
import { allEngines, makeCustomEngine, customColor } from './search.js';
import { getHistory, clearHistory, loadHistory } from './searchbox.js';
import { downloadText, pickFile } from './platform.js';
import { TRANSLATE_SOURCES } from './translate.js';
import { openWallpaperApp, randomWallpaper, SOURCES as WALLPAPER_SOURCES, sourceLabel } from './wallpaper.js';
import { importLocalWallpaper, resolveLocalUrl, localRefOf, IMAGE_ACCEPT, VIDEO_ACCEPT } from './local-wallpaper.js';

const CLOCK_FONTS = [
  ['sans', '默认无衬线（系统 UI 字体）'],
  ['mono', '等宽（SF Mono / Consolas）'],
  ['serif', '衬线（Georgia / 宋体）'],
  ['rounded', '圆体（苹方 / 幼圆 / Segoe UI）'],
  ['kaiti', '楷体（Kaiti SC / 楷体）'],
  ['fangsong', '仿宋（STFangsong / 仿宋）'],
  ['simhei', '黑体（SimHei / 黑体）'],
  ['simsun', '宋体（SimSun / 宋体）'],
  ['georgia', 'Georgia'],
  ['impact', 'Impact'],
  ['courier', 'Courier New']
];

const WP_TRANSITIONS = [
  ['fade', '淡入淡出'],
  ['zoom', '缓慢缩放'],
  ['slide', '横向滑入'],
  ['none', '无动效']
];

const GRADIENTS = [
  'linear-gradient(135deg, #0b1220 0%, #16233c 48%, #1d3b36 100%)',
  'linear-gradient(135deg, #1a1423 0%, #3d2c4a 55%, #b4707c 100%)',
  'linear-gradient(135deg, #08131f 0%, #0f3b4c 50%, #2f8f7a 100%)',
  'radial-gradient(120% 120% at 20% 0%, #243b55 0%, #141e30 62%)',
  'linear-gradient(135deg, #101820 0%, #2b2b2b 60%, #4a4a4a 100%)',
  'linear-gradient(135deg, #f6d365 0%, #fda085 100%)'
];

const COLORS = ['#0f172a', '#101418', '#1f2937', '#26303f', '#f7f8fa', '#fdf4e3'];

/* 设置左侧导航线性图标（iTab 风格：图标 + 文字） */
const NAV_ICON_PATHS = {
  appearance:
    '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  layout: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  behavior: '<path d="M4 7h10M4 12h16M4 17h7"/><circle cx="18" cy="7" r="2"/><circle cx="14" cy="17" r="2"/>',
  wallpaper: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-4.5-4.5L7 20"/>',
  sync: '<path d="M7 18a4 4 0 0 1-.5-7.97A6 6 0 0 1 18 9.5a3.5 3.5 0 0 1 1.5 6.8"/><path d="M12 12v8M9 17l3 3 3-3"/>',
  data: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.66 3.58 3 8 3s8-1.34 8-3V6"/><path d="M4 12v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/>',
  experimental: '<path d="M9 3h6M10 3v6l-5.5 9a2 2 0 0 0 1.7 3h11.6a2 2 0 0 0 1.7-3L14 9V3"/><path d="M7.5 15h9"/>',
  about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>'
};

function navIconSvg(key) {
  const body = NAV_ICON_PATHS[key] || '';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

let built = false;
const refs = {};

const drawerEl = () => document.getElementById('drawer');
const backdropEl = () => document.getElementById('drawer-backdrop');

/* ---------- 小部件 ---------- */

function row(label, control, desc) {
  return el('div', { class: 'row' }, [
    el('div', {}, [
      el('div', { class: 'row-label', text: label }),
      desc ? el('p', { class: 'row-desc', text: desc }) : null
    ]),
    control
  ]);
}

function segmented(name, options, current, onPick) {
  const wrap = el('div', { class: 'segmented', role: 'group', dataset: { seg: name } });
  for (const opt of options) {
    const btn = el('button', {
      type: 'button',
      text: opt.label,
      dataset: { value: opt.value },
      'aria-pressed': String(opt.value === current)
    });
    btn.addEventListener('click', () => onPick(opt.value));
    wrap.append(btn);
  }
  return wrap;
}

function toggle(name, checked, onChange, label) {
  const btn = el('button', {
    class: 'switch',
    type: 'button',
    role: 'switch',
    'aria-checked': String(!!checked),
    'aria-label': label || name,
    dataset: { toggle: name }
  });
  btn.addEventListener('click', () => {
    onChange(btn.getAttribute('aria-checked') !== 'true');
  });
  return btn;
}

function btn(label, onClick, variant = '') {
  const node = el('button', { class: `btn ${variant}`.trim(), type: 'button', text: label });
  node.addEventListener('click', onClick);
  return node;
}

function section(title, ...children) {
  return el('section', { class: 'section' }, [el('h3', { class: 'section-title', text: title }), ...children]);
}

/* ---------- 主题外观（I3） ---------- */

function buildAppearance(cfg) {
  const s = cfg.settings;
  const wp = s.wallpaper;

  refs.themeSeg = segmented(
    'theme',
    [
      { value: 'auto', label: '跟随系统' },
      { value: 'light', label: '浅色' },
      { value: 'dark', label: '深色' }
    ],
    s.theme,
    (value) => store.setSetting('theme', value)
  );

  const wpSeg = segmented(
    'wallpaper',
    [
      { value: 'color', label: '纯色' },
      { value: 'gradient', label: '渐变' },
      { value: 'image', label: '图片' },
      { value: 'video', label: '视频' }
    ],
    wp.type,
    (value) => {
      const cur = store.get().settings.wallpaper;
      if (value === 'color') {
        store.setWallpaper({ type: 'color', value: cur.type === 'color' ? cur.value : '#0f172a' });
      } else if (value === 'gradient') {
        store.setWallpaper({ type: 'gradient', value: cur.type === 'gradient' ? cur.value : GRADIENTS[0] });
      } else if (value === 'video') {
        store.setWallpaper({ type: 'video', value: cur.type === 'video' ? cur.value : '', video: cur.type === 'video' ? cur.value : '' });
        setTimeout(() => refs.videoInput && refs.videoInput.focus(), 60);
      } else {
        store.setWallpaper({ type: 'image', value: cur.type === 'image' ? cur.value : '' });
        setTimeout(() => refs.imageInput && refs.imageInput.focus(), 60);
      }
    }
  );
  refs.wpSeg = wpSeg;

  // 纯色
  const colorInput = el('input', {
    class: 'field',
    type: 'color',
    value: wp.type === 'color' ? wp.value : '#0f172a',
    'aria-label': '壁纸颜色'
  });
  colorInput.addEventListener('input', () => store.setWallpaper({ type: 'color', value: colorInput.value }));
  refs.colorInput = colorInput;

  const colorRow = el(
    'div',
    { class: 'swatches' },
    COLORS.map((c) => {
      const sw = el('button', { class: 'swatch', type: 'button', style: `background:${c}`, dataset: { color: c }, 'aria-label': c });
      sw.addEventListener('click', () => store.setWallpaper({ type: 'color', value: c }));
      return sw;
    })
  );

  refs.wpColor = el('div', { class: 'wp-panel', dataset: { wp: 'color' } }, [row('颜色', colorInput), colorRow]);

  // 渐变
  const gradientRow = el(
    'div',
    { class: 'swatches' },
    GRADIENTS.map((g, i) => {
      const sw = el('button', {
        class: 'swatch swatch-wide swatch-grad',
        type: 'button',
        style: `background:${g}`,
        dataset: { gradient: g },
        'aria-label': `渐变预设 ${i + 1}`
      });
      sw.addEventListener('click', () => store.setWallpaper({ type: 'gradient', value: g }));
      return sw;
    })
  );
  refs.wpGradient = el('div', { class: 'wp-panel', dataset: { wp: 'gradient' } }, [gradientRow]);

  // 图片：URL + 本地图片上传
  const imageInput = el('input', {
    class: 'field',
    type: 'text',
    spellcheck: 'false',
    placeholder: 'https://example.com/wallpaper.jpg',
    value: wp.type === 'image' && !String(wp.value || '').startsWith('local:') ? wp.value : ''
  });
  refs.imageInput = imageInput;
  const applyImage = () => {
    const url = imageInput.value.trim();
    if (!url) {
      toast('请填写图片地址，或点击「上传本地图片」', 'error');
      return;
    }
    store.setWallpaper({ type: 'image', value: url, source: 'url', title: '', video: '' });
    toast('壁纸已更新');
  };
  imageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyImage();
    }
  });
  const uploadLocalImage = async () => {
    const file = await pickFile(IMAGE_ACCEPT);
    if (!file) return;
    toast('正在处理本地图片…', 'info', 1800);
    try {
      const meta = await importLocalWallpaper(file);
      const ref = localRefOf(meta.id);
      const url = await resolveLocalUrl(ref);
      if (!url) throw new Error('本地图片保存后无法读取');
      store.setWallpaper({ type: 'image', value: ref, source: 'local', title: meta.name, video: '' });
      if (imageInput) imageInput.value = '';
      toast(`已设为本地壁纸：${meta.name}`);
    } catch (err) {
      toast(err && err.message ? err.message : '本地图片上传失败', 'error', 3200);
    }
  };
  refs.wpImage = el('div', { class: 'wp-panel', dataset: { wp: 'image' } }, [
    el('label', { class: 'field-label', text: '图片地址（URL 不缓存；本地图片保存在本机）' }),
    imageInput,
    el('div', { class: 'btn-row' }, [
      btn('应用', applyImage, 'btn-primary'),
      btn('上传本地图片', uploadLocalImage, 'btn-primary'),
      btn('本地壁纸库', () => openWallpaperApp('local'))
    ]),
    el('p', { class: 'row-desc', text: '支持 JPG / PNG / WebP / GIF，超过 2560px 会自动压缩；本地图片不写入配置、不参与 WebDAV 同步。' })
  ]);

  // 动态壁纸视频：URL + 本地视频上传
  const videoInput = el('input', {
    class: 'field',
    type: 'text',
    spellcheck: 'false',
    placeholder: 'https://example.com/wallpaper.mp4（直链，.mp4 / .webm）',
    value: wp.type === 'video' && !String(wp.value || '').startsWith('local:') ? wp.value || wp.video || '' : '',
    'aria-label': '动态壁纸视频地址'
  });
  refs.videoInput = videoInput;
  const applyVideo = () => {
    const url = videoInput.value.trim();
    if (!url) {
      toast('请填写视频地址，或点击「上传本地视频」', 'error');
      return;
    }
    store.setWallpaper({ type: 'video', value: url, video: url, source: 'url', title: '' });
    toast('动态壁纸已更新');
  };
  videoInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      applyVideo();
    }
  });
  const uploadLocalVideo = async () => {
    const file = await pickFile(VIDEO_ACCEPT);
    if (!file) return;
    toast('正在处理本地视频…', 'info', 1800);
    try {
      const meta = await importLocalWallpaper(file);
      const ref = localRefOf(meta.id);
      const url = await resolveLocalUrl(ref);
      if (!url) throw new Error('本地视频保存后无法读取');
      store.setWallpaper({ type: 'video', value: ref, video: ref, source: 'local', title: meta.name });
      if (videoInput) videoInput.value = '';
      toast(`已设为本地动态壁纸：${meta.name}`);
    } catch (err) {
      toast(err && err.message ? err.message : '本地视频上传失败', 'error', 3200);
    }
  };
  refs.wpVideo = el('div', { class: 'wp-panel', dataset: { wp: 'video' } }, [
    el('label', { class: 'field-label', text: '视频地址（URL 直链或本地视频；静音自动循环播放）' }),
    videoInput,
    el('div', { class: 'btn-row' }, [
      btn('应用', applyVideo, 'btn-primary'),
      btn('上传本地视频', uploadLocalVideo, 'btn-primary'),
      btn('本地壁纸库', () => openWallpaperApp('local')),
      btn('改回纯色', () => store.setWallpaper({ type: 'color', value: '#0f172a', source: '', title: '', video: '' }))
    ]),
    el('p', { class: 'row-desc', text: '本地视频支持 MP4 / WebM / Ogg，上限 80MB；只保存在本机 IndexedDB，不同步到其他设备。' })
  ]);

  refs.dim = el('input', {
    class: 'field',
    type: 'range',
    min: '0',
    max: '80',
    step: '5',
    value: String(Math.round((Number(wp.dim) || 0) * 100)),
    'aria-label': '壁纸遮罩浓度'
  });
  refs.dim.addEventListener('input', () => store.setWallpaper({ dim: Number(refs.dim.value) / 100 }));

  refs.blur = toggle('blur', s.blur !== false, (v) => store.setSetting('blur', v), '毛玻璃');

  return section(
    '主题外观',
    row('主题', refs.themeSeg, '文字颜色会按壁纸明暗自动适配'),
    row('壁纸', refs.wpSeg),
    refs.wpColor,
    refs.wpGradient,
    refs.wpImage,
    refs.wpVideo,
    row(
      '壁纸库',
      el('div', { class: 'row-inline' }, [
        btn('打开壁纸库', () => openWallpaperApp(), 'btn-primary'),
        btn('本地壁纸', () => openWallpaperApp('local')),
        btn('随机换一张', async () => {
          toast('正在换壁纸…', 'info', 1200);
          const ok = await randomWallpaper();
          toast(ok ? '已更换壁纸' : '换壁纸失败：壁纸源暂不可用', ok ? 'info' : 'error', 2400);
        })
      ]),
      '必应 / Unsplash（Picsum）/ deepin 在线源，也可上传本地图片/视频（仅存本机）'
    ),
    row('遮罩', refs.dim, '图片壁纸太亮时加深遮罩，保证文字可读'),
    row('毛玻璃', refs.blur, '搜索框、分组、设置抽屉的背景模糊')
  );
}

/* ---------- 时间日期（I7） ---------- */

function buildClock(cfg) {
  const s = cfg.settings;
  refs.clock = toggle('clock', s.clock !== false, (v) => store.setSetting('clock', v), '显示时钟');
  refs.showDate = toggle('showDate', s.showDate !== false, (v) => store.setSetting('showDate', v), '显示日期');
  refs.clock24 = segmented(
    'clock24',
    [
      { value: 'true', label: '24 小时' },
      { value: 'false', label: '12 小时' }
    ],
    String(s.clock24 !== false),
    (v) => {
      store.setSetting('clock24', v === 'true');
      refresh();
    }
  );
  refs.clockSeconds = toggle('clockSeconds', !!s.clockSeconds, (v) => store.setSetting('clockSeconds', v), '显示秒');
  refs.dateFormat = segmented(
    'dateFormat',
    [
      { value: 'cn', label: '12 月 18 日' },
      { value: 'iso', label: '2026-12-18' },
      { value: 'short', label: '12-18' },
      { value: 'full', label: '2026年12月18日' },
      { value: 'dot', label: '2026.12.18' }
    ],
    s.dateFormat || 'cn',
    (v) => {
      store.setSetting('dateFormat', v);
      refresh();
    }
  );

  // G18 时钟字体（11 种，全部本地系统字体栈，不加载第三方字体）
  refs.clockFont = el(
    'select',
    { class: 'field', 'aria-label': '时钟字体', dataset: { select: 'clockFont' } },
    CLOCK_FONTS.map(([v, label]) => el('option', { value: v, text: label }))
  );
  refs.clockFont.value = s.clockFont || 'sans';
  refs.clockFont.addEventListener('change', () => {
    store.setSetting('clockFont', refs.clockFont.value);
    toast('时钟字体已更新', 'info', 1200);
  });

  return section(
    '时间日期',
    row('时钟', refs.clock),
    row('日期', refs.showDate),
    row('时间制式', refs.clock24),
    row('秒', refs.clockSeconds, '开启后每秒刷新'),
    row('日期格式', refs.dateFormat, '均附带星期'),
    row('时间字体', refs.clockFont, '11 种本地系统字体，不请求网络字体')
  );
}

/* ---------- 搜索（I2） ---------- */

function buildSearch(cfg) {
  const s = cfg.settings;

  const select = el(
    'select',
    { class: 'field', 'aria-label': '默认搜索引擎', id: 'set-engine' },
    allEngines(s.customEngines || []).map((e) =>
      el('option', { value: e.id, text: e.custom ? `${e.name}（自定义）` : e.name, selected: e.id === s.searchEngine ? true : undefined })
    )
  );
  select.addEventListener('change', () => store.setSetting('searchEngine', select.value));
  refs.engine = select;

  refs.showSuggest = toggle('showSuggest', !!s.showSuggest, (v) => store.setSetting('showSuggest', v), '搜索联想');

  // D6 / D7 快捷翻译
  refs.quickTranslate = toggle('quickTranslate', s.quickTranslate !== false, (v) => store.setSetting('quickTranslate', v), '搜索框快捷翻译');
  refs.translateSource = el(
    'select',
    { class: 'field', 'aria-label': '翻译源', dataset: { select: 'translateSource' } },
    TRANSLATE_SOURCES.map((t) => el('option', { value: t.value, text: t.label }))
  );
  refs.translateSource.value = s.translateSource || 'mymemory';
  refs.translateSource.addEventListener('change', () => {
    store.setSetting('translateSource', refs.translateSource.value);
    toast(refs.translateSource.value === 'mymemory' ? '翻译源：MyMemory（直接给出译文）' : `翻译源：${refs.translateSource.options[refs.translateSource.selectedIndex].text}（回车打开翻译页）`, 'info', 2200);
  });

  refs.historyCount = el('span', { class: 'mono', text: '0 条' });
  const historyRow = el('div', { class: 'row' }, [
    el('div', {}, [
      el('div', { class: 'row-label', text: '搜索历史' }),
      el('p', { class: 'row-desc', text: '只保存在本机，不同步 WebDAV；最多保留 20 条' })
    ]),
    el('div', { class: 'row-inline' }, [
      refs.historyCount,
      btn('清空历史', async () => {
        await clearHistory();
        refresh();
        toast('搜索历史已清空');
      })
    ])
  ]);

  // 自定义引擎
  const engineList = el('div', { class: 'engine-list' });
  refs.engineList = engineList;

  const nameInput = el('input', { class: 'field', type: 'text', maxlength: '16', placeholder: '名称，如 语雀', 'aria-label': '自定义引擎名称' });
  const urlInput = el('input', { class: 'field', type: 'text', spellcheck: 'false', placeholder: 'https://www.yuque.com/search?q=%s', 'aria-label': '自定义引擎搜索地址' });
  refs.customName = nameInput;
  refs.customUrl = urlInput;

  const addEngine = () => {
    const name = nameInput.value.trim();
    let url = urlInput.value.trim();
    if (!name) {
      toast('请填写引擎名称', 'error');
      return;
    }
    if (!url) {
      toast('请填写搜索地址', 'error');
      return;
    }
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    if (!url.includes('%s')) {
      toast('搜索地址里没有 %s，已自动在末尾追加 q=%s', 'info', 3200);
    }
    const count = store.get().settings.customEngines.length;
    const engine = makeCustomEngine({ name, url });
    engine.color = customColor(count);
    store.addCustomEngine(engine);
    nameInput.value = '';
    urlInput.value = '';
    toast(`已添加引擎「${engine.name}」`);
  };

  const customRow = el('div', { class: 'row-inline custom-engine-form' }, [nameInput, urlInput, btn('添加', addEngine, 'btn-primary')]);

  refs.openSeg = segmented(
    'searchOpen',
    [
      { value: 'self', label: '当前标签页' },
      { value: 'new', label: '新标签页' }
    ],
    s.searchOpenInNewTab ? 'new' : 'self',
    (value) => {
      store.setSetting('searchOpenInNewTab', value === 'new');
      refresh();
    }
  );

  return section(
    '搜索',
    row('默认引擎', el('span', { class: 'mono', text: `${allEngines([]).length} 个内置引擎` }), '在搜索框里按 Tab 可快速轮换引擎'),
    el('div', { class: 'row-block' }, [select]),
    row('搜索联想', refs.showSuggest, '输入时向下拉出候选项；目前仅 必应 / 百度 接口可用，需联网'),
    row('快捷翻译', refs.quickTranslate, '搜索框输入中/英文时，下拉第一条直接给出译文（回车复制译文）；纯数字或算式不翻译'),
    row('翻译源', refs.translateSource, 'MyMemory 免费接口直接出译文；Google / 必应 为跳转翻译页的降级方案（真实网络环境可切换）'),
    row('结果打开方式', refs.openSeg, '只影响搜索框提交的结果，与下方「打开方式」互不影响'),
    historyRow,
    el('div', { class: 'row-block' }, [
      el('div', { class: 'row-label', text: '自定义搜索引擎' }),
      el('p', { class: 'row-desc', text: '地址里用 %s 代表关键词，例如 https://www.yuque.com/search?q=%s' }),
      engineList,
      customRow
    ])
  );
}

function renderEngineList() {
  const list = refs.engineList;
  if (!list) return;
  list.textContent = '';
  const customs = store.get().settings.customEngines || [];
  if (!customs.length) {
    list.append(el('p', { class: 'row-desc', text: '还没有自定义引擎' }));
    return;
  }
  customs.forEach((e) => {
    list.append(
      el('div', { class: 'engine-item' }, [
        el('span', { class: 'engine-badge', text: e.short || Array.from(e.name)[0], style: `background:${e.color || 'var(--accent)'}` }),
        el('span', { class: 'engine-name', text: e.name }),
        el('span', { class: 'engine-url mono', text: e.url, title: e.url }),
        el('button', {
          class: 'icon-btn',
          type: 'button',
          'aria-label': `删除 ${e.name}`,
          html: svgIcon('trash', 14),
          onclick: () => {
            store.removeCustomEngine(e.id);
            toast('已删除自定义引擎');
          }
        })
      ])
    );
  });
}

/* ---------- 布局与图标（I6） ---------- */

function buildLayout(cfg) {
  const s = cfg.settings;

  refs.layoutSeg = segmented(
    'layout',
    [
      { value: 'flow', label: '流式' },
      { value: 'free', label: '自由' }
    ],
    s.layout === 'free' ? 'free' : 'flow',
    (value) => {
      store.setLayout(value);
      refresh();
      toast(value === 'free' ? '自由布局：拖动图标可放到任意空位' : '流式布局：拖动图标自动挤位');
    }
  );

  refs.columns = el('input', {
    class: 'field',
    type: 'range',
    min: String(store.MIN_COLUMNS),
    max: String(store.MAX_COLUMNS),
    step: '1',
    value: String(s.columns || 8),
    'aria-label': '网格列数'
  });
  refs.columnsVal = el('span', { class: 'mono', text: `${s.columns || 8} 列` });
  refs.columns.addEventListener('input', () => {
    refs.columnsVal.textContent = `${refs.columns.value} 列`;
  });
  refs.columns.addEventListener('change', () => store.setSetting('columns', Number(refs.columns.value)));

  refs.showLabels = segmented(
    'showLabels',
    [
      { value: 'always', label: '始终' },
      { value: 'hover', label: '悬停' },
      { value: 'never', label: '从不' }
    ],
    s.showLabels || 'always',
    (v) => {
      store.setSetting('showLabels', v);
      refresh();
    }
  );

  refs.labelLines = segmented(
    'labelLines',
    [
      { value: '1', label: '单行' },
      { value: '2', label: '两行' }
    ],
    String(Number(s.labelLines) === 2 ? 2 : 1),
    (v) => {
      store.setSetting('labelLines', Number(v));
      refresh();
    }
  );

  refs.labelSize = segmented(
    'labelSize',
    [
      { value: 'sm', label: '小' },
      { value: 'md', label: '中' },
      { value: 'lg', label: '大' }
    ],
    s.labelSize || 'md',
    (v) => {
      store.setSetting('labelSize', v);
      refresh();
    }
  );

  refs.iconScale = segmented(
    'iconScale',
    [
      { value: 'sm', label: '小' },
      { value: 'md', label: '中' },
      { value: 'lg', label: '大' }
    ],
    s.iconScale || 'md',
    (v) => {
      store.setSetting('iconScale', v);
      refresh();
    }
  );

  refs.groupLoop = toggle('groupLoop', s.groupLoop !== false, (v) => store.setSetting('groupLoop', v), '分组循环切换');

  return section(
    '布局与图标',
    row('布局模式', refs.layoutSeg, '流式：图标自动挤位排序 · 自由：拖动放到任意空位，可留空'),
    row('网格列数', el('div', { class: 'range-wrap' }, [refs.columns, refs.columnsVal]), '4–12 列，自由布局下图标按列对齐'),
    row('一键整理', btn('整理当前分组', () => { store.tidyActiveGroup(); toast('已整理当前分组'); }), '按阅读顺序紧凑重排当前分组的图标与组件'),
    row('分组切换', refs.groupLoop, '在页面空白处滚动滚轮 / 触控板上下滑切换分组；关闭后到首尾不循环'),
    row('图标文字', refs.showLabels, '始终显示 / 仅悬停时显示 / 不显示'),
    row('文字行数', refs.labelLines, '两行时超出用省略号截断'),
    row('文字字号', refs.labelSize),
    row('默认图标尺寸', refs.iconScale, '单个图标可在编辑弹窗里单独覆盖')
  );
}

/* ---------- 行为 ---------- */

function buildBehavior(cfg) {
  refs.openSeg = segmented(
    'open',
    [
      { value: 'self', label: '当前标签页' },
      { value: 'new', label: '新标签页' }
    ],
    cfg.settings.openInNewTab ? 'new' : 'self',
    (value) => {
      store.setSetting('openInNewTab', value === 'new');
      toast(value === 'new' ? '链接将在新标签页打开' : '链接将在当前标签页打开');
    }
  );

  refs.minimal = toggle('minimal', !!cfg.settings.minimal, (v) => store.toggleMinimal(v), '极简模式');
  refs.footerQuote = toggle('footerQuote', !!cfg.settings.footerQuote, (v) => store.setSetting('footerQuote', v), '底部一言');

  return section(
    '行为',
    row('链接打开方式', refs.openSeg, '适用于桌面图标、文件夹内链接、快速查找、热搜与翻译网页链接；Ctrl / ⌘ + 单击或中键始终在新标签页打开'),
    row('极简模式', refs.minimal, '只留时钟与搜索框，按 Esc 退出'),
    row('底部一言', refs.footerQuote, '在页面底部显示一句按日期轮换的短句；不联网')
  );
}

/* ---------- 同步 ---------- */

function buildSync() {
  const st = sync.status();

  refs.syncLine = el('div', { class: 'sync-line', dataset: { state: st.state } }, [
    el('span', { class: 'dot' }),
    el('span', { text: st.message })
  ]);

  refs.syncMode = segmented(
    'syncMode',
    [
      { value: 'off', label: '关闭' },
      { value: 'webdav', label: 'WebDAV' },
      { value: 'backend', label: '自建服务' }
    ],
    sync.getMode(),
    async (value) => {
      if (value === sync.getMode()) return;
      await sync.setMode(value);
      refreshSync();
      if (value === 'off') toast('已关闭同步');
      else if (value === 'webdav') {
        toast(sync.webdav.getCreds().url ? '已切换到 WebDAV 同步' : '填写 WebDAV 目录地址后点「保存并连接」');
      } else {
        toast(sync.backend.isLoggedIn() ? '已切换到自建服务同步' : '填写服务地址、账号密码后点「登录」');
      }
    }
  );

  refs.syncHint = el('p', {
    class: 'row-desc sync-hint',
    text: '同步已关闭。选择 WebDAV 或自建服务后，点击对应面板里的「保存并连接」/「登录」即可开始跨设备同步；两种方式的配置互不影响，可随时切换。'
  });

  /* ----- WebDAV 面板 ----- */

  const creds = sync.webdav.getCreds();

  const urlInput = el('input', {
    class: 'field',
    type: 'text',
    spellcheck: 'false',
    autocomplete: 'off',
    placeholder: 'https://dav.example.com/dav/（WebDAV 目录地址，不是文件地址）',
    value: creds.url || '',
    dataset: { dav: 'url' },
    'aria-label': 'WebDAV 目录地址'
  });
  refs.davUrl = urlInput;

  const pathInput = el('input', {
    class: 'field',
    type: 'text',
    spellcheck: 'false',
    autocomplete: 'off',
    placeholder: 'tinytab/tinytab.json',
    value: creds.path || 'tinytab/tinytab.json',
    dataset: { dav: 'path' },
    'aria-label': '远程文件路径'
  });
  refs.davPath = pathInput;

  const userInput = el('input', {
    class: 'field',
    type: 'text',
    spellcheck: 'false',
    autocomplete: 'off',
    placeholder: 'WebDAV 用户名（可留空）',
    value: creds.username || '',
    dataset: { dav: 'username' },
    'aria-label': 'WebDAV 用户名'
  });
  refs.davUser = userInput;

  const passInput = el('input', {
    class: 'field',
    type: 'password',
    spellcheck: 'false',
    autocomplete: 'new-password',
    placeholder: '密码 / 应用专用密码（可留空）',
    value: creds.password || '',
    dataset: { dav: 'password' },
    'aria-label': 'WebDAV 密码'
  });
  refs.davPass = passInput;

  const cfgNow = store.get();
  const hourlyToggle = toggle(
    'syncHourly',
    !cfgNow || !cfgNow.settings || cfgNow.settings.syncHourly !== false,
    (v) => {
      store.setSetting('syncHourly', v);
      toast(v ? '已开启每小时定时同步' : '已关闭每小时定时同步');
      if (v && sync.getMode() === 'webdav' && sync.isConfigured()) sync.hourlyTick(true);
    },
    '每小时定时同步'
  );
  refs.davLast = el('p', { class: 'row-desc sync-last', text: '' });

  const collect = () => ({
    url: urlInput.value.trim(),
    path: pathInput.value.trim() || 'tinytab/tinytab.json',
    username: userInput.value.trim(),
    password: passInput.value
  });

  const validateAndAuthorize = async () => {
    const data = collect();
    if (!data.url) {
      toast('请填写 WebDAV 目录地址', 'error', 2600);
      return null;
    }
    const normalized = sync.webdav.normalizeDavBase(data.url);
    if (!normalized) {
      toast('WebDAV 地址无效，请填写 http(s) 开头的目录地址', 'error', 3200);
      return null;
    }
    const allowed = await sync.webdav.requestHostAccess(normalized);
    if (!allowed) {
      toast('需要允许访问该 WebDAV 域名才能同步（可重新点击并选择「允许」）', 'error', 3400);
      return null;
    }
    const normalizedPath = sync.webdav.normalizeRemotePath(data.path);
    return { ...data, url: normalized, path: normalizedPath };
  };

  const save = async () => {
    const data = await validateAndAuthorize();
    if (!data) return;
    await sync.webdav.saveCreds(data);
    await sync.setMode('webdav');
    urlInput.value = data.url;
    pathInput.value = data.path;
    toast('凭证已保存到本机，正在连接 WebDAV…');
    // 绑定/更换地址：先拉远端；远端为空则上传本地，避免空目录一直不同步
    const r = await sync.webdav.pull({ force: true });
    if (r === 'missing') {
      toast('远端暂无配置，正在上传本地配置…', 'info', 2000);
      await sync.webdav.push();
    }
    const cur = sync.webdav.status();
    if (cur.state === 'error') toast(cur.message, 'error', 3600);
    else toast(cur.message || 'WebDAV 已连接', 'info', 2200);
    refreshSync();
  };

  const prepareSilently = async () => {
    const data = await validateAndAuthorize();
    if (!data) return false;
    const cur = sync.webdav.getCreds();
    if (
      data.url !== cur.url ||
      data.path !== cur.path ||
      data.username !== cur.username ||
      data.password !== cur.password
    ) {
      await sync.webdav.saveCreds(data);
      urlInput.value = data.url;
      pathInput.value = data.path;
    }
    return true;
  };

  const pushNow = async () => {
    if (!(await prepareSilently())) return;
    toast('开始推送…');
    await sync.webdav.push();
    refreshSync();
  };
  const pullNow = async () => {
    if (!(await prepareSilently())) return;
    toast('开始拉取…');
    const r = await sync.webdav.pull();
    if (r === 'missing') toast('远端还没有配置文件，请点击「立即推送」上传本地配置', 'info', 3000);
    else if (r === false && sync.webdav.status().state === 'error') toast(sync.webdav.status().message, 'error', 3400);
    refreshSync();
  };

  const davPane = el('div', { class: 'sync-pane', dataset: { pane: 'webdav' } }, [
    el('div', { class: 'field-group' }, [
      el('label', { class: 'field-label', text: 'WebDAV 目录地址' }),
      urlInput
    ]),
    el('div', { class: 'field-group' }, [
      el('label', { class: 'field-label', text: '远程文件路径' }),
      pathInput
    ]),
    el('div', { class: 'field-group' }, [
      el('label', { class: 'field-label', text: '用户名' }),
      userInput
    ]),
    el('div', { class: 'field-group' }, [
      el('label', { class: 'field-label', text: '密码 / 应用专用密码' }),
      passInput
    ]),
    el('div', { class: 'btn-row' }, [
      btn('保存并连接', save, 'btn-primary'),
      btn('立即推送', pushNow),
      btn('立即拉取', pullNow),
      btn('断开', async () => {
        await sync.webdav.disconnect();
        urlInput.value = '';
        pathInput.value = 'tinytab/tinytab.json';
        userInput.value = '';
        passInput.value = '';
        refreshSync();
        toast('已断开 WebDAV');
      }, 'btn-ghost btn-danger')
    ]),
    el('div', { class: 'row' }, [
      el('div', {}, [
        el('div', { class: 'row-label', text: '每小时定时同步' }),
        el('p', { class: 'row-desc', text: '每小时先检查远端（远端更新才覆盖本机），再把本地较新的改动推上去；跨标签页共用上次同步时间' })
      ]),
      hourlyToggle
    ]),
    refs.davLast,
    el('p', {
      class: 'row-desc',
      text: '适用于坚果云、Nextcloud、群晖、Alist 等支持 WebDAV 的服务。首次「保存并连接」会申请访问该域名的权限；建议使用 HTTPS 与应用专用密码（凭证明文保存在本机 chrome.storage，不写入导出 JSON，也不会上传到远程文件）。添加、编辑、排序等本地变更会自动推送（防抖 1.5 秒，失败按 5/15/45 秒退避重试）；下拉/远端更新以 updatedAt 较新的一方为准。本地壁纸二进制不参与同步。'
    })
  ]);

  /* ----- 自建服务面板（Node + SQLite，账号密码登录） ----- */

  const be = sync.backend.getCreds();

  const beUrlInput = el('input', {
    class: 'field',
    type: 'text',
    spellcheck: 'false',
    autocomplete: 'off',
    placeholder: 'http://localhost:8787 或 https://sync.example.com',
    value: be.baseUrl || '',
    dataset: { backend: 'baseUrl' },
    'aria-label': '自建服务地址'
  });
  refs.beBase = beUrlInput;

  const beUserInput = el('input', {
    class: 'field',
    type: 'text',
    spellcheck: 'false',
    autocomplete: 'username',
    placeholder: '用户名（2–32 位字母、数字、中文或 _ . -）',
    value: (be.token && be.user && be.user.username) || '',
    dataset: { backend: 'username' },
    'aria-label': '自建服务用户名'
  });
  refs.beUser = beUserInput;

  const bePassInput = el('input', {
    class: 'field',
    type: 'password',
    spellcheck: 'false',
    autocomplete: 'current-password',
    placeholder: '密码（6–128 位，只在登录时使用，不会保存）',
    value: '',
    dataset: { backend: 'password' },
    'aria-label': '自建服务密码'
  });
  refs.bePass = bePassInput;

  refs.beLoginBtn = btn('登录', () => backendAuth(), 'btn-primary');
  refs.bePwdToggle = btn('修改密码', () => {
    refs.bePwdBox.hidden = !refs.bePwdBox.hidden;
    if (!refs.bePwdBox.hidden) refs.beOldPass.focus();
  }, 'btn-ghost');
  refs.beAccountText = el('span', { class: 'sync-account-text' });
  refs.beAccount = el('div', { class: 'sync-account', hidden: true }, [refs.beAccountText, refs.bePwdToggle]);

  // 修改密码（仅登录后显示）：原密码 + 新密码；成功后其它设备被强制下线，本机保持登录
  refs.beOldPass = el('input', {
    class: 'field',
    type: 'password',
    spellcheck: 'false',
    autocomplete: 'current-password',
    placeholder: '原密码',
    dataset: { backend: 'oldPassword' },
    'aria-label': '原密码'
  });
  refs.beNewPass = el('input', {
    class: 'field',
    type: 'password',
    spellcheck: 'false',
    autocomplete: 'new-password',
    placeholder: '新密码（6–128 位）',
    dataset: { backend: 'newPassword' },
    'aria-label': '新密码'
  });
  refs.bePwdSubmit = btn('确认修改', async () => {
    const c = sync.backend.getCreds();
    const oldP = refs.beOldPass.value;
    const newP = refs.beNewPass.value;
    if (!oldP) return toast('请填写原密码', 'error', 2400);
    if (newP.length < 6 || newP.length > 128) return toast('新密码长度需为 6–128 位', 'error', 2800);
    if (newP === oldP) return toast('新密码不能与原密码相同', 'error', 2800);
    refs.bePwdSubmit.disabled = true;
    try {
      await sync.backend.changePassword(c.baseUrl, c.token, oldP, newP);
      refs.beOldPass.value = '';
      refs.beNewPass.value = '';
      refs.bePwdBox.hidden = true;
      toast('密码已修改，其它设备需要用新密码重新登录', 'info', 3600);
    } catch (err) {
      toast((err && err.message) || '修改密码失败', 'error', 3600);
    } finally {
      refs.bePwdSubmit.disabled = false;
      refreshSync();
    }
  }, 'btn-primary');
  refs.bePwdBox = el('div', { class: 'sync-pwd', hidden: true }, [
    el('div', { class: 'field-group' }, [el('label', { class: 'field-label', text: '原密码' }), refs.beOldPass]),
    el('div', { class: 'field-group' }, [el('label', { class: 'field-label', text: '新密码' }), refs.beNewPass]),
    el('div', { class: 'btn-row' }, [
      refs.bePwdSubmit,
      btn('取消', () => {
        refs.beOldPass.value = '';
        refs.beNewPass.value = '';
        refs.bePwdBox.hidden = true;
      }, 'btn-ghost')
    ])
  ]);

  async function backendAuth() {
    const baseRaw = beUrlInput.value.trim();
    const username = beUserInput.value.trim();
    const password = bePassInput.value;
    if (!baseRaw) return toast('请填写自建服务地址', 'error', 2600);
    const base = sync.backend.normalizeBaseUrl(baseRaw);
    if (!base) return toast('服务地址无效，请填写 http(s) 开头的地址', 'error', 3200);
    if (!username) return toast('请填写用户名', 'error', 2400);
    if (!password) return toast('请填写密码', 'error', 2400);
    // 域名权限必须在用户点击事件里申请
    const allowed = await sync.backend.requestHostAccess(base);
    if (!allowed) return toast('需要允许访问该服务域名才能同步（可重新点击并选择「允许」）', 'error', 3400);

    refs.beLoginBtn.disabled = true;
    try {
      const auth = await sync.backend.login(base, username, password);
      await sync.backend.applyAuth(base, auth);
      await sync.setMode('backend');
      beUrlInput.value = base;
      bePassInput.value = '';
      refs.bePwdBox.hidden = true;
      toast('登录成功，正在同步…');
      // 绑定/重新登录：先拉远端并以远端为准；远端为空则把本地配置推上去
      const r = await sync.backend.pull({ force: true });
      if (r === 'missing') {
        toast('服务端暂无配置，正在上传本地配置…', 'info', 2000);
        await sync.backend.push();
      }
      const cur = sync.backend.status();
      if (cur.state === 'error') toast(cur.message, 'error', 3600);
      else toast(cur.message || '自建服务已连接', 'info', 2200);
    } catch (err) {
      toast((err && err.message) || '登录失败', 'error', 3600);
    } finally {
      refs.beLoginBtn.disabled = false;
      refreshSync();
    }
  }

  const bePushNow = async () => {
    if (!sync.backend.isLoggedIn()) return toast('请先登录自建服务', 'error', 2600);
    toast('开始推送…');
    await sync.backend.push();
    refreshSync();
  };
  const bePullNow = async () => {
    if (!sync.backend.isLoggedIn()) return toast('请先登录自建服务', 'error', 2600);
    toast('开始拉取…');
    const r = await sync.backend.pull();
    if (r === 'missing') toast('服务端还没有配置，请点击「立即推送」上传本地配置', 'info', 3000);
    else if (r === false && sync.backend.status().state === 'error') toast(sync.backend.status().message, 'error', 3400);
    refreshSync();
  };

  const bePane = el('div', { class: 'sync-pane', dataset: { pane: 'backend' } }, [
    el('div', { class: 'field-group' }, [
      el('label', { class: 'field-label', text: '服务地址' }),
      beUrlInput
    ]),
    el('div', { class: 'field-group' }, [
      el('label', { class: 'field-label', text: '用户名' }),
      beUserInput
    ]),
    el('div', { class: 'field-group' }, [
      el('label', { class: 'field-label', text: '密码' }),
      bePassInput
    ]),
    el('div', { class: 'btn-row' }, [
      refs.beLoginBtn,
      btn('立即推送', bePushNow),
      btn('立即拉取', bePullNow),
      btn('退出登录', async () => {
        await sync.backend.logout();
        bePassInput.value = '';
        beUserInput.value = '';
        refs.beOldPass.value = '';
        refs.beNewPass.value = '';
        refs.bePwdBox.hidden = true;
        refreshSync();
        toast('已退出自建服务登录');
      }, 'btn-ghost btn-danger')
    ]),
    refs.beAccount,
    refs.bePwdBox,
    el('p', {
      class: 'row-desc',
      text: '配合项目里的 sync-server/ 使用（Node + SQLite）：进入 sync-server 目录执行 npm start，默认监听 http://localhost:8787（可复制 .env.example 为 .env 改端口与数据库路径）。账号不开放注册，由你在服务端用 npm run user:add -- 用户名 密码 创建；之后在扩展里填服务地址和账号密码点「登录」即可同步，登录后可点「修改密码」更换自己的密码（其它设备需重新登录）。登录凭证（token）只保存在本机 chrome.storage，不保存密码、不写入导出 JSON。本地变更自动推送（防抖 1.5 秒，失败按 5/15/45 秒退避重试），冲突以 updatedAt 较新的一方为准。公网部署请放在 HTTPS 后面（Nginx / Caddy 反代）。'
    })
  ]);

  refs.syncPanes = { webdav: davPane, backend: bePane };

  return section('同步', refs.syncLine, el('div', { class: 'sync-mode-row' }, [refs.syncMode]), refs.syncHint, davPane, bePane);
}

/* ---------- 备份与恢复（I8） ---------- */

function buildData() {
  const exportJson = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    downloadText(`tinytab-${stamp}.json`, store.exportJSON());
    toast('已导出 JSON');
  };

  const importJson = async () => {
    const file = await pickFile();
    if (!file) return;
    const text = await file.text();
    await store.createBackup('导入前自动备份');
    const result = store.importJSON(text);
    if (!result.ok) {
      toast(result.error, 'error', 3000);
      return;
    }
    toast('已导入配置');
    refresh();
  };

  const listWrap = el('div', { class: 'backup-list' });

  const refreshBackups = async () => {
    const list = await store.listBackups();
    listWrap.textContent = '';
    if (!list.length) {
      listWrap.append(el('div', { class: 'backup-empty', text: '暂无历史备份；修改配置后会自动保存，也可以先手动备份一份。' }));
      return;
    }
    for (const b of list) {
      const when = new Date(b.at).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
      const item = el('div', { class: 'backup-item', dataset: { at: String(b.at) } }, [
        el('div', { class: 'backup-meta' }, [
          el('span', { class: 'backup-time', text: when }),
          el('span', { class: 'backup-tag', text: b.label || '备份' }),
          el('span', { class: 'backup-summary', text: b.summary || '' })
        ]),
        btn(
          '恢复',
          async () => {
            const result = await store.restoreBackup(b.at);
            if (!result.ok) {
              toast(result.error || '恢复失败', 'error', 2800);
              return;
            }
            toast('已恢复所选备份');
          },
          'btn-ghost'
        )
      ]);
      listWrap.append(item);
    }
  };

  const backupNow = async () => {
    const entry = await store.createBackup('手动备份');
    if (!entry) {
      toast('备份失败', 'error', 2400);
      return;
    }
    toast('已备份当前配置');
    refreshBackups();
  };

  const node = section(
    '备份与恢复',
    el('div', { class: 'btn-row', style: 'margin-top:0' }, [
      btn('导出 JSON', exportJson, 'btn-primary'),
      btn('导入 JSON', importJson),
      btn('立即备份', backupNow)
    ]),
    el('p', { class: 'row-desc', text: '导出内容包含全部分组、图标、组件与外观设置，不含任何凭证；导入前会自动保存一份历史备份，导入会整体替换当前配置。' }),
    el('div', { class: 'backup-head' }, [
      el('div', { class: 'row-label', text: '历史备份' }),
      el('span', { class: 'row-desc', text: '最多保留 5 份 · 仅保存在本机' })
    ]),
    listWrap
  );
  refreshBackups();
  return node;
}

/* ---------- 壁纸（I5 / F2 / G11–G16） ---------- */

function buildWallpaperSection(cfg) {
  const wp = cfg.settings.wallpaper || {};
  const auto = wp.auto || {};

  refs.wpSummary = el('p', { class: 'row-desc', text: '' });

  refs.wpAuto = toggle('wpAuto', !!auto.enabled, (v) => {
    store.setSetting('wallpaper.auto.enabled', v);
    toast(v ? `自动切换已开启：每 ${store.get().settings.wallpaper.auto.minutes} 分钟换一张` : '自动切换已关闭', 'info', 1800);
  }, '壁纸自动切换');

  refs.wpAutoMinutes = el('input', {
    class: 'field wp-min-input',
    type: 'number',
    min: '1',
    max: '1440',
    step: '1',
    value: String(auto.minutes || 30),
    'aria-label': '自动切换间隔（分钟）'
  });
  refs.wpAutoMinutes.addEventListener('change', () => {
    const v = Math.max(1, Math.min(1440, Math.round(Number(refs.wpAutoMinutes.value) || 30)));
    refs.wpAutoMinutes.value = String(v);
    store.setSetting('wallpaper.auto.minutes', v);
  });

  const srcWrap = el('div', { class: 'wp-src-list' });
  for (const src of WALLPAPER_SOURCES) {
    const on = (auto.sources || []).includes(src.id);
    const cb = el('input', { type: 'checkbox', checked: on || undefined, dataset: { wpsrc: src.id }, 'aria-label': `自动切换来源 ${src.name}` });
    cb.addEventListener('change', () => {
      const cur = store.get().settings.wallpaper.auto.sources || [];
      const next = cb.checked ? [...new Set([...cur, src.id])] : cur.filter((x) => x !== src.id);
      if (!next.length) {
        cb.checked = true;
        toast('至少保留一个壁纸源', 'error', 1600);
        return;
      }
      store.setSetting('wallpaper.auto.sources', next);
    });
    srcWrap.append(el('label', { class: `wp-src-item${src.available ? '' : ' is-off'}` }, [cb, el('span', { text: src.name }), el('span', { class: 'w-hint', text: src.desc })]));
  }

  refs.wpTransition = el(
    'select',
    { class: 'field', 'aria-label': '壁纸切换动效', dataset: { select: 'wpTransition' } },
    WP_TRANSITIONS.map(([v, label]) => el('option', { value: v, text: label }))
  );
  refs.wpTransition.value = wp.transition || 'fade';
  refs.wpTransition.addEventListener('change', () => {
    store.setSetting('wallpaper.transition', refs.wpTransition.value);
    toast('切换动效已保存（下一次换壁纸生效）', 'info', 1600);
  });

  refs.favCount = el('span', { class: 'mono', text: '0 张' });

  return section(
    '壁纸',
    refs.wpSummary,
    row('壁纸库', el('div', { class: 'row-inline' }, [
      btn('打开壁纸库', () => openWallpaperApp(), 'btn-primary'),
      btn('随机换一张', async () => {
        toast('正在换壁纸…', 'info', 1200);
        const ok = await randomWallpaper();
        toast(ok ? '已更换壁纸' : '换壁纸失败：壁纸源暂不可用', ok ? 'info' : 'error', 2400);
      })
    ]), '必应 / Unsplash（Picsum）/ deepin 为当前可用源；Wallhaven 受网络影响、360 壁纸无公开接口（可在壁纸库内看到提示）'),
    row('自动切换', refs.wpAuto, '开启后由后台定时器按间隔换一张（关闭标签页后仍会到点记录，下次打开即换）'),
    row('切换间隔', el('div', { class: 'row-inline' }, [refs.wpAutoMinutes, el('span', { class: 'row-desc', text: '分钟' })]), '范围 1–1440 分钟'),
    el('div', { class: 'row-block' }, [
      el('div', { class: 'row-label', text: '自动切换来源' }),
      el('p', { class: 'row-desc', text: '随机换壁纸时从勾选的源里抽取' }),
      srcWrap
    ]),
    row('切换动效', refs.wpTransition, '跟随壁纸变化播放（系统减少动态效果时自动关闭）'),
    row('我的收藏', el('div', { class: 'row-inline' }, [
      refs.favCount,
      btn('清空收藏', () => {
        store.setWallpaper({ favorites: [] });
        toast('已清空壁纸收藏');
      })
    ]), '收藏的壁纸在壁纸库「我的收藏」里，可在壁纸库卡片上 ☆ 收藏'),
    row('动态壁纸', el('span', { class: 'w-hint', text: '在「主题外观 → 壁纸 → 图片 / 视频」中填 URL 或上传本地文件' }), '支持 URL 直链与本地上传；静音循环播放，本地视频仅存本机')
  );
}

/* ---------- 侧边栏（I4 / B13 / B14 / B20） ---------- */

function buildSidebar(cfg) {
  const sb = cfg.settings.sidebar || {};
  refs.sbShow = toggle('sidebarShow', sb.show !== false, (v) => store.setSetting('sidebar.show', v), '显示侧边栏');
  refs.sbAutoHide = toggle('sidebarAutoHide', !!sb.autoHide, (v) => store.setSetting('sidebar.autoHide', v), '侧边栏自动隐藏');
  refs.sbTint = toggle('sidebarTint', sb.tint !== false, (v) => store.setSetting('sidebar.tint', v), '侧边栏随壁纸主色');

  return section(
    '侧边栏',
    row('显示侧边栏', refs.sbShow, '页面左侧纵向展示全部分组，点击即可切换分组（B13）'),
    row('自动隐藏', refs.sbAutoHide, '平时收起，鼠标移到屏幕左边缘或键盘聚焦时滑出（B14）'),
    row('随壁纸主色', refs.sbTint, '从当前纯色 / 渐变 / 图片壁纸取主色，作为侧边栏底色（B20；跨域图片取色失败时回退默认色）')
  );
}

/* ---------- 实验功能（I9） ---------- */

function buildExperimental(cfg) {
  const exp = cfg.settings.experimental || {};
  refs.folders = toggle('folders', exp.folders !== false, (v) => {
    store.setSetting('experimental.folders', v);
    toast(v ? '文件夹已开启' : '文件夹已关闭（桌面已有文件夹仍会显示，不再提供新建入口）', 'info', 2200);
  }, '文件夹（实验）');

  refs.permStatus = el('span', { class: 'mono', text: '检测中…' });
  const permBtn = btn('申请可选权限', () => {
    if (typeof chrome === 'undefined' || !chrome.permissions || typeof chrome.permissions.request !== 'function') {
      toast('当前为本地预览，无扩展权限 API', 'info', 2200);
      return;
    }
    chrome.permissions.request({ origins: ['<all_urls>'] }, (granted) => {
      const err = chrome.runtime && chrome.runtime.lastError;
      if (err) {
        toast(`申请失败：${err.message}`, 'error', 2600);
      } else {
        toast(granted ? '已授予「访问所有网站」可选权限' : '未授予（联网组件仍可使用已声明的固定接口域名）', 'info', 2400);
      }
      refreshPerm();
    });
  });
  refs.permBtn = permBtn;

  return section(
    '实验功能',
    row('文件夹', refs.folders, '把桌面图标拖进文件夹收纳，或右键图标「收进文件夹」；文件夹内可单独释放回桌面（B16 / B17）'),
    row('联网组件可选权限', el('div', { class: 'row-inline' }, [refs.permStatus, permBtn]), '扩展默认只声明了内置联网组件用到的 16 个固定接口域名；授予「访问所有网站」后，自定义壁纸 / 股市 / 视频等任意 URL 不再受跨域限制（按需申请，可随时在 Chrome 扩展管理里撤销）'),
    row('本地 HTML 网页版', btn('打开网页版', () => {
      const url = typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getURL ? chrome.runtime.getURL('web/index.html') : '../web/index.html';
      window.open(url, '_blank', 'noopener');
    }), '单文件离线网页：手动导入导出的 TinyTab JSON 后只读浏览分组与图标（A6）')
  );
}

function refreshPerm() {
  const status = refs.permStatus;
  const btnEl = refs.permBtn;
  if (!status || !btnEl) return;
  if (typeof chrome === 'undefined' || !chrome.permissions || typeof chrome.permissions.contains !== 'function') {
    status.textContent = '本地预览不可用';
    btnEl.disabled = true;
    return;
  }
  chrome.permissions.contains({ origins: ['<all_urls>'] }, (granted) => {
    status.textContent = granted ? '已授权' : '未授权';
    btnEl.textContent = granted ? '已授权' : '申请可选权限';
    btnEl.disabled = !!granted;
  });
}

/* ---------- 关于 ---------- */

function buildAbout() {
  let version = '0.4.6';
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest) {
      version = chrome.runtime.getManifest().version;
    }
  } catch {
    /* 本地预览无 manifest */
  }

  return section(
    '关于',
    row('版本', el('span', { class: 'mono', text: `v${version}` })),
    el('p', {
      class: 'row-desc',
      text: '权限说明：storage（本地保存配置与 WebDAV 凭证）、favicon（读取浏览器本地图标缓存）、bookmarks（读取/删除 Chrome 书签用于导入与全局查找）、contextMenus（页面右键「添加到 TinyTab」）、activeTab + scripting（点击扩展图标一键收录当前页，仅在点击时读取当前标签页标题与网址）、alarms（壁纸自动切换定时）、unlimitedStorage（本地壁纸 IndexedDB 与组件缓存）、omnibox（地址栏关键字 tt）、host_permissions 仅 16 个内置联网接口域名（deepin 壁纸仓库 GitHub API / 搜索联想 / 天气 / 热搜 / 汇率 / 翻译 / 每日一句 / 英语 / 股市 / 测速 / 壁纸源）、optional_host_permissions <all_urls> 默认不授予，在「同步（WebDAV）」保存连接时按你的服务器域名单独申请授权，也可在「实验功能」按需申请全站权限。无埋点、无第三方 SDK、无后端。'
    }),
    el('p', { class: 'row-desc' }, [
      el('span', { text: '快捷键：' }),
      el('kbd', { text: '/' }),
      el('span', { text: ' 聚焦搜索 · ' }),
      el('kbd', { text: 'Tab' }),
      el('span', { text: ' 搜索框内切引擎 · ' }),
      el('kbd', { text: 'Ctrl/⌘+F' }),
      el('span', { text: ' 或 ' }),
      el('kbd', { text: 'Alt+C' }),
      el('span', { text: ' 全局查找（含 Chrome 书签）· ' }),
      el('kbd', { text: ',' }),
      el('span', { text: ' 设置 · ' }),
      el('kbd', { text: 'N' }),
      el('span', { text: ' 添加链接 · ' }),
      el('kbd', { text: '[' }),
      el('span', { text: ' / ' }),
      el('kbd', { text: ']' }),
      el('span', { text: ' 切换分组 · 地址栏输入 ' }),
      el('kbd', { text: 'tt' }),
      el('span', { text: ' + 空格 搜索图标 · ' }),
      el('kbd', { text: 'Esc' }),
      el('span', { text: ' 关闭/退出极简' })
    ]),
    el('p', {
      class: 'row-desc',
      text: 'M3 已知限制：微博/知乎/B站/抖音热搜、Wallhaven、360 壁纸、Unsplash 官方 API 当前网络不可用（热搜保留百度/头条，壁纸用 Picsum 的 Unsplash 图库与 deepin GitHub 仓库，今日诗词/播客榜用本地内容包）；股市截图导入为辅助录入、不做 OCR；全局查找为页内查找而非系统级搜索。'
    })
  );
}

function render() {
  const root = document.getElementById('drawer-body');
  if (!root) return;
  const cfg = store.get();

  root.textContent = '';

  const sections = [
    { title: '主题外观', icon: 'appearance', node: buildAppearance(cfg) },
    { title: '时间日期', icon: 'clock', node: buildClock(cfg) },
    { title: '搜索', icon: 'search', node: buildSearch(cfg) },
    { title: '布局与图标', icon: 'layout', node: buildLayout(cfg) },
    { title: '行为', icon: 'behavior', node: buildBehavior(cfg) },
    { title: '壁纸', icon: 'wallpaper', node: buildWallpaperSection(cfg) },
    { title: '同步', icon: 'sync', node: buildSync() },
    { title: '备份与恢复', icon: 'data', node: buildData() },
    { title: '侧边栏', icon: 'sidebar', node: buildSidebar(cfg) },
    { title: '实验功能', icon: 'experimental', node: buildExperimental(cfg) },
    { title: '关于', icon: 'about', node: buildAbout() }
  ];

  const nav = el('nav', { class: 'settings-nav', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': '设置分区' });
  const body = el('div', { class: 'drawer-body' });
  const layout = el('div', { class: 'settings-layout' }, [nav, body]);
  const navItems = [];

  // iTab 式单分区切换：左侧导航选中哪个分区，右侧只呈现该分区卡片
  const setActive = (btn) => {
    for (const b of navItems) {
      const on = b === btn;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', String(on));
      if (on) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    }
    sections.forEach((item, idx) => {
      const on = navItems[idx] === btn;
      item.node.hidden = !on;
    });
    body.scrollTop = 0;
  };

  sections.forEach((item, i) => {
    const id = `settings-sec-${i}`;
    item.node.id = id;
    item.node.dataset.sectionTitle = item.title;
    item.node.setAttribute('role', 'tabpanel');
    const navBtn = el('button', {
      class: 'settings-nav-item',
      type: 'button',
      role: 'tab',
      'aria-controls': id,
      dataset: { target: id }
    }, [
      el('span', { class: 'settings-nav-ico', html: navIconSvg(item.icon) }),
      el('span', { class: 'settings-nav-text', text: item.title })
    ]);
    navBtn.id = `settings-tab-${i}`;
    item.node.setAttribute('aria-labelledby', navBtn.id);
    navBtn.addEventListener('click', () => setActive(navBtn));
    navItems.push(navBtn);
    nav.append(navBtn);
    body.append(item.node);
  });

  if (navItems[0]) setActive(navItems[0]);

  root.append(
    el('div', { class: 'drawer-head' }, [
      el('div', { class: 'drawer-title-wrap' }, [
        el('span', { class: 'drawer-title', text: '设置' }),
        el('span', { class: 'drawer-sub', text: '外观 · 搜索 · 组件 · 数据' })
      ]),
      el('button', {
        class: 'icon-btn',
        type: 'button',
        'aria-label': '关闭设置',
        html: svgIcon('close', 16),
        onclick: closeDrawer
      })
    ]),
    layout
  );
  built = true;
  renderEngineList();
  refresh();
}

/* ---------- 状态刷新（不重建 DOM，避免输入框失焦） ---------- */

export function refresh() {
  if (!built) return;
  const cfg = store.get();
  const s = cfg.settings;
  const wp = s.wallpaper || {};

  const setSeg = (wrap, value) => {
    if (!wrap) return;
    for (const b of wrap.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(b.dataset.value === String(value)));
    }
  };

  setSeg(refs.themeSeg, s.theme);
  setSeg(refs.wpSeg, wp.type);
  setSeg(refs.openSeg, s.openInNewTab ? 'new' : 'self');
  setSeg(refs.clock24, String(s.clock24 !== false));
  setSeg(refs.dateFormat, s.dateFormat || 'cn');
  const searchOpenSeg = document.querySelector('[data-seg="searchOpen"]');
  if (searchOpenSeg) {
    for (const b of searchOpenSeg.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(b.dataset.value === (s.searchOpenInNewTab ? 'new' : 'self')));
    }
  }
  setSeg(refs.layoutSeg, s.layout === 'free' ? 'free' : 'flow');
  setSeg(refs.showLabels, s.showLabels || 'always');
  setSeg(refs.labelLines, String(Number(s.labelLines) === 2 ? 2 : 1));
  setSeg(refs.labelSize, s.labelSize || 'md');
  setSeg(refs.iconScale, s.iconScale || 'md');

  if (refs.wpColor) refs.wpColor.hidden = wp.type !== 'color';
  if (refs.wpGradient) refs.wpGradient.hidden = wp.type !== 'gradient';
  if (refs.wpImage) refs.wpImage.hidden = wp.type !== 'image';
  if (refs.wpVideo) refs.wpVideo.hidden = wp.type !== 'video';

  // M3 新增控件状态
  if (refs.clockFont && document.activeElement !== refs.clockFont) refs.clockFont.value = s.clockFont || 'sans';
  if (refs.quickTranslate) refs.quickTranslate.setAttribute('aria-checked', String(s.quickTranslate !== false));
  if (refs.translateSource && document.activeElement !== refs.translateSource) refs.translateSource.value = s.translateSource || 'mymemory';
  if (refs.wpSummary) {
    const label = sourceLabel(wp.source || wp.type);
    const title = wp.type === 'image' && wp.title ? ` · ${wp.title}` : '';
    refs.wpSummary.textContent = `当前壁纸：${label}${title}${wp.type === 'video' ? ' · 动态视频' : ''} · 遮罩 ${Math.round((Number(wp.dim) || 0) * 100)}% · 切换动效：${(WP_TRANSITIONS.find((x) => x[0] === (wp.transition || 'fade')) || ['', '淡入淡出'])[1]}`;
  }
  const auto = wp.auto || {};
  if (refs.wpAuto) refs.wpAuto.setAttribute('aria-checked', String(!!auto.enabled));
  if (refs.wpAutoMinutes && document.activeElement !== refs.wpAutoMinutes) refs.wpAutoMinutes.value = String(auto.minutes || 30);
  if (refs.wpTransition && document.activeElement !== refs.wpTransition) refs.wpTransition.value = wp.transition || 'fade';
  for (const cb of document.querySelectorAll('[data-wpsrc]')) {
    cb.checked = (auto.sources || []).includes(cb.dataset.wpsrc);
  }
  if (refs.favCount) refs.favCount.textContent = `${(wp.favorites || []).length} 张`;
  const sb = s.sidebar || {};
  if (refs.sbShow) refs.sbShow.setAttribute('aria-checked', String(sb.show !== false));
  if (refs.sbAutoHide) refs.sbAutoHide.setAttribute('aria-checked', String(!!sb.autoHide));
  if (refs.sbTint) refs.sbTint.setAttribute('aria-checked', String(sb.tint !== false));
  const exp = s.experimental || {};
  if (refs.folders) refs.folders.setAttribute('aria-checked', String(exp.folders !== false));
  if (refs.permStatus && !refs.permChecked) {
    refs.permChecked = true;
    refreshPerm();
  }

  if (refs.colorInput && /^#[0-9a-f]{6}$/i.test(wp.value || '')) refs.colorInput.value = wp.value;

  for (const sw of document.querySelectorAll('.swatch[data-color]')) {
    sw.setAttribute('aria-pressed', String(wp.type === 'color' && sw.dataset.color === wp.value));
  }
  for (const sw of document.querySelectorAll('.swatch[data-gradient]')) {
    sw.setAttribute('aria-pressed', String(wp.type === 'gradient' && sw.dataset.gradient === wp.value));
  }

  if (refs.dim) refs.dim.value = String(Math.round((Number(wp.dim) || 0) * 100));
  if (refs.columns && document.activeElement !== refs.columns) {
    refs.columns.value = String(s.columns || 8);
    if (refs.columnsVal) refs.columnsVal.textContent = `${s.columns || 8} 列`;
  }
  if (refs.blur) refs.blur.setAttribute('aria-checked', String(s.blur !== false));
  if (refs.clock) refs.clock.setAttribute('aria-checked', String(s.clock !== false));
  if (refs.showDate) refs.showDate.setAttribute('aria-checked', String(s.showDate !== false));
  if (refs.clockSeconds) refs.clockSeconds.setAttribute('aria-checked', String(!!s.clockSeconds));
  if (refs.showSuggest) refs.showSuggest.setAttribute('aria-checked', String(!!s.showSuggest));
  if (refs.groupLoop) refs.groupLoop.setAttribute('aria-checked', String(s.groupLoop !== false));
  if (refs.minimal) refs.minimal.setAttribute('aria-checked', String(!!s.minimal));
  if (refs.footerQuote) refs.footerQuote.setAttribute('aria-checked', String(!!s.footerQuote));
  if (refs.engine) {
    // 选项可能因自定义引擎增删变化，按需重建
    const list = allEngines(s.customEngines || []);
    const cur = Array.from(refs.engine.options).map((o) => o.value).join(',');
    const want = list.map((e) => e.id).join(',');
    if (cur !== want) {
      refs.engine.textContent = '';
      for (const e of list) {
        refs.engine.append(el('option', { value: e.id, text: e.custom ? `${e.name}（自定义）` : e.name }));
      }
    }
    refs.engine.value = s.searchEngine;
  }
  if (refs.historyCount) refs.historyCount.textContent = `${getHistory().length} 条`;
  renderEngineList();

  refreshSync();
}

function refreshSync() {
  if (!refs.syncLine) return;
  const mode = sync.getMode();
  const st = sync.status();
  refs.syncLine.dataset.state = st.state;
  refs.syncLine.lastChild.textContent = st.message;

  if (refs.syncMode) {
    for (const b of refs.syncMode.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(b.dataset.value === mode));
    }
  }
  if (refs.syncPanes) {
    refs.syncPanes.webdav.hidden = mode !== 'webdav';
    refs.syncPanes.backend.hidden = mode !== 'backend';
  }
  if (refs.syncHint) refs.syncHint.hidden = mode !== 'off';

  const hourlyBtn = refs.syncPanes && refs.syncPanes.webdav
    ? refs.syncPanes.webdav.querySelector('[data-toggle="syncHourly"]')
    : null;
  if (hourlyBtn) hourlyBtn.setAttribute('aria-checked', String(sync.hourlyEnabled()));

  const creds = sync.webdav.getCreds();
  if (refs.davUrl && document.activeElement !== refs.davUrl) refs.davUrl.value = creds.url || '';
  if (refs.davPath && document.activeElement !== refs.davPath) refs.davPath.value = creds.path || 'tinytab/tinytab.json';
  if (refs.davUser && document.activeElement !== refs.davUser) refs.davUser.value = creds.username || '';
  if (refs.davPass && document.activeElement !== refs.davPass) refs.davPass.value = creds.password || '';
  if (refs.davLast) {
    const lastAt = Number(creds.lastSyncAt) || 0;
    const lastText = lastAt
      ? new Date(lastAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
      : '尚未同步';
    refs.davLast.textContent = `上次同步：${lastText} · 每小时定时同步${sync.hourlyEnabled() ? '已开启' : '已关闭'}`;
  }

  const be = sync.backend.getCreds();
  if (refs.beBase && document.activeElement !== refs.beBase) refs.beBase.value = be.baseUrl || '';
  if (refs.beUser && document.activeElement !== refs.beUser) {
    refs.beUser.value = (be.token && be.user && be.user.username) || '';
  }
  if (refs.beAccount) {
    if (be.token && be.user) {
      const when = be.lastSyncAt
        ? `上次同步 ${new Date(be.lastSyncAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
        : '尚未同步';
      refs.beAccountText.textContent = `当前账号：${be.user.username || '已登录'} · ${when}`;
      refs.beAccount.hidden = false;
    } else {
      refs.beAccount.hidden = true;
      if (refs.bePwdBox) refs.bePwdBox.hidden = true;
    }
  }
}

/* ---------- 开关 ---------- */

export function isOpen() {
  const d = drawerEl();
  return !!d && d.classList.contains('is-open');
}

export function openDrawer() {
  const d = drawerEl();
  const b = backdropEl();
  if (!d) return;
  if (!built) render();
  loadHistory().then(() => refresh());
  d.classList.add('is-open');
  d.setAttribute('aria-hidden', 'false');
  if (b) b.classList.add('is-open');
  refresh();
  setTimeout(() => {
    const first = d.querySelector('.drawer-body button, .drawer-body input, .drawer-body select');
    if (first) first.focus({ preventScroll: true });
  }, 120);
}

export function closeDrawer() {
  const d = drawerEl();
  const b = backdropEl();
  if (!d || !d.classList.contains('is-open')) return;
  d.classList.remove('is-open');
  d.setAttribute('aria-hidden', 'true');
  if (b) b.classList.remove('is-open');
  const trigger = document.getElementById('btn-settings');
  if (trigger) trigger.focus({ preventScroll: true });
}

export function toggleDrawer() {
  if (isOpen()) closeDrawer();
  else openDrawer();
}

export function initSettings() {
  const b = backdropEl();
  if (b) b.addEventListener('click', closeDrawer);
  const trigger = document.getElementById('btn-settings');
  if (trigger) trigger.addEventListener('click', toggleDrawer);
  window.addEventListener('tinytab:sync', refreshSync);
}