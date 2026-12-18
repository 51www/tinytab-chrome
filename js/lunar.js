/**
 * lunar.js —— 公历转农历（纯本地，基于 lunar-data.js 的 1900–2098 编码表）
 */

import { LUNAR_BASE_YEAR, LUNAR_INFO } from './lunar-data.js';

const MONTH_NAMES = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];
const DAY_NAMES = [
  '初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
  '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
  '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'
];

function info(year) {
  return LUNAR_INFO[year - LUNAR_BASE_YEAR] || 0;
}

export function leapMonth(year) {
  return info(year) & 0xf;
}

export function leapDays(year) {
  if (!leapMonth(year)) return 0;
  return info(year) & 0x10000 ? 30 : 29;
}

export function monthDays(year, month) {
  return info(year) & (0x10000 >> month) ? 30 : 29;
}

export function lunarYearDays(year) {
  let sum = 348;
  for (let i = 0x8000; i > 0x8; i >>= 1) {
    if (info(year) & i) sum += 1;
  }
  return sum + leapDays(year);
}

/**
 * @param {number} y 公历年
 * @param {number} m 公历月 1-12
 * @param {number} d 公历日
 * @returns {{year:number,month:number,day:number,isLeap:boolean,monthName:string,dayName:string,text:string}}
 */
export function solarToLunar(y, m, d) {
  if (y < 1900 || y > 2098) return null;
  const base = Date.UTC(1900, 0, 31);
  let offset = Math.floor((Date.UTC(y, m - 1, d) - base) / 86400000);
  let i;
  let temp = 0;
  for (i = 1900; i < 2100 && offset > 0; i += 1) {
    temp = lunarYearDays(i);
    offset -= temp;
  }
  if (offset < 0) {
    offset += temp;
    i -= 1;
  }
  const lunarYear = i;
  const leap = leapMonth(lunarYear);
  let isLeap = false;
  for (i = 1; i < 13 && offset > 0; i += 1) {
    if (leap > 0 && i === leap + 1 && !isLeap) {
      i -= 1;
      isLeap = true;
      temp = leapDays(lunarYear);
    } else {
      temp = monthDays(lunarYear, i);
    }
    if (isLeap && i === leap + 1) isLeap = false;
    offset -= temp;
  }
  if (offset === 0 && leap > 0 && i === leap + 1) {
    if (isLeap) isLeap = false;
    else {
      isLeap = true;
      i -= 1;
    }
  }
  if (offset < 0) {
    offset += temp;
    i -= 1;
  }
  const lunarMonth = i;
  const lunarDay = offset + 1;
  const monthName = (isLeap ? '闰' : '') + (MONTH_NAMES[lunarMonth - 1] || '') + '月';
  const dayName = DAY_NAMES[lunarDay - 1] || '';
  return { year: lunarYear, month: lunarMonth, day: lunarDay, isLeap, monthName, dayName, text: monthName + dayName };
}

/** 中国传统节日（按农历月日） */
const LUNAR_FESTIVALS = {
  '1-1': '春节',
  '1-15': '元宵',
  '2-2': '龙抬头',
  '5-5': '端午',
  '7-7': '七夕',
  '7-15': '中元',
  '8-15': '中秋',
  '9-9': '重阳',
  '12-8': '腊八',
  '12-23': '小年'
};

export function lunarFestival(lunar) {
  if (!lunar || lunar.isLeap) return '';
  return LUNAR_FESTIVALS[`${lunar.month}-${lunar.day}`] || '';
}