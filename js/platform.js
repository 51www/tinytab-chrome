/**
 * platform.js
 * 把浏览器能力收在一处：扩展环境走 chrome.*，本地 file:// 预览时降级到 localStorage。
 * 这样同一份 UI 代码既能作为扩展运行，也为后续「网页版本地模式」留出接口。
 */

const hasChromeStorage =
  typeof chrome !== 'undefined' && !!chrome.storage && !!chrome.storage.local;

/** 是否运行在扩展环境（有 chrome.storage） */
export const isExtension = hasChromeStorage;

export const storage = {
  async get(key) {
    if (hasChromeStorage) {
      const res = await chrome.storage.local.get(key);
      return res ? res[key] : undefined;
    }
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : undefined;
    } catch {
      return undefined;
    }
  },

  async set(key, value) {
    if (hasChromeStorage) return chrome.storage.local.set({ [key]: value });
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* 配额溢出等场景静默失败，避免打断输入 */
    }
    return undefined;
  },

  async remove(key) {
    if (hasChromeStorage) return chrome.storage.local.remove(key);
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    return undefined;
  },

  /** 跨标签页/跨窗口变更回调 */
  onChange(cb) {
    if (hasChromeStorage) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local') cb(changes);
      });
      return;
    }
    window.addEventListener('storage', (e) => {
      if (!e.key) return;
      let parsed;
      try {
        parsed = e.newValue ? JSON.parse(e.newValue) : undefined;
      } catch {
        return;
      }
      cb({ [e.key]: { newValue: parsed } });
    });
  }
};

/** 打开链接；newTab 由设置决定 */
export function openUrl(url, newTab) {
  if (newTab) {
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url });
    } else {
      window.open(url, '_blank', 'noopener');
    }
    return;
  }
  window.location.assign(url);
}

/** 站点图标：优先用浏览器本地缓存（_favicon），失败时由调用方降级为文字图标 */
export function faviconUrl(pageUrl, size = 64) {
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.getURL) return '';
  try {
    const u = new URL(chrome.runtime.getURL('/_favicon/'));
    u.searchParams.set('pageUrl', pageUrl);
    u.searchParams.set('size', String(size));
    return u.toString();
  } catch {
    return '';
  }
}

/** 触发下载 */
export function downloadText(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function pickFile(accept = 'application/json,.json') {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => {
      resolve(input.files && input.files[0] ? input.files[0] : null);
    });
    input.click();
  });
}
