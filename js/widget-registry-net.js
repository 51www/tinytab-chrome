/**
 * widget-net.js —— 联网类小组件：天气 / 热搜榜 / 网速测试 / 汇率 / 翻译 / 股市
 * 全部为「能直连的接口 + 失败退路」：请求失败时展示缓存或明确错误，不阻塞其它组件。
 */

import { el } from './ui.js';
import { openUrl } from './platform.js';
import * as store from './store.js';
import { weatherInfo, formatNumber, CURRENCIES, secidOf, codeOfSecid } from './widget-lib.js';
import { translateText, translatePageUrl, LANGS, detectFrom } from './translate.js';

/** 普通链接点击统一遵循「链接打开方式」设置；forceNewTab 仅用于特殊场景 */
function openConfiguredLink(url, forceNewTab = false) {
  openUrl(url, forceNewTab || !!store.get().settings.openInNewTab);
}

/* ---------- 通用 ---------- */

async function fetchJSON(url, { timeout = 10000 } = {}) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeout) : 0;
  try {
    const res = await fetch(url, { signal: ctrl ? ctrl.signal : undefined, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function fmtHot(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '';
  if (v >= 1e8) return `${(v / 1e8).toFixed(1)} 亿`;
  if (v >= 1e4) return `${(v / 1e4).toFixed(0)} 万`;
  return String(v);
}

function selectEl(options, value, attrs = {}) {
  const s = el('select', { class: 'w-select', ...attrs }, options.map(([v, label]) => el('option', { value: v, text: label })));
  s.value = value;
  return s;
}

function inputEl(props) {
  return el('input', { class: 'w-input', type: 'text', spellcheck: 'false', ...props });
}

/* =========================================================
 * E1 天气（Open-Meteo，免密钥）
 * ========================================================= */

const weather = {
  type: 'weather',
  name: '天气',
  icon: '🌤️',
  cat: '联网',
  desc: '当前天气与未来三天预报 · Open-Meteo 免密钥接口',
  w: 2,
  configurable: true,
  clearable: true,
  mount(body, api) {
    let alive = true;
    let editing = false;
    let loading = false;
    const d = () => api.widget.data || {};
    if (!d().lat) api.save({ city: '北京', lat: 39.9075, lon: 116.3972 });

    const render = (msg) => {
      if (!alive) return;
      body.textContent = '';
      const data = d();
      if (editing) {
        const city = inputEl({ value: data.city || '北京', placeholder: '城市名，如 上海 / Tokyo', 'aria-label': '城市' });
        const status = el('span', { class: 'w-hint', text: '' });
        const locate = el('button', { class: 'w-btn w-btn-primary', type: 'button', text: '定位' });
        locate.addEventListener('click', async () => {
          const name = city.value.trim();
          if (!name) return;
          status.textContent = '查询中…';
          try {
            const j = await fetchJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1&language=zh`);
            const hit = j && j.results && j.results[0];
            if (!hit) {
              status.textContent = '没找到这个城市';
              return;
            }
            api.save({ city: hit.name, lat: hit.latitude, lon: hit.longitude, cache: null });
            editing = false;
            load(true);
          } catch {
            status.textContent = '定位失败，请检查网络';
          }
        });
        const cancel = el('button', { class: 'w-btn', type: 'button', text: '返回' });
        cancel.addEventListener('click', () => {
          editing = false;
          render();
        });
        body.append(el('div', { class: 'w-config' }, [el('div', { class: 'w-row' }, [city, locate]), el('div', { class: 'w-row' }, [status, cancel])]));
        return;
      }
      const cache = data.cache;
      if (!cache) {
        body.append(el('div', { class: 'w-empty', text: msg || (loading ? '正在获取天气…' : '暂无天气数据') }));
        if (msg) {
          const retry = el('button', { class: 'w-btn', type: 'button', text: '重试' });
          retry.addEventListener('click', () => load(true));
          body.append(retry);
        }
        return;
      }
      const cur = cache.current || {};
      const [txt, ico] = weatherInfo(cur.weather_code);
      const days = (cache.daily && cache.daily.time ? cache.daily.time : []).slice(0, 4);
      const main = el('div', { class: 'w-weather-main' }, [
        el('span', { class: 'w-weather-ico', text: ico }),
        el('div', {}, [
          el('div', { class: 'w-big', text: `${Math.round(Number(cur.temperature_2m))}°` }),
          el('div', { class: 'w-sub', text: `${data.city || ''} · ${txt}${cur.apparent_temperature != null ? ` · 体感 ${Math.round(Number(cur.apparent_temperature))}°` : ''}` })
        ])
      ]);
      const forecast = el(
        'div',
        { class: 'w-weather-days' },
        days.slice(1, 4).map((t, i) => {
          const idx = i + 1;
          const [, e] = weatherInfo(cache.daily.weather_code ? cache.daily.weather_code[idx] : 0);
          const hi = cache.daily.temperature_2m_max ? Math.round(cache.daily.temperature_2m_max[idx]) : '–';
          const lo = cache.daily.temperature_2m_min ? Math.round(cache.daily.temperature_2m_min[idx]) : '–';
          const label = t === days[0] ? '今天' : '周' + '日一二三四五六'[new Date(t + 'T00:00:00').getDay()];
          return el('div', { class: 'w-fday' }, [el('span', { text: label }), el('span', { text: e }), el('span', { class: 'w-fday-t', text: `${hi}°/${lo}°` })]);
        })
      );
      const foot = el('div', { class: 'w-row w-between' }, [
        el('span', { class: 'w-hint', text: msg || `更新于 ${new Date(cache.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` }),
        el('button', { class: 'w-btn', type: 'button', text: '换城市' })
      ]);
      foot.lastChild.addEventListener('click', () => {
        editing = true;
        render();
      });
      body.append(main, forecast, foot);
    };

    const load = async (force = false) => {
      const data = d();
      const cache = data.cache;
      if (!force && cache && Date.now() - cache.ts < 30 * 60 * 1000) {
        render();
        return;
      }
      loading = true;
      render();
      try {
        const lat = data.lat || 39.9075;
        const lon = data.lon || 116.3972;
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=4`;
        const j = await fetchJSON(url);
        if (!alive) return;
        api.save({ cache: { ts: Date.now(), current: j.current, daily: j.daily } });
        loading = false;
        render();
      } catch {
        loading = false;
        render(cache ? '刷新失败，显示上次数据' : '天气接口暂不可用');
      }
    };

    api.onConfig(() => {
      editing = true;
      render();
    });
    render();
    load();
    api.every(10 * 60 * 1000, () => load(false));
    return () => {
      alive = false;
    };
  }
};

/* =========================================================
 * E4 / E5 / E6 热搜榜（百度 / 头条 可直连；微博 / 知乎 / B站 / 抖音 暂不可用）
 * ========================================================= */

const HOT_SOURCES = {
  baidu: {
    name: '百度',
    available: true,
    async fetch() {
      const j = await fetchJSON('https://top.baidu.com/api/board?platform=wise&tab=realtime');
      const items = (j && j.data && j.data.cards && j.data.cards[0] && j.data.cards[0].content && j.data.cards[0].content[0] && j.data.cards[0].content[0].content) || [];
      return items.filter((x) => x && x.word).slice(0, 20).map((x) => ({ title: x.word, url: x.url || `https://www.baidu.com/s?wd=${encodeURIComponent(x.word)}`, hot: '' }));
    }
  },
  toutiao: {
    name: '头条',
    available: true,
    async fetch() {
      const j = await fetchJSON('https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc');
      return (j && Array.isArray(j.data) ? j.data : []).slice(0, 20).map((x) => ({ title: x.Title, url: x.Url, hot: fmtHot(x.HotValue) }));
    }
  },
  weibo: { name: '微博', available: false, reason: '接口需登录（403）' },
  zhihu: { name: '知乎', available: false, reason: '接口需登录（401）' },
  bilibili: { name: 'B 站', available: false, reason: '接口风控（-352）' },
  douyin: { name: '抖音', available: false, reason: '接口返回空' }
};

const hot = {
  type: 'hot',
  name: '热搜榜',
  icon: '🔥',
  cat: '联网',
  desc: '百度 / 头条热榜，支持自定义订阅与排序（E4 / E5 / E6）',
  w: 2,
  configurable: true,
  clearable: true,
  mount(body, api) {
    let alive = true;
    let editing = false;
    let loading = false;
    let errMsg = '';
    let seq = 0;
    const d = () => api.widget.data || {};
    const subsOf = () => {
      const s = (d().subs || []).filter((id) => HOT_SOURCES[id] && HOT_SOURCES[id].available);
      return s.length ? s : ['baidu', 'toutiao'];
    };
    const curOf = () => {
      const subs = subsOf();
      return subs.includes(d().current) ? d().current : subs[0];
    };

    const load = async (src, force = false) => {
      const cache = (d().cache || {})[src];
      if (!force && cache && Date.now() - cache.ts < 10 * 60 * 1000) {
        render();
        return;
      }
      const mySeq = ++seq;
      loading = true;
      errMsg = '';
      render();
      try {
        const items = await HOT_SOURCES[src].fetch();
        if (!alive || mySeq !== seq) return;
        const nextCache = { ...(d().cache || {}), [src]: { ts: Date.now(), items } };
        api.save({ cache: nextCache });
        loading = false;
        render();
      } catch {
        if (!alive || mySeq !== seq) return;
        loading = false;
        errMsg = cache ? '刷新失败，显示上次结果' : '热搜接口暂不可用';
        render();
      }
    };

    const render = () => {
      if (!alive) return;
      body.textContent = '';
      const data = d();
      const subs = subsOf();
      const cur = curOf();
      if (editing) {
        const list = el('div', { class: 'w-config-list' });
        for (const [id, src] of Object.entries(HOT_SOURCES)) {
          const active = (data.subs || ['baidu', 'toutiao']).includes(id);
          const idx = (data.subs || []).indexOf(id);
          const cb = el('input', { type: 'checkbox', 'aria-label': `订阅 ${src.name}` });
          cb.checked = active && src.available;
          cb.disabled = !src.available;
          cb.addEventListener('change', () => {
            let next = (d().subs || ['baidu', 'toutiao']).slice();
            if (cb.checked && !next.includes(id)) next.push(id);
            if (!cb.checked) next = next.filter((x) => x !== id);
            if (!next.some((x) => HOT_SOURCES[x] && HOT_SOURCES[x].available)) next = ['baidu'];
            api.save({ subs: next, current: next.includes(curOf()) ? curOf() : next[0] });
            render();
          });
          const up = el('button', { class: 'w-btn w-btn-xs', type: 'button', text: '↑', title: '上移', disabled: !active || idx <= 0 || !src.available });
          up.addEventListener('click', () => {
            const next = (d().subs || []).slice();
            const i = next.indexOf(id);
            if (i > 0) [next[i - 1], next[i]] = [next[i], next[i - 1]];
            api.save({ subs: next });
            render();
          });
          const down = el('button', { class: 'w-btn w-btn-xs', type: 'button', text: '↓', title: '下移', disabled: !active || !src.available });
          down.addEventListener('click', () => {
            const next = (d().subs || []).slice();
            const i = next.indexOf(id);
            if (i >= 0 && i < next.length - 1) [next[i + 1], next[i]] = [next[i], next[i + 1]];
            api.save({ subs: next });
            render();
          });
          list.append(
            el('div', { class: 'w-config-item' + (src.available ? '' : ' is-off') }, [
              cb,
              el('span', { class: 'w-config-name', text: src.name }),
              el('span', { class: 'w-hint', text: src.available ? '可订阅' : src.reason || '暂不可用' }),
              up,
              down
            ])
          );
        }
        const done = el('button', { class: 'w-btn w-btn-primary', type: 'button', text: '完成' });
        done.addEventListener('click', () => {
          editing = false;
          render();
        });
        body.append(el('div', { class: 'w-config' }, [el('div', { class: 'w-config-title', text: '我的订阅（可调整顺序）' }), list, el('div', { class: 'w-row' }, [done])]));
        return;
      }

      // 标签页
      const tabs = el('div', { class: 'w-tabs' });
      for (const id of subs) {
        const b = el('button', { class: 'w-tab' + (id === cur ? ' is-active' : ''), type: 'button', text: HOT_SOURCES[id].name, dataset: { source: id } });
        b.addEventListener('click', () => {
          if (curOf() === id) return;
          api.save({ current: id });
          errMsg = '';
          render();
          load(id);
        });
        tabs.append(b);
      }
      const refresh = el('button', { class: 'w-btn w-btn-xs w-refresh', type: 'button', title: '刷新', text: '↻' });
      refresh.addEventListener('click', () => load(curOf(), true));
      tabs.append(refresh);

      // 列表（20 条滚动）
      const cache = (data.cache || {})[cur];
      const list = el('div', { class: 'w-scroll w-hot-list' });
      if (cache && cache.items && cache.items.length) {
        cache.items.slice(0, 20).forEach((it, i) => {
          const row = el('button', { class: 'w-hot-item', type: 'button' }, [
            el('span', { class: 'w-hot-rank' + (i < 3 ? ' is-top' : ''), text: String(i + 1) }),
            el('span', { class: 'w-hot-title', text: it.title }),
            it.hot ? el('span', { class: 'w-hot-val', text: it.hot }) : null
          ]);
          row.title = it.title;
          row.addEventListener('click', (e) => openConfiguredLink(it.url, e.ctrlKey || e.metaKey));
          list.append(row);
        });
      } else {
        list.append(el('div', { class: 'w-empty', text: loading ? '正在获取热榜…' : errMsg || '暂无数据' }));
      }
      body.append(tabs, list);
      if (errMsg && cache) list.append(el('div', { class: 'w-hint', text: errMsg }));
    };

    api.onConfig(() => {
      editing = true;
      render();
    });
    render();
    load(curOf());
    api.every(10 * 60 * 1000, () => {
      if (!editing) load(curOf());
    });
    return () => {
      alive = false;
    };
  }
};

/* =========================================================
 * E11 网速测试（默认 Cloudflare 测速端点，可换自定义地址）
 * ========================================================= */

const speedtest = {
  type: 'speedtest',
  name: '网速测试',
  icon: '⚡',
  cat: '工具',
  desc: '下载测速，默认 Cloudflare 端点，可自定义测速地址（E11）',
  w: 1,
  configurable: true,
  clearable: true,
  mount(body, api) {
    let alive = true;
    let editing = false;
    let running = false;
    const d = () => api.widget.data || {};
    const DEFAULT_URL = 'https://speed.cloudflare.com/__down?bytes=10000000';
    const urlOf = () => d().url || DEFAULT_URL;

    const run = async () => {
      if (running) return;
      running = true;
      render();
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 30000) : 0;
      const t0 = performance.now();
      try {
        const res = await fetch(`${urlOf()}${urlOf().includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const ms = Math.max(1, performance.now() - t0);
        const mbps = (buf.byteLength * 8) / (ms / 1000) / 1e6;
        api.save({ last: { mbps, ms: Math.round(ms), bytes: buf.byteLength, ts: Date.now() } });
      } catch {
        api.save({ last: { ...(d().last || {}), error: true, ts: Date.now() } });
      } finally {
        clearTimeout(timer);
        running = false;
        if (alive) render();
      }
    };

    const render = () => {
      if (!alive) return;
      body.textContent = '';
      const data = d();
      if (editing) {
        const input = inputEl({ value: data.url || '', placeholder: '测速文件地址（留空用默认 Cloudflare）', 'aria-label': '测速地址' });
        const save = el('button', { class: 'w-btn w-btn-primary', type: 'button', text: '保存' });
        save.addEventListener('click', () => {
          const v = input.value.trim();
          api.save({ url: v && /^https?:\/\//i.test(v) ? v : '' });
          editing = false;
          render();
        });
        const back = el('button', { class: 'w-btn', type: 'button', text: '返回' });
        back.addEventListener('click', () => {
          editing = false;
          render();
        });
        body.append(el('div', { class: 'w-config' }, [input, el('div', { class: 'w-row' }, [save, back])]));
        return;
      }
      const last = data.last;
      let value = '—';
      let sub = '点击开始测速';
      if (running) {
        value = '…';
        sub = '测速中（约 10MB）';
      } else if (last && last.error) {
        sub = '测速失败，请检查网络或换测速地址';
      } else if (last && last.mbps != null) {
        value = last.mbps >= 100 ? String(Math.round(last.mbps)) : last.mbps.toFixed(1);
        sub = `Mbps · ${(last.bytes / 1048576).toFixed(1)}MB / ${(last.ms / 1000).toFixed(1)}s`;
      }
      const btn = el('button', { class: 'w-btn w-btn-primary', type: 'button', text: running ? '测速中…' : '开始测速', disabled: running });
      btn.addEventListener('click', run);
      const cfg = el('button', { class: 'w-btn w-btn-xs w-abs-tr', type: 'button', title: '测速地址', text: '⚙' });
      cfg.addEventListener('click', () => {
        editing = true;
        render();
      });
      body.append(el('div', { class: 'w-speed' }, [cfg, el('div', { class: 'w-big', text: value }), el('div', { class: 'w-sub', text: sub }), btn]));
    };

    api.onConfig(() => {
      editing = true;
      render();
    });
    render();
    return () => {
      alive = false;
    };
  }
};

/* =========================================================
 * E23 汇率换算（open.er-api.com，每日更新，缓存 12 小时）
 * ========================================================= */

const fx = {
  type: 'fx',
  name: '汇率换算',
  icon: '💱',
  cat: '联网',
  desc: '实时汇率换算，结果按天缓存，失败显示上次值（E23）',
  w: 2,
  configurable: false,
  clearable: true,
  mount(body, api) {
    let alive = true;
    let editing = false;
    let loading = false;
    const d = () => api.widget.data || {};
    const ensure = () => {
      const data = d();
      if (!data.from || !data.to) api.save({ from: 'CNY', to: 'USD', amount: 1, ...data });
    };
    ensure();

    const load = async (force = false) => {
      const data = d();
      const fresh = data.rates && data.ts && Date.now() - data.ts < 12 * 3600 * 1000;
      if (!force && fresh) {
        render();
        return;
      }
      loading = true;
      render();
      try {
        const j = await fetchJSON('https://open.er-api.com/v6/latest/CNY');
        if (!alive) return;
        if (!j || !j.rates) throw new Error('bad');
        api.save({ rates: j.rates, ts: Date.now(), date: j.time_last_update_utc || '' });
        loading = false;
        render();
      } catch {
        loading = false;
        if (alive) render('汇率接口暂不可用' + (data.rates ? '，显示上次缓存' : ''));
      }
    };

    const render = (msg) => {
      if (!alive) return;
      body.textContent = '';
      const data = d();
      if (editing) {
        // 编辑：金额 + 币种
        const amt = inputEl({ type: 'number', value: String(data.amount != null ? data.amount : 1), 'aria-label': '金额' });
        amt.classList.add('w-input-num');
        const from = selectEl(CURRENCIES.map(([c, n]) => [c, `${c} ${n}`]), data.from || 'CNY', { 'aria-label': '源币种' });
        const to = selectEl(CURRENCIES.map(([c, n]) => [c, `${c} ${n}`]), data.to || 'USD', { 'aria-label': '目标币种' });
        const save = el('button', { class: 'w-btn w-btn-primary', type: 'button', text: '完成' });
        save.addEventListener('click', () => {
          const n = Number(amt.value);
          api.save({ amount: Number.isFinite(n) ? n : 1, from: from.value, to: to.value });
          editing = false;
          render();
        });
        body.append(el('div', { class: 'w-config' }, [el('div', { class: 'w-row' }, [amt, from, to]), el('div', { class: 'w-row' }, [save])]));
        return;
      }
      const from = data.from || 'CNY';
      const to = data.to || 'USD';
      const amt = Number(data.amount != null ? data.amount : 1) || 0;
      const rates = data.rates;
      let result = '—';
      let rateLine = msg || (loading ? '正在获取汇率…' : '暂无汇率');
      if (rates && rates[from] && rates[to]) {
        const rate = rates[to] / rates[from];
        result = formatNumber(amt * rate, 6);
        rateLine = `1 ${from} = ${formatNumber(rate, 6)} ${to}${data.ts ? ` · ${new Date(data.ts).toLocaleDateString('zh-CN')} 缓存` : ''}`;
      } else if (rates && rates[to]) {
        rateLine = '不支持该币种';
      }
      const edit = el('button', { class: 'w-btn w-btn-xs w-abs-tr', type: 'button', title: '修改金额 / 币种', text: '⚙' });
      edit.addEventListener('click', () => {
        editing = true;
        render();
      });
      const refresh = el('button', { class: 'w-btn w-btn-xs', type: 'button', title: '刷新汇率', text: '↻' });
      refresh.addEventListener('click', () => load(true));
      body.append(
        el('div', { class: 'w-fx' }, [
          edit,
          el('div', { class: 'w-big', text: `${result}` }),
          el('div', { class: 'w-sub', text: `${formatNumber(amt, 8)} ${from} = ${result} ${to}` }),
          el('div', { class: 'w-row w-between' }, [el('span', { class: 'w-hint', text: rateLine }), refresh])
        ])
      );
    };

    api.onConfig(() => {
      editing = true;
      render();
    });
    render();
    load();
    return () => {
      alive = false;
    };
  }
};

/* =========================================================
 * E24 翻译组件（左右同步对照：MyMemory 自动出译文）
 * ========================================================= */

const translate = {
  type: 'translate',
  name: '翻译',
  icon: '🌐',
  cat: '联网',
  desc: '左右同步对照翻译：输入即译、自动检测语言，支持交换、复制与网页翻译（E24）',
  w: 2,
  configurable: false,
  clearable: true,
  mount(body, api) {
    let alive = true;
    let seq = 0;
    let timer = 0;
    let statusTimer = 0;
    let detectedFrom = '';
    let currentResult = '';
    const d = () => api.widget.data || {};
    const data = d();

    const langName = (code) => {
      const hit = LANGS.find((x) => x[0] === code);
      return hit ? hit[1] : code || '';
    };
    let fromVal = data.from || 'auto';
    const toVal = LANGS.some((x) => x[0] === data.to) ? data.to : 'zh-CN';

    const fromSel = selectEl([['auto', '自动检测'], ...LANGS], fromVal, {
      class: 'w-select w-tr-from',
      'aria-label': '源语言'
    });
    const toSel = selectEl(LANGS, toVal, { class: 'w-select w-tr-to', 'aria-label': '目标语言' });
    const swapBtn = el('button', {
      class: 'w-tr-swap',
      type: 'button',
      title: '交换语言',
      'aria-label': '交换语言',
      html: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4 3 8l4 4"></path><path d="M3 8h14"></path><path d="m17 20 4-4-4-4"></path><path d="M21 16H7"></path></svg>'
    });

    const ta = el('textarea', {
      class: 'w-tr-text',
      placeholder: '输入或粘贴文字，右侧实时显示译文…',
      'aria-label': '原文',
      spellcheck: 'false'
    });
    ta.value = data.text || '';
    const count = el('span', { class: 'w-tr-count' });
    const result = el('div', { class: 'w-tr-result is-placeholder', 'aria-live': 'polite', text: '译文会在这里同步显示' });
    const status = el('span', { class: 'w-tr-status', 'aria-live': 'polite' });
    const copyBtn = el('button', { class: 'w-tr-copy', type: 'button', text: '复制', title: '复制译文', disabled: true });
    const clearBtn = el('button', { class: 'w-btn w-btn-xs', type: 'button', text: '清空', title: '清空原文与译文' });
    const openBtn = el('button', { class: 'w-btn w-btn-xs', type: 'button', text: '网页翻译', title: '在浏览器中打开网页翻译' });

    const setResult = (text, { placeholder = false, error = false } = {}) => {
      result.classList.toggle('is-placeholder', placeholder);
      result.classList.toggle('is-error', error);
      result.textContent = text;
      currentResult = placeholder || error ? '' : text;
      copyBtn.disabled = !currentResult;
    };

    const updateCount = () => {
      const n = ta.value.length;
      count.textContent = n ? `${n} 字` : '';
    };

    const setStatus = (text, tone = '') => {
      if (statusTimer) clearTimeout(statusTimer);
      status.textContent = text;
      status.classList.toggle('is-busy', tone === 'busy');
      if (tone === 'ok') {
        statusTimer = setTimeout(() => {
          if (status.textContent === text) status.textContent = '';
        }, 1800);
      }
    };

    const runTranslate = async () => {
      const text = ta.value.trim();
      const mySeq = ++seq;
      if (!text) {
        setResult('译文会在这里同步显示', { placeholder: true });
        setStatus('');
        return;
      }
      setStatus('翻译中…', 'busy');
      const r = await translateText(text, {
        to: toSel.value,
        from: fromVal === 'auto' ? '' : fromVal,
        source: 'mymemory'
      });
      if (!alive || mySeq !== seq) return;
      if (r.ok) {
        detectedFrom = r.from || '';
        setResult(r.text || '');
        setStatus(`${langName(r.from)} → ${langName(r.to)}`, 'ok');
      } else {
        setResult(`翻译失败：${r.error || '服务暂不可用'}\n可点击右上角「网页翻译」继续`, { error: true });
        setStatus('');
      }
    };

    const schedule = () => {
      if (timer) clearTimeout(timer);
      const text = ta.value.trim();
      if (!text) {
        seq += 1;
        setResult('译文会在这里同步显示', { placeholder: true });
        setStatus('');
        return;
      }
      setStatus('输入中…', 'busy');
      timer = setTimeout(() => {
        timer = 0;
        runTranslate();
      }, 650);
    };

    const persist = () => api.save({ text: ta.value, from: fromVal, to: toSel.value });

    ta.addEventListener('input', () => {
      updateCount();
      schedule();
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (timer) clearTimeout(timer);
        runTranslate();
      }
    });
    ta.addEventListener('blur', persist);

    fromSel.addEventListener('change', () => {
      fromVal = fromSel.value;
      persist();
      if (ta.value.trim()) runTranslate();
    });
    toSel.addEventListener('change', () => {
      persist();
      if (ta.value.trim()) runTranslate();
    });

    swapBtn.addEventListener('click', () => {
      const sourceCode = fromVal === 'auto' ? detectedFrom || detectFrom(ta.value, toSel.value) : fromVal;
      const oldTo = toSel.value;
      if (currentResult) {
        ta.value = currentResult;
        setResult('译文会在这里同步显示', { placeholder: true });
      }
      fromVal = oldTo;
      fromSel.value = oldTo;
      let nextTarget = LANGS.some((x) => x[0] === sourceCode) ? sourceCode : 'en';
      if (nextTarget === oldTo) nextTarget = oldTo === 'zh-CN' ? 'en' : 'zh-CN';
      toSel.value = nextTarget;
      detectedFrom = '';
      updateCount();
      persist();
      if (ta.value.trim()) runTranslate();
      ta.focus();
    });

    copyBtn.addEventListener('click', async () => {
      if (!currentResult) return;
      try {
        await navigator.clipboard.writeText(currentResult);
        api.toast('译文已复制');
      } catch {
        api.toast('复制失败，请手动选择译文复制', 'error');
      }
    });

    clearBtn.addEventListener('click', () => {
      if (timer) clearTimeout(timer);
      seq += 1;
      ta.value = '';
      detectedFrom = '';
      updateCount();
      setResult('译文会在这里同步显示', { placeholder: true });
      setStatus('');
      api.save({ text: '' });
      ta.focus();
    });

    openBtn.addEventListener('click', (e) => {
      const text = ta.value.trim();
      openConfiguredLink(text ? translatePageUrl(text, 'bing') : 'https://www.bing.com/translator', e.ctrlKey || e.metaKey);
    });

    const bar = el('div', { class: 'w-tr-bar' }, [
      el('div', { class: 'w-tr-langs' }, [fromSel, swapBtn, toSel]),
      el('div', { class: 'w-tr-actions' }, [status, clearBtn, openBtn])
    ]);
    const leftPane = el('div', { class: 'w-tr-pane' }, [
      el('div', { class: 'w-tr-pane-head' }, [el('span', { text: '原文' }), count]),
      ta
    ]);
    const rightPane = el('div', { class: 'w-tr-pane w-tr-pane-out' }, [
      el('div', { class: 'w-tr-pane-head' }, [el('span', { text: '译文' }), copyBtn]),
      result
    ]);
    const panes = el('div', { class: 'w-tr-panes' }, [leftPane, rightPane]);
    body.append(el('div', { class: 'w-tr' }, [bar, panes]));
    updateCount();

    return () => {
      alive = false;
      seq += 1;
      if (timer) clearTimeout(timer);
      if (statusTimer) clearTimeout(statusTimer);
    };
  }
};

/* =========================================================
 * E35 / E36 股市自选 + 持仓（东方财富公开行情；图片导入持仓为辅助录入）
 * ========================================================= */

function compressImage(file, maxSide = 720) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('不是有效图片'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.72));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const DEFAULT_STOCK_CODES = ['sh000001', 'sz399001', 'sh600519'];

const stock = {
  type: 'stock',
  name: '股市自选',
  icon: '📈',
  cat: '联网',
  desc: '指数与自选股行情、持仓盈亏；支持上传持仓截图对照手动录入（E35 / E36）',
  w: 2,
  configurable: true,
  clearable: true,
  mount(body, api) {
    let alive = true;
    let editing = false;
    let loading = false;
    let errMsg = '';
    const d = () => api.widget.data || {};
    if (!Array.isArray(d().codes)) api.save({ codes: DEFAULT_STOCK_CODES.slice(), holdings: [], screenshot: '', cache: { ts: 0, quotes: {} } });
    const codesOf = () => (Array.isArray(d().codes) && d().codes.length ? d().codes : DEFAULT_STOCK_CODES);
    const holdingsOf = () => (Array.isArray(d().holdings) ? d().holdings : []);

    const load = async (force = false) => {
      const data = d();
      const cache = data.cache || { ts: 0, quotes: {} };
      if (!force && cache.ts && Date.now() - cache.ts < 5 * 60 * 1000) {
        render();
        return;
      }
      const secids = codesOf().map(secidOf).filter(Boolean);
      if (!secids.length) {
        render('请先填写自选代码');
        return;
      }
      loading = true;
      errMsg = '';
      render();
      try {
        const url = `https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=${secids.join(',')}&fields=f2,f3,f4,f12,f14`;
        const j = await fetchJSON(url);
        if (!alive) return;
        const diff = (j && j.data && j.data.diff) || [];
        const quotes = { ...cache.quotes };
        for (const q of diff) {
          const key = `${q.f12}`;
          quotes[key] = { code: q.f12, name: q.f14, price: Number(q.f2), pct: Number(q.f3), change: Number(q.f4) };
        }
        api.save({ cache: { ts: Date.now(), quotes } });
        loading = false;
        render();
      } catch {
        if (!alive) return;
        loading = false;
        errMsg = cache.ts ? '行情刷新失败，显示上次缓存' : '行情接口暂不可用';
        render();
      }
    };

    const render = (msg) => {
      if (!alive) return;
      body.textContent = '';
      const data = d();
      if (editing) {
        const codes = inputEl({ value: codesOf().join(' '), placeholder: '代码空格分隔，如 sh000001 sz399001 600519', 'aria-label': '自选代码' });
        const hold = el('textarea', { class: 'w-textarea', rows: '2', placeholder: '持仓（每行：代码 数量 成本价），如 600519 100 1500', 'aria-label': '持仓' });
        hold.value = holdingsOf().map((h) => `${secidOf(h.code) || h.code} ${h.shares} ${h.cost}`.replace(/^(?:1|0)\.(\d{6})/, '$1')).join('\n');
        const status = el('span', { class: 'w-hint', text: '' });
        const shotWrap = el('div', { class: 'w-shot' });
        const paintShot = () => {
          shotWrap.textContent = '';
          const shot = d().screenshot;
          if (shot) {
            shotWrap.append(el('img', { class: 'w-shot-img', src: shot, alt: '持仓截图' }));
          }
        };
        paintShot();
        const file = el('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', 'aria-label': '上传持仓截图' });
        const pick = el('button', { class: 'w-btn', type: 'button', text: data.screenshot ? '更换截图' : '上传持仓截图（辅助录入）' });
        pick.addEventListener('click', () => file.click());
        file.addEventListener('change', async () => {
          const f = file.files && file.files[0];
          if (!f) return;
          status.textContent = '处理截图…';
          try {
            const img = await compressImage(f);
            api.save({ screenshot: img });
            paintShot();
            status.textContent = '截图已保存（仅作对照，请按截图手动填写下方持仓）';
          } catch {
            status.textContent = '图片处理失败';
          }
        });
        const clearShot = el('button', { class: 'w-btn', type: 'button', text: '移除截图' });
        clearShot.addEventListener('click', () => {
          api.save({ screenshot: '' });
          paintShot();
        });
        const save = el('button', { class: 'w-btn w-btn-primary', type: 'button', text: '保存' });
        save.addEventListener('click', () => {
          const list = String(codes.value || '')
            .split(/[\s,，]+/)
            .map((c) => secidOf(c))
            .filter(Boolean);
          const nextCodes = [...new Set(list)].slice(0, 12);
          api.save({ codes: nextCodes.length ? nextCodes : DEFAULT_STOCK_CODES.slice(), holdings: [] });
          // 持仓单独写入，避免和自选一起覆盖
          const parsed = [];
          for (const line of String(hold.value || '').split(/\n+/)) {
            const parts = line.trim().split(/[\s,，]+/).filter(Boolean);
            if (parts.length < 3) continue;
            const shares = Number(parts[1]);
            const cost = Number(parts[2]);
            const sec = secidOf(parts[0]);
            if (!sec || !Number.isFinite(shares) || !Number.isFinite(cost) || shares <= 0 || cost <= 0) continue;
            parsed.push({ code: sec, shares, cost });
          }
          api.save({ holdings: parsed });
          editing = false;
          render();
          load(true);
        });
        const cancel = el('button', { class: 'w-btn', type: 'button', text: '返回' });
        cancel.addEventListener('click', () => {
          editing = false;
          render();
        });
        body.append(
          el('div', { class: 'w-config w-stock-cfg' }, [
            el('div', { class: 'w-hint', text: '自选代码（sh/sz 前缀可省略，如 600519、sz300750）' }),
            codes,
            el('div', { class: 'w-row' }, [pick, clearShot, file]),
            shotWrap,
            el('div', { class: 'w-hint', text: '持仓（每行：代码 数量 成本价；可对照上方截图手动填写，本地不做 OCR 识别）' }),
            hold,
            el('div', { class: 'w-row w-between' }, [status, el('div', { class: 'w-row w-gap-sm' }, [save, cancel])])
          ])
        );
        return;
      }
      const cache = data.cache || { quotes: {} };
      const holdings = holdingsOf();
      const rows = el('div', { class: 'w-scroll w-stock-list' });
      let totalPnl = 0;
      let totalCost = 0;
      let hasQuote = false;
      for (const code of codesOf()) {
        const sec = secidOf(code);
        const plain = codeOfSecid(sec);
        const q = cache.quotes && cache.quotes[plain];
        const pct = q && Number.isFinite(q.pct) ? q.pct : 0;
        const price = q && Number.isFinite(q.price) ? q.price : null;
        rows.append(
          el('div', { class: 'w-stock-row' }, [
            el('span', { class: 'w-stock-name', text: q ? q.name : plain }),
            el('span', { class: 'w-stock-price', text: price != null ? formatNumber(price, 6) : '—' }),
            el('span', { class: `w-stock-pct ${pct >= 0 ? 'is-up' : 'is-down'}`, text: q && Number.isFinite(q.pct) ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` : '—' })
          ])
        );
      }
      for (const h of holdings) {
        const q = cache.quotes && cache.quotes[h.code];
        if (!q || !Number.isFinite(q.price)) continue;
        hasQuote = true;
        totalCost += h.shares * h.cost;
        totalPnl += h.shares * (q.price - h.cost);
      }
      const pnlText = hasQuote ? `持仓浮盈 ${totalPnl >= 0 ? '+' : ''}${formatNumber(totalPnl, 6)}${totalCost ? `（${((totalPnl / totalCost) * 100).toFixed(2)}%）` : ''}` : holdings.length ? '持仓行情加载中…' : '';
      const foot = el('div', { class: 'w-row w-between' }, [
        el('span', { class: 'w-hint' + (hasQuote ? (totalPnl >= 0 ? ' is-up' : ' is-down') : ''), text: msg || errMsg || pnlText || (loading ? '行情加载中…' : cache.ts ? `更新 ${new Date(cache.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : '') }),
        el('button', { class: 'w-btn w-btn-xs', type: 'button', title: '刷新行情', text: '↻' })
      ]);
      foot.lastChild.addEventListener('click', () => load(true));
      body.append(rows, foot);
    };

    api.onConfig(() => {
      editing = true;
      render();
    });
    render();
    load();
    api.every(5 * 60 * 1000, () => {
      if (!editing) load(true);
    });
    return () => {
      alive = false;
    };
  }
};

export const NET_WIDGETS = { weather, hot, speedtest, fx, translate, stock };