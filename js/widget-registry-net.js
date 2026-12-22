/**
 * widget-net.js —— 联网类小组件：天气 / 热搜榜 / 网速测试 / 汇率 / 翻译 / 股市
 * 全部为「能直连的接口 + 失败退路」：请求失败时展示缓存或明确错误，不阻塞其它组件。
 */

import { el } from './ui.js';
import { openUrl } from './platform.js';
import * as store from './store.js';
import { weatherInfo, formatNumber, CURRENCIES, secidOf, codeOfSecid, parseHoldings } from './widget-lib.js';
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

const WIND_DIRS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];

function windDirText(deg) {
  const v = Number(deg);
  if (!Number.isFinite(v)) return '';
  return `${WIND_DIRS[Math.round((((v % 360) + 360) % 360) / 45) % 8]}风`;
}

const weather = {
  type: 'weather',
  name: '天气',
  icon: '🌤️',
  cat: '联网',
  desc: '当前天气与未来预报 · 点标题看 24 小时逐时、7 天趋势与湿度风力等详情（Open-Meteo 免密钥）',
  w: 2,
  configurable: true,
  clearable: true,
  mount(body, api) {
    let alive = true;
    let editing = false;
    let loading = false;
    const inModal = !!(api.tile && api.tile.classList && api.tile.classList.contains('widget-modal'));
    const d = () => api.widget.data || {};
    if (!d().lat) api.save({ city: '北京', lat: 39.9075, lon: 116.3972 });

    const startEdit = () => {
      editing = true;
      render();
    };

    /** 弹窗详情：左侧当前 + 指标 + 24 小时，右侧 7 天趋势 */
    const renderWide = (cache, data, msg) => {
      const cur = cache.current || {};
      const daily = cache.daily || {};
      const hourly = cache.hourly || {};
      const [txt, ico] = weatherInfo(cur.weather_code);
      const cityName = data.city || '当前位置';
      const hi = daily.temperature_2m_max ? Math.round(Number(daily.temperature_2m_max[0])) : null;
      const lo = daily.temperature_2m_min ? Math.round(Number(daily.temperature_2m_min[0])) : null;

      const hero = el('div', { class: 'wx-hero' }, [
        el('span', { class: 'wx-hero-ico', text: ico }),
        el('div', { class: 'wx-hero-body' }, [
          el('div', { class: 'wx-hero-temp', text: `${Math.round(Number(cur.temperature_2m))}°` }),
          el('div', { class: 'wx-hero-meta', text: `${cityName} · ${txt}` }),
          el('div', { class: 'wx-hero-meta', text: cur.apparent_temperature != null ? `体感 ${Math.round(Number(cur.apparent_temperature))}°` : '' })
        ]),
        el('div', { class: 'wx-hero-range' }, [
          el('div', { text: hi != null ? `最高 ${hi}°` : '' }),
          el('div', { text: lo != null ? `最低 ${lo}°` : '' }),
          el('div', { class: 'wx-hero-upd', text: cache.ts ? `更新 ${new Date(cache.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : '' })
        ])
      ]);

      const metric = (k, v) => el('div', { class: 'wx-metric' }, [el('div', { class: 'wx-metric-k', text: k }), el('div', { class: 'wx-metric-v', text: v || '—' })]);
      const sunrise = daily.sunrise && daily.sunrise[0] ? String(daily.sunrise[0]).slice(11, 16) : '';
      const sunset = daily.sunset && daily.sunset[0] ? String(daily.sunset[0]).slice(11, 16) : '';
      const metrics = el('div', { class: 'wx-metrics' }, [
        metric('湿度', cur.relative_humidity_2m != null ? `${Math.round(Number(cur.relative_humidity_2m))}%` : ''),
        metric('风', cur.wind_speed_10m != null ? `${Math.round(Number(cur.wind_speed_10m))} km/h ${windDirText(cur.wind_direction_10m)}` : ''),
        metric('气压', cur.pressure_msl != null ? `${Math.round(Number(cur.pressure_msl))} hPa` : ''),
        metric('降水概率', daily.precipitation_probability_max && daily.precipitation_probability_max[0] != null ? `${Math.round(Number(daily.precipitation_probability_max[0]))}%` : ''),
        metric('紫外线', daily.uv_index_max && daily.uv_index_max[0] != null ? `${Number(daily.uv_index_max[0]).toFixed(1)}` : ''),
        metric('日出 / 日落', sunrise && sunset ? `${sunrise} / ${sunset}` : '')
      ]);

      // 24 小时逐时：从「当前小时」往后取 24 条
      const hTime = Array.isArray(hourly.time) ? hourly.time : [];
      const hTemp = Array.isArray(hourly.temperature_2m) ? hourly.temperature_2m : [];
      const hPop = Array.isArray(hourly.precipitation_probability) ? hourly.precipitation_probability : [];
      const hCode = Array.isArray(hourly.weather_code) ? hourly.weather_code : [];
      const nowISO = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}T${String(new Date().getHours()).padStart(2, '0')}`;
      let start = hTime.findIndex((t) => String(t).slice(0, 13) >= nowISO);
      if (start < 0) start = 0;
      const hourCells = [];
      for (let i = start; i < Math.min(start + 24, hTime.length); i += 1) {
        const [, hIco] = weatherInfo(hCode[i]);
        const pop = hPop[i] != null ? Math.round(Number(hPop[i])) : null;
        hourCells.push(
          el('div', { class: 'wx-hour' + (i === start ? ' is-now' : '') }, [
            el('span', { class: 'wx-hour-time', text: i === start ? '现在' : `${String(hTime[i]).slice(11, 13)}时` }),
            el('span', { class: 'wx-hour-ico', text: hIco }),
            el('span', { class: 'wx-hour-t', text: hTemp[i] != null ? `${Math.round(Number(hTemp[i]))}°` : '–' }),
            el('span', { class: 'wx-hour-p', text: pop != null && pop > 0 ? `${pop}%` : '' })
          ])
        );
      }
      const hoursWrap = el('div', { class: 'wx-block wx-block-hours' }, [
        el('div', { class: 'wx-cap', text: '未来 24 小时' }),
        hourCells.length ? el('div', { class: 'wx-hours' }, hourCells) : el('div', { class: 'wx-empty-mini', text: '暂无逐时数据' })
      ]);

      // 7 天：温度条按本周最低/最高归一
      const dTime = Array.isArray(daily.time) ? daily.time : [];
      const dHi = Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max : [];
      const dLo = Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min : [];
      const dCode = Array.isArray(daily.weather_code) ? daily.weather_code : [];
      const dPop = Array.isArray(daily.precipitation_probability_max) ? daily.precipitation_probability_max : [];
      const spanMax = Math.max(...dHi.slice(0, 7).map(Number).filter(Number.isFinite));
      const spanMin = Math.min(...dLo.slice(0, 7).map(Number).filter(Number.isFinite));
      const span = Number.isFinite(spanMax) && Number.isFinite(spanMin) && spanMax > spanMin ? spanMax - spanMin : 1;
      const dayRows = dTime.slice(0, 7).map((t, i) => {
        const [, e] = weatherInfo(dCode[i]);
        const h = Number(dHi[i]);
        const l = Number(dLo[i]);
        const pop = dPop[i] != null ? Math.round(Number(dPop[i])) : null;
        const left = Number.isFinite(l) ? ((l - spanMin) / span) * 100 : 0;
        const width = Number.isFinite(h) && Number.isFinite(l) ? Math.max(((h - l) / span) * 100, 6) : 6;
        const label = i === 0 ? '今天' : '周' + '日一二三四五六'[new Date(`${t}T00:00:00`).getDay()];
        const md = String(t).slice(5).replace('-', '/');
        return el('div', { class: 'wx-day' + (i === 0 ? ' is-today' : '') }, [
          el('span', { class: 'wx-day-name' }, [el('b', { text: label }), el('small', { text: md })]),
          el('span', { class: 'wx-day-ico', text: e }),
          el('span', { class: 'wx-day-pop', text: pop != null && pop > 0 ? `${pop}%` : '' }),
          el('span', { class: 'wx-bar' }, [el('i', { class: 'wx-bar-fill', style: `left:${left.toFixed(1)}%;width:${width.toFixed(1)}%` })]),
          el('span', { class: 'wx-day-temp', text: Number.isFinite(h) && Number.isFinite(l) ? `${Math.round(h)}° / ${Math.round(l)}°` : '–' })
        ]);
      });
      const rainy = dPop.slice(0, 7).filter((p) => Number(p) > 0).length;
      const sumTxt = Number.isFinite(spanMax) && Number.isFinite(spanMin) ? `一周 ${Math.round(spanMin)}° ~ ${Math.round(spanMax)}°${rainy ? ` · ${rainy} 天有降水` : ' · 无明显降水'}` : '';
      const weekWrap = el('div', { class: 'wx-block wx-block-grow' }, [
        el('div', { class: 'wx-cap', text: '未来 7 天' }),
        dayRows.length ? el('div', { class: 'wx-week' }, dayRows) : el('div', { class: 'wx-empty-mini', text: '暂无预报数据' }),
        sumTxt ? el('div', { class: 'wx-week-sum', text: sumTxt }) : null
      ]);

      const foot = el('div', { class: 'w-row w-between wx-foot' }, [
        el('span', { class: 'w-hint', text: msg || (loading ? '刷新中…' : '数据来源 Open-Meteo') }),
        (() => {
          const b = el('button', { class: 'w-btn', type: 'button', text: '换城市' });
          b.addEventListener('click', startEdit);
          return b;
        })()
      ]);

      body.append(el('div', { class: 'wx-wide' }, [el('div', { class: 'wx-col' }, [hero, metrics, hoursWrap]), el('div', { class: 'wx-col' }, [weekWrap])]), foot);
    };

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
      if (inModal) {
        renderWide(cache, data, msg);
        return;
      }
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
        const cur = 'temperature_2m,apparent_temperature,weather_code,relative_humidity_2m,wind_speed_10m,wind_direction_10m,pressure_msl,precipitation';
        const hourly = 'temperature_2m,precipitation_probability,weather_code';
        const daily = 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max';
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=${cur}&hourly=${hourly}&daily=${daily}&timezone=auto&forecast_days=7`;
        const j = await fetchJSON(url);
        if (!alive) return;
        api.save({ cache: { ts: Date.now(), current: j.current, daily: j.daily, hourly: j.hourly } });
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
      body.append(el('div', { class: 'w-speed' }, [el('div', { class: 'w-big', text: value }), el('div', { class: 'w-sub', text: sub }), btn]));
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
  configurable: true,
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
      const refresh = el('button', { class: 'w-btn w-btn-xs', type: 'button', title: '刷新汇率', text: '↻' });
      refresh.addEventListener('click', () => load(true));
      body.append(
        el('div', { class: 'w-fx' }, [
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

    let persistTimer = 0;
    const persist = () => api.save({ text: ta.value, from: fromVal, to: toSel.value });

    ta.addEventListener('input', () => {
      updateCount();
      schedule();
      if (persistTimer) clearTimeout(persistTimer);
      persistTimer = setTimeout(() => {
        persistTimer = 0;
        persist();
      }, 450);
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (timer) clearTimeout(timer);
        runTranslate();
      }
    });
    ta.addEventListener('blur', () => {
      if (persistTimer) {
        clearTimeout(persistTimer);
        persistTimer = 0;
      }
      persist();
    });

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
      if (persistTimer) clearTimeout(persistTimer);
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
        hold.value = holdingsOf().map((h) => `${codeOfSecid(secidOf(h.code)) || h.code} ${h.shares} ${h.cost}`).join('\n');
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
          // 持仓统一保存为 6 位代码，与行情缓存 quotes 的键保持一致
          api.save({
            codes: nextCodes.length ? nextCodes : DEFAULT_STOCK_CODES.slice(),
            holdings: parseHoldings(hold.value)
          });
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
        const hasPct = q && Number.isFinite(q.pct);
        rows.append(
          el('div', { class: 'w-stock-row' }, [
            el('span', { class: 'w-stock-name', text: q ? q.name : plain }),
            el('span', { class: 'w-stock-price', text: price != null ? formatNumber(price, 6) : '—' }),
            el('span', { class: `w-stock-pct${hasPct ? (pct >= 0 ? ' is-up' : ' is-down') : ''}`, text: hasPct ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` : '—' })
          ])
        );
      }
      for (const h of holdings) {
        const plain = codeOfSecid(secidOf(h.code)) || h.code;
        const q = cache.quotes && (cache.quotes[h.code] || cache.quotes[plain]);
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

/* =========================================================
 * USDT 实时价格（OKX 场外 C2C 最优价 + OKX 现货 USDT/USD + 银行汇率；CoinGecko 兜底）
 * ========================================================= */

const USDT_LIVE = new Map(); // 组件 id → 最近一次行情（内存缓存，避免轮询把配置写爆）
const USDT_HIST = new Map(); // 组件 id → 本次会话的价格轨迹（画走势用）
const USDT_HIST_MAX = 60;
const USDT_SAVE_GAP = 5 * 60 * 1000;
const USDT_OPEN_URL = 'https://www.okx.com/zh-hans/p2p-markets/cny/buy-usdt';

function okxC2cUrl(side) {
  return `https://www.okx.com/v3/c2c/tradingOrders/books?quoteCurrency=cny&baseCurrency=usdt&side=${side}&paymentMethod=all&userType=all&showTrade=false&showFollow=false&showAlreadyTraded=false&isAbleFilter=false`;
}

/** 从场外广告里取最优价：只看前 8 条，避开异常挂单 */
function bestAdPrice(list, mode) {
  const vals = (Array.isArray(list) ? list : [])
    .slice(0, 8)
    .map((a) => Number(a && a.price))
    .filter((v) => Number.isFinite(v) && v > 0);
  if (!vals.length) return null;
  return mode === 'max' ? Math.max(...vals) : Math.min(...vals);
}

/* 多源竞速：每个源单独超时，整体按优先级取第一个成功的，慢源不拖住快源 */
const USDT_SRC_TIMEOUT = 2600;

async function pickFirst(candidates) {
  const settled = await Promise.allSettled(candidates.map((fn) => fn()));
  for (const r of settled) {
    if (r.status === 'fulfilled' && r.value) return r.value;
  }
  return null;
}

/** 场外人民币最优价（OKX C2C；okx.com 在部分网络需要代理） */
async function fetchOtcCny() {
  const [sellRes, buyRes] = await Promise.allSettled([
    fetchJSON(okxC2cUrl('sell'), { timeout: 3600 }),
    fetchJSON(okxC2cUrl('buy'), { timeout: 3600 })
  ]);
  const sell = sellRes.status === 'fulfilled' ? sellRes.value : null;
  const buy = buyRes.status === 'fulfilled' ? buyRes.value : null;
  const otcBuy = bestAdPrice(sell && sell.data && sell.data.sell, 'min');
  const otcSell = bestAdPrice(buy && buy.data && buy.data.buy, 'max');
  if (otcBuy == null && otcSell == null) return null;
  return { otcBuy, otcSell };
}

/** USDT 美元现货：OKX 现货 → CoinGecko → CoinLore（后两者国内可直连） */
async function fetchUsdSpot() {
  return pickFirst([
    async () => {
      const s = await fetchJSON('https://www.okx.com/api/v5/market/ticker?instId=USDT-USD', { timeout: USDT_SRC_TIMEOUT });
      const t = (s && s.data && s.data[0]) || null;
      const last = Number(t && t.last);
      const open = Number(t && t.open24h);
      if (!(last > 0)) throw new Error('bad');
      return { spot: last, spotChg: open > 0 ? (last / open - 1) * 100 : null, spotSrc: 'okx' };
    },
    async () => {
      const j = await fetchJSON('https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=tether&price_change_percentage=24h', { timeout: USDT_SRC_TIMEOUT });
      const row = Array.isArray(j) ? j[0] : null;
      const p = Number(row && row.current_price);
      if (!(p > 0)) throw new Error('bad');
      const chg = Number(row.price_change_percentage_24h);
      return { spot: p, spotChg: Number.isFinite(chg) ? chg : null, spotSrc: 'coingecko' };
    },
    async () => {
      const j = await fetchJSON('https://api.coinlore.net/api/ticker/?id=518', { timeout: 3200 });
      const row = Array.isArray(j) ? j[0] : null;
      const p = Number(row && row.price_usd);
      if (!(p > 0)) throw new Error('bad');
      const chg = Number(row.percent_change_24h);
      return { spot: p, spotChg: Number.isFinite(chg) ? chg : null, spotSrc: 'coinlore' };
    }
  ]);
}

/** USD→CNY：东方财富离岸人民币（盘中实时） → 中国外汇交易中心中间价 → exchangerate-api → open.er-api */
async function fetchUsdCny() {
  return pickFirst([
    async () => {
      const j = await fetchJSON('https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&secids=133.USDCNH&fields=f2,f3,f12,f14', { timeout: USDT_SRC_TIMEOUT });
      const row = j && j.data && j.data.diff && j.data.diff[0];
      const v = Number(row && row.f2);
      if (!(v > 0)) throw new Error('bad');
      const chg = Number(row && row.f3);
      return { fx: v, fxChg: Number.isFinite(chg) ? chg : null, fxSrc: 'CNH' };
    },
    async () => {
      const j = await fetchJSON('https://www.chinamoney.com.cn/r/cms/www/chinamoney/data/fx/ccpr.json', { timeout: USDT_SRC_TIMEOUT });
      const list = (j && (j.records || (j.data && j.data.records))) || [];
      const row = (Array.isArray(list) ? list : []).find((r) => r && (r.vrtEName === 'USD/CNY' || r.vrtName === '美元/人民币'));
      const v = Number(row && row.price);
      if (!(v > 0)) throw new Error('bad');
      const date = String((j.data && j.data.lastDate) || '').replace(/^\d{4}-/, '');
      return { fx: v, fxChg: null, fxSrc: '中间价', fxDate: date };
    },
    async () => {
      const j = await fetchJSON('https://api.exchangerate-api.com/v4/latest/USD', { timeout: USDT_SRC_TIMEOUT });
      const v = Number(j && j.rates && j.rates.CNY);
      if (!(v > 0)) throw new Error('bad');
      return { fx: v, fxChg: null, fxSrc: '汇率API' };
    },
    async () => {
      const j = await fetchJSON('https://open.er-api.com/v6/latest/USD', { timeout: USDT_SRC_TIMEOUT });
      const v = Number(j && j.rates && j.rates.CNY);
      if (!(v > 0)) throw new Error('bad');
      return { fx: v, fxChg: null, fxSrc: 'er-api' };
    }
  ]);
}

/** 走势小图：把价格序列画成 120×26 的折线 + 面积 */
function sparkMarkup(vals, tone) {
  if (!Array.isArray(vals) || vals.length < 2) return '';
  const W = 120;
  const H = 26;
  const pad = 2;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || Math.max(Math.abs(max), 0.0001) * 0.002;
  const step = (W - pad * 2) / (vals.length - 1);
  const pts = vals.map((v, i) => [pad + i * step, H - pad - ((v - min) / span) * (H - pad * 2)]);
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ');
  const area = `${line} L${(W - pad).toFixed(2)} ${H} L${pad} ${H} Z`;
  const color = tone === 'down' ? '#34d399' : tone === 'up' ? '#f87171' : '#60a5fa';
  return (
    `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">` +
    `<path d="${area}" fill="${color}" opacity="0.13"></path>` +
    `<path d="${line}" fill="none" stroke="${color}" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"></path>` +
    `</svg>`
  );
}

const usdt = {
  type: 'usdt',
  name: 'USDT / 汇率',
  icon: '💵',
  cat: '联网',
  desc: '盯美元兑人民币汇率（离岸 CNH / 中间价，国内可直连），同时显示 USDT 现货与 OKX 场外买/卖参考价',
  w: 2,
  configurable: true,
  clearable: true,
  mount(body, api) {
    let alive = true;
    let editing = false;
    let loading = false;
    let errMsg = '';
    const d = () => api.widget.data || {};
    // v2：主价改为「美元/人民币汇率」，老实例（v1 存过 view:'cny'）升级时迁移一次
    if (!d().v) api.save({ view: 'fx', v: 2 });

    const viewOf = () => (d().view === 'cny' || d().view === 'usd' ? d().view : 'fx');
    const intervalOf = () => {
      const n = Number(d().interval);
      return Number.isFinite(n) && n >= 20 ? Math.min(n, 600) : 60;
    };
    const liveOf = () => {
      const id = api.widget.id;
      if (!USDT_LIVE.has(id)) USDT_LIVE.set(id, { ...(d().cache || {}) });
      return USDT_LIVE.get(id);
    };
    const histOf = (view) => {
      const id = api.widget.id;
      if (!USDT_HIST.has(id)) USDT_HIST.set(id, { fx: [], cny: [], usd: [] });
      const bag = USDT_HIST.get(id);
      if (!bag[view]) bag[view] = [];
      return bag[view];
    };
    /** 当前视图下「主价」该取哪个数（走势小图与主价保持同一口径） */
    const mainValueOf = (rt, view) => {
      const spot = Number(rt.spot) > 0 ? Number(rt.spot) : null;
      const fx = Number(rt.fx) > 0 ? Number(rt.fx) : null;
      const otc = Number(rt.otcBuy) > 0 ? Number(rt.otcBuy) : null;
      if (view === 'fx') return fx != null ? fx : spot;
      if (view === 'usd') return spot != null ? spot : fx;
      return otc != null ? otc : spot != null && fx != null ? spot * fx : spot;
    };

    /** 拉一轮行情：场外 / 现货 / 汇率三路并发，任一拿到就刷新 */
    const load = async (force = false) => {
      const rt = liveOf();
      if (!force && rt.ts && Date.now() - rt.ts < intervalOf() * 1000 - 500) {
        render();
        return;
      }
      loading = true;
      errMsg = '';
      render();
      const next = { ...rt };

      const [otc, spot, fx] = await Promise.all([fetchOtcCny(), fetchUsdSpot(), fetchUsdCny()]);
      if (!alive) return;

      if (otc) {
        if (otc.otcBuy != null) next.otcBuy = otc.otcBuy;
        if (otc.otcSell != null) next.otcSell = otc.otcSell;
        next.otcTs = Date.now();
      }
      if (spot) {
        next.spot = spot.spot;
        next.spotChg = spot.spotChg;
        next.spotSrc = spot.spotSrc;
      }
      if (fx) {
        next.fx = fx.fx;
        next.fxSrc = fx.fxSrc;
        next.fxChg = fx.fxChg;
        next.fxDate = fx.fxDate || '';
        next.fxTs = Date.now();
      }
      // 场外价超过 10 分钟没刷新成功就不再当实时价用，转成折算价展示
      if (next.otcBuy != null && Date.now() - (next.otcTs || 0) > 10 * 60 * 1000) {
        next.otcBuy = null;
        next.otcSell = null;
      }

      const hasAny = next.otcBuy != null || Number(next.spot) > 0 || Number(next.fx) > 0;
      if (!hasAny) {
        loading = false;
        errMsg = rt.ts ? '刷新失败，显示上次数据' : '行情接口不可用（检查网络或代理）';
        render();
        return;
      }

      next.ts = Date.now();
      USDT_LIVE.set(api.widget.id, next);
      const view = viewOf();
      const series = mainValueOf(next, view);
      if (Number.isFinite(series)) {
        const hist = histOf(view);
        hist.push(series);
        if (hist.length > USDT_HIST_MAX) hist.splice(0, hist.length - USDT_HIST_MAX);
      }
      loading = false;
      render();
      // 每 5 分钟才落盘一次：30 秒级轮询不该反复改写配置，也避免 WebDAV 频繁推送
      if (!next.savedAt || Date.now() - next.savedAt > USDT_SAVE_GAP) {
        next.savedAt = Date.now();
        api.save({ cache: { ...next } });
      }
    };

    const render = () => {
      if (!alive) return;
      body.textContent = '';
      const rt = liveOf();
      const view = viewOf();

      if (editing) {
        const viewSel = selectEl([['fx', '美元 / 人民币（汇率）'], ['cny', 'USDT 场外价（人民币）'], ['usd', 'USDT 现货价（美元）']], view, { 'aria-label': '计价方式' });
        const intSel = selectEl([['30', '30 秒'], ['60', '1 分钟'], ['120', '2 分钟'], ['300', '5 分钟']], String(intervalOf()), { 'aria-label': '刷新间隔' });
        const done = el('button', { class: 'w-btn w-btn-primary', type: 'button', text: '完成' });
        done.addEventListener('click', () => {
          api.save({ view: viewSel.value, interval: Number(intSel.value) });
          editing = false;
          render();
          load(true);
        });
        body.append(
          el('div', { class: 'w-config' }, [
            el('div', { class: 'w-config-title', text: '计价方式' }),
            viewSel,
            el('div', { class: 'w-config-title', text: '刷新间隔' }),
            intSel,
            el('div', { class: 'w-hint', text: '主价默认是美元兑人民币汇率：优先东财离岸 CNH（盘中实时），取不到就用中金所中间价 / 汇率 API（都属国内可直连）。USDT 场外价取 OKX C2C 最优挂单，okx.com 不通时只作参考、显示「——」。' }),
            el('div', { class: 'w-row' }, [done])
          ])
        );
        return;
      }

      const otcBuy = Number(rt.otcBuy);
      const otcSell = Number(rt.otcSell);
      const spot = Number(rt.spot);
      const hasOtcBuy = Number.isFinite(otcBuy) && otcBuy > 0;
      const hasOtcSell = Number.isFinite(otcSell) && otcSell > 0;
      const hasSpot = Number.isFinite(spot) && spot > 0;
      const fx = Number(rt.fx) > 0 ? Number(rt.fx) : null;
      const fxChg = rt.fxChg == null || rt.fxChg === '' ? null : Number.isFinite(Number(rt.fxChg)) ? Number(rt.fxChg) : null;
      const spotChg = rt.spotChg == null || rt.spotChg === '' ? null : Number.isFinite(Number(rt.spotChg)) ? Number(rt.spotChg) : null;

      if (!hasOtcBuy && !hasSpot && !fx) {
        body.append(el('div', { class: 'w-empty', text: loading ? '正在获取行情…' : errMsg || '暂无行情数据' }));
        if (!loading) {
          const retry = el('button', { class: 'w-btn', type: 'button', text: '重试' });
          retry.addEventListener('click', () => load(true));
          body.append(retry);
        }
        return;
      }

      // 没有场外价时用「现货 × 汇率」折算一个人民币参考价
      const converted = hasSpot && fx ? spot * fx : null;
      // 汇率视图缺汇率时退到现货价；场外视图既无场外又无折算时退到现货
      let mode = view;
      if (mode === 'fx' && !fx) mode = hasSpot ? 'usd' : 'fx';
      if (mode === 'usd' && !hasSpot) mode = fx ? 'fx' : 'usd';
      if (mode === 'cny' && !hasOtcBuy && !converted) mode = hasSpot ? 'usd' : 'fx';

      const unit = mode === 'usd' ? '$' : '¥';
      const mainValue = mode === 'fx' ? fx : mode === 'usd' ? spot : hasOtcBuy ? otcBuy : converted;
      const digits = mode === 'usd' || mode === 'fx' ? 4 : 2;
      const mainText = Number(mainValue).toFixed(digits);

      let badgeText = '';
      let badgeTone = '';
      let flagText = '';
      if (mode === 'fx') {
        flagText = rt.fxSrc === 'CNH' ? 'CNH' : rt.fxSrc === '中间价' ? '中间价' : '参考';
        if (fxChg != null) {
          badgeText = `${fxChg >= 0 ? '+' : ''}${fxChg.toFixed(2)}%`;
          badgeTone = fxChg >= 0 ? ' is-up' : ' is-down';
        }
      } else if (mode === 'usd') {
        if (spotChg != null) {
          badgeText = `24h ${spotChg >= 0 ? '+' : ''}${spotChg.toFixed(2)}%`;
          badgeTone = spotChg >= 0 ? ' is-up' : ' is-down';
        }
      } else if (hasOtcBuy && fx && hasSpot) {
        const prem = (otcBuy / (spot * fx) - 1) * 100;
        badgeText = `溢价 ${prem >= 0 ? '+' : ''}${prem.toFixed(2)}%`;
        badgeTone = prem >= 0 ? ' is-up' : ' is-down';
      } else if (!hasOtcBuy) {
        flagText = '折算';
      }

      const priceBtn = el('button', {
        class: 'w-usdt-price',
        type: 'button',
        title: '打开 OKX 场外交易页',
        'aria-label': `USDT 价格 ${mainText}，点击打开 OKX 场外`
      }, [
        el('span', { class: 'w-usdt-unit', text: unit }),
        el('span', { class: 'w-big', text: mainText }),
        flagText ? el('span', { class: 'w-usdt-flag', text: flagText }) : null
      ]);
      priceBtn.addEventListener('click', (e) => openConfiguredLink(USDT_OPEN_URL, e.ctrlKey || e.metaKey));

      const main = el('div', { class: 'w-usdt-main' }, [priceBtn, badgeText ? el('span', { class: `w-usdt-badge${badgeTone}`, text: badgeText }) : null]);

      const otcText = hasOtcBuy || hasOtcSell ? `${hasOtcBuy ? `¥${otcBuy.toFixed(2)}` : '—'} / ${hasOtcSell ? `¥${otcSell.toFixed(2)}` : '—'}` : '——';
      const kv = [];
      if (mode === 'fx') {
        kv.push(el('div', { class: 'w-usdt-kv' }, [el('span', { text: 'USDT 现货' }), el('b', { text: hasSpot ? `$${spot.toFixed(4)}` : '——' })]));
        kv.push(el('div', { class: 'w-usdt-kv' }, [el('span', { text: 'USDT 场外 买 / 卖' }), el('b', { text: otcText })]));
      } else {
        kv.push(el('div', { class: 'w-usdt-kv' }, [el('span', { text: '场外 买 / 卖' }), el('b', { text: otcText })]));
        const right = [hasSpot ? `$${spot.toFixed(4)}` : '', fx ? fx.toFixed(4) : ''].filter(Boolean).join(' · ');
        if (right) kv.push(el('div', { class: 'w-usdt-kv' }, [el('span', { text: '现货 / 汇率' }), el('b', { text: right })]));
      }

      const hist = histOf(view);
      const tone = hist.length > 1 ? (hist[hist.length - 1] > hist[0] ? 'up' : hist[hist.length - 1] < hist[0] ? 'down' : '') : '';
      // 中间价一天只变一次，画出来是条直线，干脆不画
      const spark = mode === 'fx' && rt.fxSrc !== 'CNH' ? '' : sparkMarkup(hist, tone);

      const spotSrcLabel = rt.spotSrc === 'coingecko' ? 'CoinGecko' : rt.spotSrc === 'coinlore' ? 'CoinLore' : rt.spotSrc === 'okx' ? 'OKX' : '';
      const srcText = mode === 'fx'
        ? rt.fxSrc === 'CNH'
          ? '离岸CNH'
          : `${rt.fxDate ? `${rt.fxDate} ` : ''}${rt.fxSrc || '中间价'}`
        : hasOtcBuy ? 'OKX 场外' : `折算 ${spotSrcLabel || '现货'}×${rt.fxSrc || '汇率'}`;
      const stamp = rt.ts ? new Date(rt.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
      const refresh = el('button', { class: 'w-btn w-btn-xs', type: 'button', title: '刷新行情', text: '↻' });
      refresh.addEventListener('click', () => load(true));
      // 日更的中间价，报「数据的日期」比报我们的抓取时间更有用
      const dailyFx = mode === 'fx' && rt.fxSrc !== 'CNH';
      const footMain = loading ? '刷新中' : dailyFx ? srcText : `更新 ${stamp}`;
      const footSrc = dailyFx ? '' : ` · ${srcText}`;
      const foot = el('div', { class: 'w-row w-between w-usdt-foot' }, [
        el('span', {
          class: 'w-hint',
          title: `现货来源 ${spotSrcLabel || '—'} · 汇率来源 ${rt.fxSrc || '—'}${hasOtcBuy ? ' · 场外来源 OKX C2C' : ''}`
        }, errMsg
          ? [el('span', { text: errMsg })]
          : [
              el('span', { text: footMain }),
              footSrc ? el('span', { class: 'w-usdt-src', text: footSrc }) : null
            ]),
        refresh
      ]);

      body.append(el('div', { class: 'w-usdt' }, [main, ...kv, spark ? el('div', { class: 'w-usdt-spark', html: spark }) : null, foot].filter(Boolean)));
    };

    api.onConfig(() => {
      editing = true;
      render();
    });
    render();
    load();
    // 15 秒心跳，按设置的间隔决定是否真的请求
    api.every(15 * 1000, () => {
      if (!editing) load(false);
    });
    return () => {
      alive = false;
    };
  }
};

export const NET_WIDGETS = { weather, hot, speedtest, fx, translate, stock, usdt };