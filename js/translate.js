/**
 * translate.js —— 翻译（D6 快捷翻译 / D7 翻译源 / E24 翻译组件 共用）
 * mymemory：免费在线接口，返回译文；google / bing：仅生成跳转链接（降级方案）
 */

export const TRANSLATE_SOURCES = [
  { value: 'mymemory', label: 'MyMemory 免费接口', online: true },
  { value: 'google', label: 'Google 翻译（跳转）', online: false },
  { value: 'bing', label: '必应翻译（跳转）', online: false }
];

export const LANGS = [
  ['zh-CN', '中文'],
  ['en', 'English'],
  ['ja', '日本語'],
  ['ko', '한국어'],
  ['fr', 'Français'],
  ['de', 'Deutsch']
];

export function sourceName(value) {
  const s = TRANSLATE_SOURCES.find((x) => x.value === value);
  return s ? s.label : value;
}

export function hasCJK(text) {
  return /[\u4e00-\u9fff\u3400-\u4dbf]/.test(String(text || ''));
}

/** 根据文本与目标语言推断源语言 */
export function detectFrom(text, to = 'zh-CN') {
  const cjk = hasCJK(text);
  if (to === 'zh-CN') return cjk ? 'zh-CN' : 'en';
  if (cjk) return 'zh-CN';
  return 'en';
}

export function translatePageUrl(text, source = 'google') {
  const q = encodeURIComponent(String(text || '').trim());
  if (source === 'bing') return `https://www.bing.com/translator?text=${q}`;
  return `https://translate.google.com/?sl=auto&tl=zh-CN&text=${q}&op=translate`;
}

const memo = new Map();
const MAX_CHUNK = 450;

/** 把长文本按段落 / 标点 / 空格切成不超过接口限制的小段，尽量保留原有换行 */
function splitChunks(text, limit = MAX_CHUNK) {
  const raw = String(text || '');
  if (raw.length <= limit) return [raw];
  const chunks = [];
  let rest = raw;
  while (rest.length > limit) {
    let cut = -1;
    const slice = rest.slice(0, limit);
    const punct = Math.max(
      slice.lastIndexOf('\n'),
      slice.lastIndexOf('。'),
      slice.lastIndexOf('！'),
      slice.lastIndexOf('？'),
      slice.lastIndexOf('. '),
      slice.lastIndexOf('! '),
      slice.lastIndexOf('? '),
      slice.lastIndexOf('；'),
      slice.lastIndexOf(';')
    );
    if (punct >= Math.floor(limit * 0.4)) cut = punct + 1;
    if (cut < 0) cut = slice.lastIndexOf(' ');
    if (cut < Math.floor(limit * 0.4)) cut = limit;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) chunks.push(rest);
  return chunks;
}

/**
 * @returns {Promise<{ok:boolean, text?:string, error?:string, from?:string, to?:string, fallbackUrl?:string}>}
 */
export async function translateText(text, { to = 'zh-CN', source = 'mymemory', from = '' } = {}) {
  const q = String(text || '').trim();
  if (!q) return { ok: false, error: '没有内容' };
  const src = from || detectFrom(q, to);
  if (source !== 'mymemory') {
    return { ok: false, error: '当前翻译源为跳转模式', fallbackUrl: translatePageUrl(q, source), from: src, to };
  }
  const key = `${src}|${to}|${q}`;
  if (memo.has(key)) return { ...memo.get(key), from: src, to };
  const chunks = splitChunks(q);
  if (chunks.length > 1) {
    const out = [];
    for (const chunk of chunks) {
      if (!chunk.trim()) {
        out.push(chunk);
        continue;
      }
      const r = await translateText(chunk, { to, source, from: src });
      if (!r.ok) return r;
      out.push(r.text || '');
    }
    const combined = out.join('').trim();
    const result = { ok: true, text: combined, from: src, to };
    if (memo.size > 60) memo.clear();
    memo.set(key, result);
    return result;
  }
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), 9000) : 0;
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(q)}&langpair=${encodeURIComponent(src)}|${encodeURIComponent(to)}`;
    const res = await fetch(url, ctrl ? { signal: ctrl.signal } : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    const out = j && j.responseData && typeof j.responseData.translatedText === 'string' ? j.responseData.translatedText : '';
    if (!out) throw new Error('接口未返回译文');
    const result = { ok: true, text: out, from: src, to };
    if (memo.size > 60) memo.clear();
    memo.set(key, result);
    return result;
  } catch (err) {
    const timeout = err && (err.name === 'AbortError' || /aborted|timeout/i.test(String(err.message || '')));
    return {
      ok: false,
      error: timeout ? '请求超时' : err && err.message ? err.message : '翻译失败',
      fallbackUrl: translatePageUrl(q, 'bing'),
      from: src,
      to
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function langLabel(code) {
  const l = LANGS.find((x) => x[0] === code);
  return l ? l[1] : code;
}