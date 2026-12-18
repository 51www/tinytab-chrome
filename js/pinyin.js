/**
 * pinyin.js —— 汉字转拼音首字母 / 全拼（C19）
 * 数据来自 pinyin-data.js（GB2312 一级汉字 3755 字），纯本地查询。
 */

import { PINYIN_GROUPS, PINYIN_FULL } from './pinyin-data.js';

let iniMap = null;
let fullMap = null;

function ensureMaps() {
  if (iniMap && fullMap) return;
  iniMap = new Map();
  fullMap = new Map();
  for (const [letter, chars] of Object.entries(PINYIN_GROUPS)) {
    const syllables = String(PINYIN_FULL[letter] || '').split(' ');
    let i = 0;
    for (const ch of chars) {
      iniMap.set(ch, letter);
      fullMap.set(ch, syllables[i] || letter);
      i += 1;
    }
  }
}

/** 取字符串中每个汉字的拼音首字母；英文数字原样保留，其余忽略 */
export function initials(text) {
  ensureMaps();
  let out = '';
  for (const ch of String(text || '')) {
    if (ch >= '\u4e00' && ch <= '\u9fff') {
      const letter = iniMap.get(ch);
      if (letter) out += letter;
    } else if (/[a-z0-9]/i.test(ch)) {
      out += ch.toLowerCase();
    }
  }
  return out;
}

/** 取字符串的无声调全拼（汉字转全拼，英文数字保留，忽略其它符号） */
export function fullPinyin(text) {
  ensureMaps();
  let out = '';
  for (const ch of String(text || '')) {
    if (ch >= '\u4e00' && ch <= '\u9fff') {
      const py = fullMap.get(ch);
      if (py) out += py;
    } else if (/[a-z0-9]/i.test(ch)) {
      out += ch.toLowerCase();
    }
  }
  return out;
}

/** 名称是否命中查询：原文包含 / 拼音首字母包含 / 全拼包含 */
export function matchesPinyin(text, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  if (String(text).toLowerCase().includes(q)) return true;
  const compact = q.replace(/\s+/g, '');
  if (initials(text).includes(compact)) return true;
  return fullPinyin(text).includes(compact);
}