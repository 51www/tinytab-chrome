/**
 * calc.js —— 简单算式求值（D8）
 * 支持 + - * / ^ %（百分号）括号，sqrt/sin/cos/tan/log/ln/abs 与 pi/e。
 * 不用 eval，递归下降解析，非法输入返回 null。
 */

const FUNCS = {
  sqrt: Math.sqrt,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  log: Math.log10,
  ln: Math.log,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil
};

const CONSTS = { pi: Math.PI, e: Math.E };

/** 输入是否「看起来像算式」：含数字 + 至少一个运算符/函数，且只含算式字符 */
export function looksLikeExpression(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 120) return false;
  if (!/[0-9]/.test(s)) return false;
  if (!/^[0-9+\-*/^%().\sa-z]+$/i.test(s)) return false;
  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(s)) return false; // 日期不是算式
  if (!/[+\-*/^%]/.test(s) && !/[a-z]/i.test(s)) return false;
  return true;
}

/** 求值；失败返回 null */
export function evaluate(raw) {
  if (!looksLikeExpression(raw)) return null;
  const s = String(raw).toLowerCase().replace(/\s+/g, '');
  let i = 0;

  const eat = (ch) => {
    if (s[i] === ch) {
      i += 1;
      return true;
    }
    return false;
  };

  function parseExpr() {
    let v = parseTerm();
    while (i < s.length) {
      if (eat('+')) v += parseTerm();
      else if (eat('-')) v -= parseTerm();
      else break;
    }
    return v;
  }

  function parseTerm() {
    let v = parsePower();
    while (i < s.length) {
      if (eat('*')) v *= parsePower();
      else if (eat('/')) v /= parsePower();
      else break;
    }
    return v;
  }

  function parsePower() {
    const base = parseUnary();
    if (eat('^')) return Math.pow(base, parsePower());
    return base;
  }

  function parseUnary() {
    if (eat('-')) return -parseUnary();
    if (eat('+')) return parseUnary();
    return parsePostfix();
  }

  function parsePostfix() {
    let v = parsePrimary();
    while (eat('%')) v /= 100;
    return v;
  }

  function parsePrimary() {
    if (eat('(')) {
      const v = parseExpr();
      if (!eat(')')) throw new Error('missing )');
      return v;
    }
    const num = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (num) {
      i += num[0].length;
      return Number(num[0]);
    }
    const id = /^[a-z]+/.exec(s.slice(i));
    if (id) {
      const name = id[0];
      i += name.length;
      if (Object.prototype.hasOwnProperty.call(FUNCS, name)) {
        if (!eat('(')) throw new Error('missing (');
        const arg = parseExpr();
        if (!eat(')')) throw new Error('missing )');
        return FUNCS[name](arg);
      }
      if (Object.prototype.hasOwnProperty.call(CONSTS, name)) return CONSTS[name];
      throw new Error('unknown ' + name);
    }
    throw new Error('unexpected');
  }

  try {
    const v = parseExpr();
    if (i !== s.length || !Number.isFinite(v)) return null;
    return v;
  } catch {
    return null;
  }
}

/** 结果格式化：去掉浮点误差尾巴，极大/极小值用科学计数法 */
export function formatNumber(v) {
  if (!Number.isFinite(v)) return '';
  const rounded = Math.round(v * 1e10) / 1e10;
  if (Math.abs(rounded) < 1e-12) return '0';
  const abs = Math.abs(rounded);
  if (abs >= 1e15 || abs < 1e-6) {
    return rounded.toExponential(6).replace(/\.?0+e/, 'e');
  }
  return String(rounded);
}