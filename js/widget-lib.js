/**
 * widget-lib.js —— 小组件纯函数与本地内容包（无 DOM、无网络，可在 Node 中测试）
 */

import { solarToLunar, lunarFestival } from './lunar.js';

/* ---------- 日期 ---------- */

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function dateKey(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function daysBetween(a, b) {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / 86400000);
}

/** ISO 周数 */
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

/** 某天的农历信息 + 节日（公历固定 + 农历） */
const SOLAR_FESTIVALS = {
  '1-1': '元旦',
  '3-8': '妇女节',
  '3-12': '植树节',
  '5-1': '劳动节',
  '5-4': '青年节',
  '6-1': '儿童节',
  '7-1': '建党节',
  '8-1': '建军节',
  '9-10': '教师节',
  '10-1': '国庆节',
  '12-25': '圣诞节'
};

export function dayInfo(date) {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const lunar = solarToLunar(y, m, d);
  const f = SOLAR_FESTIVALS[`${m}-${d}`] || lunarFestival(lunar);
  const h = holidayOn(date);
  return {
    lunar,
    festival: f || '',
    holiday: h && h.type === 'rest' ? h.name : '',
    workday: !!(h && h.type === 'work')
  };
}

/* ---------- 法定节假日 ----------
 * 2026：国办发明电〔2025〕7 号
 * 2027：国办发明电〔2026〕? 号（2026-11-05 发布）
 * 2028：国务院尚未公布，按法定日期 + 近年连休惯例估算（est: true，界面会标注「估算」）
 * work 为该假期前后的调休上班日
 */

export const HOLIDAYS = [
  { name: '元旦', start: '2026-01-01', end: '2026-01-03', days: 3, work: ['2026-01-04'] },
  { name: '春节', start: '2026-02-15', end: '2026-02-23', days: 9, work: ['2026-02-14', '2026-02-28'] },
  { name: '清明节', start: '2026-04-04', end: '2026-04-06', days: 3, work: [] },
  { name: '劳动节', start: '2026-05-01', end: '2026-05-05', days: 5, work: ['2026-05-09'] },
  { name: '端午节', start: '2026-06-19', end: '2026-06-21', days: 3, work: [] },
  { name: '中秋节', start: '2026-09-25', end: '2026-09-27', days: 3, work: [] },
  { name: '国庆节', start: '2026-10-01', end: '2026-10-07', days: 7, work: ['2026-09-20', '2026-10-10'] },
  { name: '元旦', start: '2027-01-01', end: '2027-01-03', days: 3, work: [] },
  { name: '春节', start: '2027-02-05', end: '2027-02-13', days: 9, work: ['2027-01-31', '2027-02-14'] },
  { name: '清明节', start: '2027-04-03', end: '2027-04-05', days: 3, work: [] },
  { name: '劳动节', start: '2027-05-01', end: '2027-05-05', days: 5, work: ['2027-05-08'] },
  { name: '端午节', start: '2027-06-09', end: '2027-06-09', days: 1, work: [] },
  { name: '中秋节', start: '2027-09-15', end: '2027-09-15', days: 1, work: [] },
  { name: '国庆节', start: '2027-10-01', end: '2027-10-07', days: 7, work: ['2027-09-26', '2027-10-09'] },
  { name: '元旦', start: '2028-01-01', end: '2028-01-03', days: 3, est: true, work: [] },
  { name: '春节', start: '2028-01-25', end: '2028-02-02', days: 9, est: true, work: [] },
  { name: '清明节', start: '2028-04-04', end: '2028-04-06', days: 3, est: true, work: [] },
  { name: '劳动节', start: '2028-05-01', end: '2028-05-05', days: 5, est: true, work: [] },
  { name: '端午节', start: '2028-05-28', end: '2028-05-28', days: 1, est: true, work: [] },
  { name: '中秋节', start: '2028-10-03', end: '2028-10-03', days: 1, est: true, work: [] },
  { name: '国庆节', start: '2028-10-01', end: '2028-10-07', days: 7, est: true, work: [] }
];

/** 全部调休上班日（按假期自带 work 字段汇总） */
export const HOLIDAY_WORKDAYS = HOLIDAYS.reduce((acc, h) => acc.concat(h.work || []), []);

/** 兼容旧引用：2027 年的调休上班日 */
export const WORKDAYS_2027 = HOLIDAYS.filter((h) => h.start.startsWith('2027')).reduce((acc, h) => acc.concat(h.work || []), []);

/** 某年已公布的放假安排（含估算年） */
export function holidaysOfYear(year) {
  return HOLIDAYS.filter((h) => Number(h.start.slice(0, 4)) === Number(year));
}

function parseDateKey(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** 某天是否在假期内 / 是否调休上班 */
export function holidayOn(date) {
  const key = dateKey(date);
  for (const h of HOLIDAYS) {
    if (key >= h.start && key <= h.end) return { type: 'rest', name: h.name };
  }
  if (HOLIDAY_WORKDAYS.includes(key)) return { type: 'work', name: '班' };
  return null;
}

/** 下一个假期（含进行中）；days = 倒计时天数，total = 连休总天数 */
export function nextHoliday(now = new Date()) {
  const today = startOfDay(now);
  for (const h of HOLIDAYS) {
    const start = parseDateKey(h.start);
    const end = parseDateKey(h.end);
    const total = daysBetween(start, end) + 1;
    if (today >= start && today <= end) return { ...h, state: 'ongoing', days: 0, total, startDate: start, endDate: end };
    if (start > today) {
      return { ...h, state: 'upcoming', days: daysBetween(today, start), total, startDate: start, endDate: end };
    }
  }
  return null;
}

/* ---------- 人民币大写（E21） ---------- */

const RMB_DIGITS = '零壹贰叁肆伍陆柒捌玖';
const RMB_UNITS = ['', '拾', '佰', '仟'];
const RMB_BIG = ['', '万', '亿', '万亿'];

function rmbInt4(part) {
  // part: 0-9999 的四位整数
  let s = '';
  let zero = false;
  let started = false;
  for (let i = 3; i >= 0; i -= 1) {
    const div = 10 ** i;
    const d = Math.floor(part / div) % 10;
    if (d === 0) {
      if (started) zero = true;
    } else {
      if (zero) s += '零';
      zero = false;
      s += RMB_DIGITS[d] + RMB_UNITS[i];
      started = true;
    }
  }
  return s;
}

/**
 * 数字 → 人民币大写（支持 0 ~ 9.99 万亿，保留到分）
 */
export function rmbUppercase(input) {
  let n = Number(input);
  if (!Number.isFinite(n)) return '';
  const neg = n < 0;
  n = Math.abs(n);
  if (n >= 1e16) return '金额过大';
  const cents = Math.round(n * 100);
  if (cents === 0) return '零元整';
  let intPart = Math.floor(cents / 100);
  const hasInt = intPart > 0;
  const jiao = Math.floor(cents / 10) % 10;
  const fen = cents % 10;

  let intStr = '';
  if (intPart > 0) {
    const groups = [];
    while (intPart > 0) {
      groups.unshift(intPart % 10000);
      intPart = Math.floor(intPart / 10000);
    }
    for (let i = 0; i < groups.length; i += 1) {
      const g = groups[i];
      const unit = RMB_BIG[groups.length - 1 - i];
      if (g === 0) {
        if (intStr && !intStr.endsWith('零')) intStr += '零';
      } else {
        if (intStr && g < 1000 && !intStr.endsWith('零')) intStr += '零';
        intStr += rmbInt4(g) + unit;
      }
    }
    intStr = intStr.replace(/零+$/g, '');
    intStr += '元';
  }

  let decStr = '';
  if (jiao === 0 && fen === 0) decStr = '整';
  else if (jiao === 0) decStr = `零${RMB_DIGITS[fen]}分`;
  else {
    decStr = `${RMB_DIGITS[jiao]}角`;
    if (fen > 0) decStr += `${RMB_DIGITS[fen]}分`;
  }
  // 整数为 0 时，角/分前不要多余的“零”（0.05 → 伍分；0.5 → 伍角）
  if (!hasInt) decStr = decStr.replace(/^零/, '');
  return (neg ? '负' : '') + intStr + decStr;
}

/* ---------- 单位 / 进制换算（E22） ---------- */

export const CONVERT_CATS = {
  length: {
    label: '长度',
    units: [
      ['m', '米', 1],
      ['km', '千米', 1000],
      ['cm', '厘米', 0.01],
      ['mm', '毫米', 0.001],
      ['li', '里', 500],
      ['mile', '英里', 1609.344],
      ['ft', '英尺', 0.3048],
      ['in', '英寸', 0.0254]
    ]
  },
  weight: {
    label: '重量',
    units: [
      ['kg', '千克', 1],
      ['g', '克', 0.001],
      ['t', '吨', 1000],
      ['jin', '斤', 0.5],
      ['lb', '磅', 0.45359237],
      ['oz', '盎司', 0.028349523125]
    ]
  },
  area: {
    label: '面积',
    units: [
      ['m2', '平方米', 1],
      ['km2', '平方千米', 1e6],
      ['ha', '公顷', 1e4],
      ['mu', '亩', 666.6666667],
      ['ping', '坪', 3.305785],
      ['ft2', '平方英尺', 0.09290304]
    ]
  }
};

export function convertValue(cat, value, from, to) {
  const n = Number(value);
  if (!Number.isFinite(n)) return NaN;
  if (cat === 'temp') {
    let c;
    if (from === 'C') c = n;
    else if (from === 'F') c = ((n - 32) * 5) / 9;
    else c = n - 273.15;
    if (to === 'C') return c;
    if (to === 'F') return (c * 9) / 5 + 32;
    return c + 273.15;
  }
  if (cat === 'base') {
    const f = parseInt(from, 10);
    const t = parseInt(to, 10);
    if (!(f >= 2 && f <= 36) || !(t >= 2 && t <= 36)) return NaN;
    const raw = String(value).trim().toLowerCase();
    if (!raw) return NaN;
    const digits = '0123456789abcdefghijklmnopqrstuvwxyz';
    let ok = true;
    for (const ch of raw) {
      if (digits.indexOf(ch) < 0 || digits.indexOf(ch) >= f) {
        ok = false;
        break;
      }
    }
    if (!ok) return NaN;
    const v = parseInt(raw, f);
    if (!Number.isFinite(v)) return NaN;
    return v.toString(t).toUpperCase();
  }
  const def = CONVERT_CATS[cat];
  if (!def) return NaN;
  const uf = def.units.find((u) => u[0] === from);
  const ut = def.units.find((u) => u[0] === to);
  if (!uf || !ut) return NaN;
  return (n * uf[2]) / ut[2];
}

export function formatNumber(n, maxDigits = 6) {
  if (!Number.isFinite(n)) return '—';
  if (n === 0) return '0';
  const abs = Math.abs(n);
  if (abs >= 1e12 || abs < 1e-6) return n.toExponential(4);
  return String(Number(n.toPrecision(maxDigits)));
}

/* ---------- 天气代码 ---------- */

const WEATHER = {
  0: ['晴', '☀️'],
  1: ['晴间多云', '🌤️'],
  2: ['多云', '⛅'],
  3: ['阴', '☁️'],
  45: ['雾', '🌫️'],
  48: ['雾凇', '🌫️'],
  51: ['小毛毛雨', '🌦️'],
  53: ['毛毛雨', '🌦️'],
  55: ['大毛毛雨', '🌦️'],
  56: ['冻毛毛雨', '🌧️'],
  57: ['冻毛毛雨', '🌧️'],
  61: ['小雨', '🌦️'],
  63: ['中雨', '🌧️'],
  65: ['大雨', '🌧️'],
  66: ['冻雨', '🌧️'],
  67: ['冻雨', '🌧️'],
  71: ['小雪', '🌨️'],
  73: ['中雪', '❄️'],
  75: ['大雪', '❄️'],
  77: ['米雪', '🌨️'],
  80: ['阵雨', '🌦️'],
  81: ['阵雨', '🌧️'],
  82: ['强阵雨', '⛈️'],
  85: ['阵雪', '🌨️'],
  86: ['强阵雪', '❄️'],
  95: ['雷阵雨', '⛈️'],
  96: ['雷阵雨伴冰雹', '⛈️'],
  99: ['强雷暴伴冰雹', '⛈️']
};

export function weatherInfo(code) {
  return WEATHER[code] || ['未知', '🌡️'];
}

export const CITY_PRESETS = [
  ['北京', 39.9075, 116.3972, 'Asia/Shanghai'],
  ['上海', 31.2304, 121.4737, 'Asia/Shanghai'],
  ['广州', 23.1291, 113.2644, 'Asia/Shanghai'],
  ['深圳', 22.5431, 114.0579, 'Asia/Shanghai'],
  ['杭州', 30.2741, 120.1551, 'Asia/Shanghai'],
  ['成都', 30.5728, 104.0668, 'Asia/Shanghai'],
  ['武汉', 30.5928, 114.3055, 'Asia/Shanghai'],
  ['西安', 34.3416, 108.9398, 'Asia/Shanghai'],
  ['南京', 32.0603, 118.7969, 'Asia/Shanghai'],
  ['重庆', 29.5630, 106.5516, 'Asia/Shanghai'],
  ['香港', 22.3193, 114.1694, 'Asia/Hong_Kong'],
  ['台北', 25.0330, 121.5654, 'Asia/Taipei'],
  ['东京', 35.6762, 139.6503, 'Asia/Tokyo'],
  ['首尔', 37.5665, 126.9780, 'Asia/Seoul'],
  ['新加坡', 1.3521, 103.8198, 'Asia/Singapore'],
  ['悉尼', -33.8688, 151.2093, 'Australia/Sydney'],
  ['伦敦', 51.5072, -0.1276, 'Europe/London'],
  ['巴黎', 48.8566, 2.3522, 'Europe/Paris'],
  ['柏林', 52.5200, 13.4050, 'Europe/Berlin'],
  ['莫斯科', 55.7558, 37.6173, 'Europe/Moscow'],
  ['迪拜', 25.2048, 55.2708, 'Asia/Dubai'],
  ['纽约', 40.7128, -74.0060, 'America/New_York'],
  ['芝加哥', 41.8781, -87.6298, 'America/Chicago'],
  ['洛杉矶', 34.0522, -118.2437, 'America/Los_Angeles'],
  ['多伦多', 43.6532, -79.3832, 'America/Toronto'],
  ['圣保罗', -23.5505, -46.6333, 'America/Sao_Paulo']
];

export const CURRENCIES = [
  ['CNY', '人民币'], ['USD', '美元'], ['EUR', '欧元'], ['JPY', '日元'], ['HKD', '港币'], ['GBP', '英镑'],
  ['KRW', '韩元'], ['AUD', '澳元'], ['CAD', '加元'], ['SGD', '新元'], ['CHF', '瑞士法郎'], ['THB', '泰铢']
];

/* ---------- 本地内容包（接口不可用时的退路） ---------- */

export const PODCASTS = [
  ['忽左忽右', '文化沙龙 · 历史与人物'],
  ['小宇宙播客', '编辑部精选'],
  ['故事FM', '用你的声音，讲述你的故事'],
  ['日谈公园', '脱口秀式文化聊天'],
  ['谐星聊天会', '喜剧演员的即兴闲聊'],
  ['文化有限', '读书与生活'],
  ['无聊斋', '单口喜剧演员的对谈'],
  ['声东击西', '商业与科技观察'],
  ['不合时宜', '社会文化议题'],
  ['随机波动', '女性视角的谈话'],
  ['科技早知道', '科技行业动态'],
  ['硬地骇客', '独立开发者访谈']
];

export const POEMS = [
  { title: '静夜思', author: '李白', lines: ['床前明月光，疑是地上霜。', '举头望明月，低头思故乡。'] },
  { title: '登鹳雀楼', author: '王之涣', lines: ['白日依山尽，黄河入海流。', '欲穷千里目，更上一层楼。'] },
  { title: '春晓', author: '孟浩然', lines: ['春眠不觉晓，处处闻啼鸟。', '夜来风雨声，花落知多少。'] },
  { title: '江雪', author: '柳宗元', lines: ['千山鸟飞绝，万径人踪灭。', '孤舟蓑笠翁，独钓寒江雪。'] },
  { title: '相思', author: '王维', lines: ['红豆生南国，春来发几枝。', '愿君多采撷，此物最相思。'] },
  { title: '山行', author: '杜牧', lines: ['远上寒山石径斜，白云生处有人家。', '停车坐爱枫林晚，霜叶红于二月花。'] },
  { title: '饮湖上初晴后雨', author: '苏轼', lines: ['水光潋滟晴方好，山色空蒙雨亦奇。', '欲把西湖比西子，淡妆浓抹总相宜。'] },
  { title: '题西林壁', author: '苏轼', lines: ['横看成岭侧成峰，远近高低各不同。', '不识庐山真面目，只缘身在此山中。'] },
  { title: '竹石', author: '郑燮', lines: ['咬定青山不放松，立根原在破岩中。', '千磨万击还坚劲，任尔东西南北风。'] },
  { title: '石灰吟', author: '于谦', lines: ['千锤万凿出深山，烈火焚烧若等闲。', '粉骨碎身浑不怕，要留清白在人间。'] },
  { title: '望庐山瀑布', author: '李白', lines: ['日照香炉生紫烟，遥看瀑布挂前川。', '飞流直下三千尺，疑是银河落九天。'] },
  { title: '早发白帝城', author: '李白', lines: ['朝辞白帝彩云间，千里江陵一日还。', '两岸猿声啼不住，轻舟已过万重山。'] },
  { title: '绝句', author: '杜甫', lines: ['两个黄鹂鸣翠柳，一行白鹭上青天。', '窗含西岭千秋雪，门泊东吴万里船。'] },
  { title: '泊船瓜洲', author: '王安石', lines: ['京口瓜洲一水间，钟山只隔数重山。', '春风又绿江南岸，明月何时照我还。'] },
  { title: '游子吟', author: '孟郊', lines: ['慈母手中线，游子身上衣。', '临行密密缝，意恐迟迟归。'] }
];

export const QUOTES = [
  ['生活不是等待风暴过去，而是学会在雨中起舞。', '佚名'],
  ['种一棵树最好的时间是十年前，其次是现在。', '谚语'],
  ['慢慢来，比较快。', '佚名'],
  ['我们一路奋战，不是为了改变世界，而是为了不让世界改变我们。', '《熔炉》'],
  ['世界上只有一种真正的英雄主义，那就是认清生活的真相后依然热爱它。', '罗曼·罗兰'],
  ['你必须成为你希望在世界上看到的改变。', '甘地'],
  ['把时间用在思考上是最能节省时间的事情。', '卡曾斯'],
  ['凡是过往，皆为序章。', '莎士比亚'],
  ['路漫漫其修远兮，吾将上下而求索。', '屈原'],
  ['不积跬步，无以至千里；不积小流，无以成江海。', '荀子'],
  ['知之者不如好之者，好之者不如乐之者。', '孔子'],
  ['生活明朗，万物可爱。', '汪曾祺'],
  ['保持热爱，奔赴山海。', '佚名'],
  ['山高路远，看世界，也找自己。', '佚名'],
  ['所有的大人都曾经是小孩，虽然只有少数人记得。', '《小王子》'],
  ['人生如逆旅，我亦是行人。', '苏轼'],
  ['愿你出走半生，归来仍是少年。', '佚名'],
  ['今日事，今日毕。', '谚语'],
  ['专注当下，日拱一卒。', '佚名'],
  ['热爱可抵岁月漫长。', '佚名']
];

export const ENGLISH_FALLBACK = [
  ['Stay hungry, stay foolish.', '求知若饥，虚心若愚。', 'Steve Jobs'],
  ['Simplicity is the ultimate sophistication.', '简约是终极的复杂。', 'Leonardo da Vinci'],
  ['The best way to predict the future is to invent it.', '预测未来最好的方式就是创造它。', 'Alan Kay'],
  ['Done is better than perfect.', '完成好过完美。', 'Mark Zuckerberg'],
  ['Talk is cheap. Show me the code.', '空谈无益，代码为证。', 'Linus Torvalds'],
  ['Make it work, make it right, make it fast.', '先跑起来，再做对，最后做快。', 'Kent Beck'],
  ['Premature optimization is the root of all evil.', '过早优化是万恶之源。', 'Donald Knuth'],
  ['Any sufficiently advanced technology is indistinguishable from magic.', '足够先进的科技，与魔法无异。', 'Arthur C. Clarke'],
  ['Life is what happens when you are busy making other plans.', '生活就是当你忙于计划时发生的事。', 'John Lennon'],
  ['Well begun is half done.', '良好的开端是成功的一半。', 'Aristotle']
];

export const WEATHER_LABELS = WEATHER;

/* ---------- 头像生成器（E32） ---------- */

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const AVATAR_PALETTES = [
  ['#0f172a', '#22c55e'], ['#1e1b4b', '#a78bfa'], ['#172554', '#38bdf8'], ['#3b0764', '#f472b6'],
  ['#431407', '#fb923c'], ['#052e16', '#4ade80'], ['#2e1065', '#c084fc'], ['#0c4a6e', '#facc15'],
  ['#374151', '#f87171'], ['#1c1917', '#2dd4bf']
];

/**
 * 生成对称像素头像 SVG 字符串
 */
export function avatarSvg(text, variant = 0) {
  const seed = hashString(`${text || 'TinyTab'}#${variant}`);
  const pal = AVATAR_PALETTES[seed % AVATAR_PALETTES.length];
  const bg = pal[0];
  const fg = pal[1];
  const cell = 5; // 5x5 网格（3 列随机，镜像成 5 列）
  const size = 6; // 每格像素（viewBox 30x30）
  let cells = '';
  const bits = (seed ^ (hashString(text || 'x') << 1)) >>> 0;
  for (let y = 0; y < 5; y += 1) {
    for (let x = 0; x < 3; x += 1) {
      const on = (bits >>> ((y * 3 + x) % 30)) & 1;
      if (!on) continue;
      const rects = [x, 4 - x];
      for (const cx of rects) {
        cells += `<rect x="${cx * size}" y="${y * size}" width="${size}" height="${size}" rx="${(seed % 3 === 0) ? 3 : 0}"/>`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30" width="120" height="120" shape-rendering="crispEdges"><rect width="30" height="30" rx="7" fill="${bg}"/><g fill="${fg}">${cells}</g></svg>`;
}

/* ---------- 其他 ---------- */

/** 解析股票代码 → 东方财富 secid（1.=沪市，0.=深市） */
export function secidOf(code) {
  const c = String(code || '').trim().toLowerCase();
  if (/^1\.\d{6}$/.test(c) || /^0\.\d{6}$/.test(c)) return c;
  const m = c.match(/^(sh|sz)?(\d{6})$/);
  if (!m) return '';
  const market = m[1] ? (m[1] === 'sh' ? '1' : '0') : m[2].startsWith('6') ? '1' : '0';
  return `${market}.${m[2]}`;
}

export function codeOfSecid(secid) {
  return String(secid || '').split('.')[1] || '';
}

/** 解析持仓文本：每行「代码 数量 成本价」 */
export function parseHoldings(text) {
  const out = [];
  for (const line of String(text || '').split(/[\n;；]+/)) {
    const parts = line.trim().split(/[\s,，]+/).filter(Boolean);
    if (parts.length < 3) continue;
    const shares = Number(parts[1]);
    const cost = Number(parts[2]);
    if (!parts[0] || !Number.isFinite(shares) || !Number.isFinite(cost) || shares <= 0 || cost <= 0) continue;
    out.push({ code: codeOfSecid(secidOf(parts[0])) || parts[0], shares, cost });
  }
  return out;
}