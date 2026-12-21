/**
 * calendar-info.js —— 日历增强信息（纯本地，不联网）
 * 农历干支生肖 / 二十四节气 / 公历与农历节日 / 法定假期与调休
 * 复用旧版 lunar.js 的农历转换与 widget-lib.js 的 2027 放假安排
 */

import { solarToLunar } from './lunar.js';
import { HOLIDAYS, WORKDAYS_2027 } from './widget-lib.js';

const STEMS = '甲乙丙丁戊己庚辛壬癸';
const BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
const ZODIAC = '鼠牛虎兔龙蛇马羊猴鸡狗猪';
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

const pad2 = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const atMidnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dayDiff = (a, b) => Math.round((atMidnight(b) - atMidnight(a)) / 86400000);
const parseYMD = (s) => {
  const [y, m, d] = String(s).split('-').map(Number);
  return new Date(y, m - 1, d);
};

/* ---------- 二十四节气（寿星公式，21 世纪适用） ---------- */
const TERMS = [
  ['小寒', 5.4055], ['大寒', 20.12], ['立春', 3.87], ['雨水', 18.73],
  ['惊蛰', 5.63], ['春分', 20.646], ['清明', 4.81], ['谷雨', 20.1],
  ['立夏', 5.52], ['小满', 21.04], ['芒种', 5.678], ['夏至', 21.37],
  ['小暑', 7.108], ['大暑', 22.83], ['立秋', 7.5], ['处暑', 23.13],
  ['白露', 7.646], ['秋分', 23.042], ['寒露', 8.318], ['霜降', 23.438],
  ['立冬', 7.438], ['小雪', 22.36], ['大雪', 7.18], ['冬至', 21.94]
];

export const TERM_DESC = {
  立春: '春季开始，万物复苏',
  雨水: '降水增多，气温回升',
  惊蛰: '春雷始鸣，蛰虫惊醒',
  春分: '昼夜平分，春色正中',
  清明: '气清景明，扫墓踏青',
  谷雨: '雨生百谷，春季最后一个节气',
  立夏: '夏季开始，万物繁茂',
  小满: '夏熟作物籽粒渐满',
  芒种: '有芒之谷可种，忙收忙种',
  夏至: '北半球白昼最长的一天',
  小暑: '暑气渐盛，尚未最热',
  大暑: '一年中最热的时段',
  立秋: '秋季开始，暑去凉来',
  处暑: '暑气至此而止',
  白露: '昼夜温差拉大，露水凝结',
  秋分: '昼夜平分，秋色平分',
  寒露: '露气寒冷，将凝为霜',
  霜降: '秋季最后一个节气，初霜出现',
  立冬: '冬季开始，万物收藏',
  小雪: '气温下降，开始降雪',
  大雪: '降雪增多，天寒地冻',
  冬至: '北半球白昼最短的一天，数九开始',
  小寒: '寒气渐盛，进入三九',
  大寒: '一年中最冷的时段'
};

function termDayOf(year, idx) {
  const Y = year % 100;
  const L = Math.floor((Y - 1) / 4);
  const day = Math.floor(Y * 0.2422 + TERMS[idx][1]) - L;
  return new Date(year, Math.floor(idx / 2), day);
}

export function solarTermOf(date) {
  const d = atMidnight(date);
  const m = d.getMonth();
  for (const idx of [m * 2, m * 2 + 1]) {
    if (idx < 0 || idx >= TERMS.length) continue;
    const td = termDayOf(d.getFullYear(), idx);
    if (td.getMonth() === m && td.getDate() === d.getDate()) return TERMS[idx][0];
  }
  return '';
}

/* ---------- 节日 ---------- */
const SOLAR_FEST = [
  ['01-01', '元旦', 'legal', '公历新年第一天，中国法定假日'],
  ['01-10', '中国人民警察节', 'memorial', '致敬人民警察'],
  ['02-14', '情人节', 'solar', '西方情人节'],
  ['03-05', '学雷锋纪念日', 'memorial', '向雷锋同志学习题词纪念日'],
  ['03-08', '妇女节', 'solar', '国际劳动妇女节，妇女放假半天'],
  ['03-12', '植树节', 'solar', '全民义务植树'],
  ['03-15', '消费者权益日', 'solar', '国际消费者权益日'],
  ['04-01', '愚人节', 'solar', '西方民间节日'],
  ['05-01', '劳动节', 'legal', '国际劳动节，中国法定假日'],
  ['05-04', '青年节', 'solar', '五四青年节，14–28 周岁青年放假半天'],
  ['06-01', '儿童节', 'solar', '国际儿童节，不满 14 周岁儿童放假一天'],
  ['07-01', '建党节', 'memorial', '中国共产党成立纪念日'],
  ['08-01', '建军节', 'memorial', '中国人民解放军建军纪念日，现役军人放假半天'],
  ['09-03', '抗战胜利纪念日', 'memorial', '中国人民抗日战争胜利纪念日'],
  ['09-10', '教师节', 'solar', '感谢师恩'],
  ['09-18', '九一八纪念日', 'memorial', '勿忘国耻，警钟长鸣'],
  ['09-30', '烈士纪念日', 'memorial', '缅怀革命先烈'],
  ['10-01', '国庆节', 'legal', '中华人民共和国成立纪念日，中国法定假日'],
  ['12-13', '国家公祭日', 'memorial', '南京大屠杀死难者国家公祭日'],
  ['12-24', '平安夜', 'solar', '圣诞节前夜'],
  ['12-25', '圣诞节', 'solar', '西方传统节日']
];

const LUNAR_FEST = [
  [1, 1, '春节', 'legal', '农历新年：贴春联、吃团圆饭、守岁拜年'],
  [1, 15, '元宵节', 'lunar', '赏花灯、吃元宵、猜灯谜'],
  [2, 2, '龙抬头', 'lunar', '剃龙头、吃春饼'],
  [5, 5, '端午', 'legal', '纪念屈原：吃粽子、赛龙舟、挂艾草'],
  [7, 7, '七夕节', 'lunar', '牛郎织女相会，中国情人节'],
  [7, 15, '中元节', 'lunar', '祭祖追思'],
  [8, 15, '中秋', 'legal', '赏月、吃月饼、家人团圆'],
  [9, 9, '重阳节', 'lunar', '登高、敬老'],
  [12, 8, '腊八节', 'lunar', '喝腊八粥，年味渐浓'],
  [12, 23, '小年', 'lunar', '扫尘、祭灶，准备过年']
];

/* 5 月第二个周日 / 6 月第三个周日 / 11 月第四个周四 */
function nthWeekday(y, m, weekday, nth) {
  const first = new Date(y, m, 1);
  const off = (weekday - first.getDay() + 7) % 7;
  return 1 + off + (nth - 1) * 7;
}
function floatFests(d) {
  const y = d.getFullYear();
  const m = d.getMonth();
  const day = d.getDate();
  const out = [];
  if (m === 4 && day === nthWeekday(y, 4, 0, 2)) out.push({ name: '母亲节', kind: 'solar', desc: '每年 5 月第二个星期日' });
  if (m === 5 && day === nthWeekday(y, 5, 0, 3)) out.push({ name: '父亲节', kind: 'solar', desc: '每年 6 月第三个星期日' });
  if (m === 10 && day === nthWeekday(y, 10, 4, 4)) out.push({ name: '感恩节', kind: 'solar', desc: '每年 11 月第四个星期四' });
  return out;
}

export const FEST_DESC = {
  元旦: '公历新年第一天。跨年倒计时、写新年计划，是中国法定假日。',
  春节: '农历正月初一，中国最隆重的传统节日：贴春联、吃团圆饭、守岁、拜年、发红包。',
  清明: '既是节气也是节日：扫墓祭祖、踏青插柳，是中国法定假日。',
  劳动节: '纪念国际工人运动，致敬劳动者；中国法定假日。',
  端午: '农历五月初五，纪念屈原：吃粽子、赛龙舟、挂艾草、佩香囊。',
  中秋: '农历八月十五，赏月、吃月饼、家人团圆，是中国法定假日。',
  国庆: '纪念中华人民共和国成立（1949 年 10 月 1 日），法定长假。'
};

/* ---------- 农历信息（复用旧版 lunar.js，并补干支生肖） ---------- */
export function lunarOf(date) {
  const d = atMidnight(date);
  const l = solarToLunar(d.getFullYear(), d.getMonth() + 1, d.getDate());
  if (!l) return null;
  const y = l.year;
  const stem = STEMS[((y - 4) % 10 + 10) % 10];
  const branch = BRANCHES[((y - 4) % 12 + 12) % 12];
  const zodiac = ZODIAC[((y - 4) % 12 + 12) % 12];
  return {
    ...l,
    yearName: `${stem}${branch}`,
    zodiac,
    full: `${stem}${branch}年（${zodiac}）${l.monthName}${l.dayName}`
  };
}

/* ---------- 法定假期 ---------- */
export function holidayPlans(year) {
  const list = HOLIDAYS.map((h) => {
    const start = parseYMD(h.start);
    return {
      name: h.name,
      from: h.start,
      to: h.end,
      days: h.days,
      est: !!h.est,
      year: start.getFullYear(),
      start,
      end: parseYMD(h.end),
      workDates: WORKDAYS_2027.filter((w) => w.startsWith(`${start.getFullYear()}-`)).map(parseYMD)
    };
  }).sort((a, b) => a.start - b.start);
  return Number.isFinite(year) ? list.filter((h) => h.year === year) : list;
}

export function holidayStateOf(date) {
  const d = atMidnight(date);
  const key = ymd(d);
  for (const p of holidayPlans()) {
    if (d >= p.start && d <= p.end) {
      return { plan: p, on: 'rest', index: dayDiff(p.start, d) + 1, total: p.days };
    }
    if (p.workDates.some((w) => ymd(w) === key)) return { plan: p, on: 'work' };
  }
  return null;
}

function dayOfYear(d) {
  return dayDiff(new Date(d.getFullYear(), 0, 1), d) + 1;
}

/* ---------- 某一天的完整信息 ---------- */
export function calendarDayInfo(date) {
  const d = atMidnight(date);
  const lunar = lunarOf(d);
  const term = solarTermOf(d);
  const fests = [];
  const push = (name, kind, desc) => {
    if (!fests.some((f) => f.name === name)) fests.push({ name, kind, desc: desc || '' });
  };

  if (term) push(term, 'term', TERM_DESC[term] || '');
  if (lunar && !lunar.isLeap) {
    for (const [m, dd, name, kind, desc] of LUNAR_FEST) {
      if (lunar.month === m && lunar.day === dd) push(name, kind, desc);
    }
  }
  /* 除夕：第二天是正月初一 */
  const nextL = lunarOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1));
  if (nextL && !nextL.isLeap && nextL.month === 1 && nextL.day === 1) {
    push('除夕', 'legal', '农历年的最后一天：吃年夜饭、守岁、贴春联');
  }
  const mmdd = `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  for (const [k, name, kind, desc] of SOLAR_FEST) {
    if (k === mmdd) push(name, kind, desc);
  }
  for (const f of floatFests(d)) push(f.name, f.kind, f.desc);

  const holiday = holidayStateOf(d);
  if (holiday) {
    const p = holiday.plan;
    const planText = `放假安排：${p.from} 至 ${p.to}，共 ${p.days} 天${p.est ? '（估算）' : ''}`;
    if (holiday.on === 'rest') {
      const extra = FEST_DESC[p.name] || FEST_DESC[p.name.replace(/节$/, '')] || '';
      const hit = fests.find((f) => f.kind !== 'work' && (f.name === p.name || f.name.startsWith(p.name) || p.name.startsWith(f.name)));
      if (hit) {
        hit.kind = hit.kind === 'term' ? 'term' : 'legal';
        hit.desc = [extra || hit.desc, planText].filter(Boolean).join(' ');
      } else {
        push(p.name, 'legal', [extra, planText].filter(Boolean).join(' '));
      }
    } else {
      push(`${p.name}调休上班`, 'work', `为 ${p.name} 假期（${p.from} 至 ${p.to}）调休补班`);
    }
  }

  return {
    date: d,
    ymd: ymd(d),
    month: d.getMonth() + 1,
    day: d.getDate(),
    weekday: `星期${WEEK[d.getDay()]}`,
    week: WEEK[d.getDay()],
    lunar,
    term,
    festivals: fests,
    holiday,
    dayOfYear: dayOfYear(d)
  };
}

/* ---------- 月历角标：休/班优先，其次节日/节气/农历初一 ---------- */
export function monthMarks(year, month) {
  const days = new Date(year, month + 1, 0).getDate();
  const map = new Map();
  for (let d = 1; d <= days; d += 1) {
    const info = calendarDayInfo(new Date(year, month, d));
    let sub = '';
    let tone = '';
    if (info.holiday) {
      sub = info.holiday.on === 'rest' ? '休' : '班';
      tone = info.holiday.on === 'rest' ? 'rest' : 'work';
    } else {
      const main = info.festivals.find((f) => f.kind !== 'work' && f.kind !== 'memorial');
      if (main) {
        sub = main.name.length > 3 ? main.name.slice(0, 3) : main.name;
        tone = main.kind === 'term' ? 'term' : 'fest';
      } else if (info.lunar && info.lunar.day === 1 && !info.lunar.isLeap) {
        sub = info.lunar.monthName.replace(/月$/, '');
        tone = 'lunar';
      }
    }
    map.set(d, { info, sub, tone });
  }
  return map;
}