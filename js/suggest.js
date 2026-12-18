/**
 * suggest.js —— 搜索联想（D4）
 * 只在设置里打开「搜索联想」后才请求，且只对已验证可用的引擎发请求：
 *   百度 sugrec / 必应 cn.bing.com qsonhs
 * 其它引擎（Google、DuckDuckGo…）不请求，静默返回空。
 * 请求失败、被限流、离线都只返回空数组，不影响输入。
 */

const PROVIDERS = {
  baidu: {
    url: (q) => `https://www.baidu.com/sugrec?prod=pc&wd=${encodeURIComponent(q)}`,
    parse: (data) => (Array.isArray(data && data.g) ? data.g.map((x) => x && x.q).filter(Boolean) : [])
  },
  bing: {
    url: (q) => `https://cn.bing.com/qsonhs.aspx?type=cb&q=${encodeURIComponent(q)}`,
    parse: (data) => {
      const results = (data && data.AS && data.AS.Results) || [];
      const out = [];
      for (const r of results) {
        for (const s of r.Suggests || []) {
          if (s && s.Txt) out.push(s.Txt);
        }
      }
      return out;
    }
  }
};

export function supportsSuggest(engineId) {
  return Object.prototype.hasOwnProperty.call(PROVIDERS, engineId);
}

export async function fetchSuggest(engineId, query, signal) {
  const provider = PROVIDERS[engineId];
  const q = String(query || '').trim();
  if (!provider || q.length < 1) return [];
  try {
    const res = await fetch(provider.url(q), {
      signal,
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer'
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = provider.parse(data);
    // 去重，并去掉与输入完全相同的首项
    const seen = new Set();
    const out = [];
    for (const item of list) {
      const text = String(item).trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push(text);
      if (out.length >= 8) break;
    }
    return out;
  } catch {
    return [];
  }
}