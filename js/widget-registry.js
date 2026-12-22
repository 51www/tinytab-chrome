/**
 * widget-registry.js —— 小组件注册表
 * 本地组件 + 联网组件（widget-registry-net.js）；供 widgets.js 宿主与组件商城（E42）使用。
 */

import * as store from './store.js';
import { el, toast } from './ui.js';
import { openUrl, downloadText } from './platform.js';
import {
  pad2,
  dateKey,
  daysBetween,
  isoWeek,
  dayInfo,
  nextHoliday,
  rmbUppercase,
  convertValue,
  formatNumber,
  CONVERT_CATS,
  CITY_PRESETS,
  PODCASTS,
  POEMS,
  QUOTES,
  ENGLISH_FALLBACK,
  avatarSvg,
  holidayOn
} from './widget-lib.js';
import { NET_WIDGETS } from './widget-registry-net.js';
import { calendarDayInfo, monthMarks, holidayPlans } from './calendar-info.js';
import * as wallpaper from './wallpaper.js';

/* ---------- 小工具 ---------- */

function inputEl(props = {}) {
  return el('input', { class: 'w-input', type: 'text', spellcheck: 'false', ...props });
}

function selectEl(options, value, attrs = {}) {
  const s = el('select', { class: 'w-select', ...attrs }, options.map(([v, label]) => el('option', { value: v, text: label })));
  s.value = value;
  return s;
}

function btn(label, cls = 'w-btn', onClick) {
  const b = el('button', { class: cls, type: 'button', text: label });
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

function dayOfYear(d = new Date()) {
  const start = new Date(d.getFullYear(), 0, 0);
  return Math.floor((d - start) / 86400000);
}

/* =========================================================
 * E12 备忘录（M1/M2 既有组件，统一进注册表）
 * ========================================================= */

const memo = {
  type: 'memo',
  name: '备忘录',
  icon: '📝',
  cat: '效率',
  desc: '随手记，自动保存（E12）',
  w: 2,
  configurable: false,
  clearable: true,
  mount(body, api) {
    const area = el('textarea', { class: 'memo-area', placeholder: '随手记点什么…（自动保存）', 'aria-label': '备忘录内容', spellcheck: 'false' });
    area.value = (api.widget.data && api.widget.data.text) || '';
    let timer = 0;
    const persist = (delay) => {
      clearTimeout(timer);
      timer = setTimeout(() => api.save({ text: area.value }), delay);
    };
    area.addEventListener('input', () => persist(400));
    area.addEventListener('blur', () => persist(0));
    body.append(area);
    return () => clearTimeout(timer);
  }
};

/* =========================================================
 * E2 日历（节假日 / 周数 / 农历）
 * ========================================================= */

const calendar = {
  type: 'calendar',
  name: '日历',
  icon: '📅',
  cat: '时间',
  desc: '月历、ISO 周数、农历与节假日标记；弹窗查看节气、节日与放假安排（E2）',
  w: 2,
  configurable: false,
  clearable: false,
  mount(body, api) {
    const inModal = !!(api.tile && api.tile.classList && api.tile.classList.contains('widget-modal'));
    let view = new Date();
    view = new Date(view.getFullYear(), view.getMonth(), 1);
    let selected = new Date();

    const render = () => {
      body.textContent = '';
      const y = view.getFullYear();
      const m = view.getMonth();
      const today = new Date();
      const todayInfo = calendarDayInfo(today);
      const marks = monthMarks(y, m);

      const head = el('div', { class: 'cal-head' }, [
        btn('‹', 'w-btn w-btn-xs cal-nav', () => {
          view = new Date(y, m - 1, 1);
          selected = new Date(view);
          render();
        }),
        el('span', { class: 'cal-title', text: `${y} 年 ${m + 1} 月 · 第 ${isoWeek(view)} 周` }),
        btn('›', 'w-btn w-btn-xs cal-nav', () => {
          view = new Date(y, m + 1, 1);
          selected = new Date(view);
          render();
        })
      ]);

      const gridBox = el('div', { class: 'cal-grid' });
      if (inModal) gridBox.classList.add('cal-grid-large');
      for (const w of ['一', '二', '三', '四', '五', '六', '日']) gridBox.append(el('span', { class: 'cal-wd', text: w }));
      const first = new Date(y, m, 1);
      const startOffset = (first.getDay() + 6) % 7; // 周一为一周开始
      const daysInMonth = new Date(y, m + 1, 0).getDate();
      const prevDays = new Date(y, m, 0).getDate();
      for (let i = 0; i < 42; i += 1) {
        const dayNum = i - startOffset + 1;
        let date;
        let muted = false;
        if (dayNum < 1) {
          date = new Date(y, m - 1, prevDays + dayNum);
          muted = true;
        } else if (dayNum > daysInMonth) {
          date = new Date(y, m + 1, dayNum - daysInMonth);
          muted = true;
        } else {
          date = new Date(y, m, dayNum);
        }
        const info = calendarDayInfo(date);
        const mark = !muted ? marks.get(date.getDate()) : null;
        const isToday = date.toDateString() === today.toDateString();
        const isSelected = inModal && date.toDateString() === selected.toDateString();
        const classes = ['cal-day'];
        if (muted) classes.push('is-muted');
        if (isToday) classes.push('is-today');
        if (isSelected) classes.push('is-selected');
        if (info.holiday && info.holiday.on === 'rest') classes.push('is-rest');
        if (info.holiday && info.holiday.on === 'work') classes.push('is-work');
        if (inModal) classes.push('cal-day-interactive');
        const titleParts = [
          `${date.getMonth() + 1}月${date.getDate()}日`,
          info.lunar ? `农历${info.lunar.text}` : '',
          info.lunar ? info.lunar.yearName + '年（' + info.lunar.zodiac + '）' : '',
          info.term || '',
          ...info.festivals.map((f) => f.name),
          info.holiday ? (info.holiday.on === 'rest' ? info.holiday.plan.name + '假期' : info.holiday.plan.name + '调休上班') : ''
        ].filter(Boolean);
        const cell = el('span', {
          class: classes.join(' '),
          title: titleParts.join(' · ')
        }, [el('span', { class: 'cal-num', text: String(date.getDate()) })]);
        if (mark && mark.sub) {
          if (inModal) cell.append(el('span', { class: `cal-sub is-${mark.tone}`, text: mark.sub }));
          else if (info.holiday || info.festivals.length) cell.append(el('i', { class: 'cal-dot' }));
        } else if (!inModal && (info.holiday || info.festivals.length)) {
          cell.append(el('i', { class: 'cal-dot' }));
        }
        if (inModal) {
          cell.tabIndex = 0;
          cell.setAttribute('role', 'button');
          const pick = () => {
            selected = date;
            render();
          };
          cell.addEventListener('click', pick);
          cell.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              pick();
            }
          });
        }
        gridBox.append(cell);
      }

      const lunarLine = `农历${todayInfo.lunar ? todayInfo.lunar.monthName + todayInfo.lunar.dayName : ''}${todayInfo.term ? ' · ' + todayInfo.term : ''}${todayInfo.festivals.length ? ' · ' + todayInfo.festivals[0].name : ''}${todayInfo.holiday && todayInfo.holiday.on === 'rest' ? ' · ' + todayInfo.holiday.plan.name + '假期' : ''}`;

      if (!inModal) {
        body.append(head, gridBox, el('div', { class: 'w-hint cal-foot', text: lunarLine }));
        return;
      }

      const info = calendarDayInfo(selected);
      const detail = el('div', { class: 'cal-detail' });
      detail.append(
        el('div', { class: 'cal-detail-date', text: `${info.month} 月 ${info.day} 日 · ${info.weekday}` }),
        el('div', { class: 'cal-detail-lunar', text: info.lunar ? `农历 ${info.lunar.full}` : '农历信息不可用' }),
        el('div', { class: 'cal-detail-sub', text: `今年第 ${info.dayOfYear} 天 · 第 ${isoWeek(info.date)} 周` })
      );
      const festBox = el('div', { class: 'cal-fest-list' });
      if (!info.festivals.length) {
        festBox.append(el('div', { class: 'cal-fest-empty', text: '今天没有特别节日或节气' }));
      } else {
        for (const f of info.festivals) {
          festBox.append(
            el('div', { class: `cal-fest-item is-${f.kind}` }, [
              el('div', { class: 'cal-fest-name', text: f.name + (f.kind === 'work' ? '' : '') }),
              f.desc ? el('div', { class: 'cal-fest-desc', text: f.desc }) : null
            ])
          );
        }
      }
      detail.append(festBox);

      const next = nextHoliday(new Date());
      if (next) {
        const nextText = next.state === 'ongoing'
          ? `正在放假：${next.name}（${next.start} 至 ${next.end}，共 ${next.total} 天）`
          : `下一个假期：${next.name} · 还有 ${next.days} 天（${next.start} 至 ${next.end}，共 ${next.total} 天）`;
        detail.append(el('div', { class: 'cal-next-holiday', text: nextText }));
      }

      const yearPlans = holidayPlans(y);
      const planBox = el('div', { class: 'cal-plan-list' });
      planBox.append(el('div', { class: 'cal-plan-title', text: `${y} 年放假安排` }));
      const nextPlan = nextHoliday(new Date());
      const md = (s) => `${Number(String(s).slice(5, 7))}/${Number(String(s).slice(8, 10))}`;
      if (!yearPlans.length) {
        planBox.append(el('div', { class: 'cal-fest-empty', text: '这一年暂无已公布的放假安排' }));
      } else {
        for (const p of yearPlans) {
          const work = p.workDates.length ? ` · 调休上班 ${p.workDates.map((d) => `${d.getMonth() + 1}/${d.getDate()}`).join('、')}` : '';
          const isNext = !!nextPlan && nextPlan.start === p.from && nextPlan.name === p.name;
          planBox.append(
            el('div', { class: 'cal-plan-item' + (isNext ? ' is-next' : '') }, [
              el('span', { class: 'cal-plan-name', text: p.name + (p.est ? '（估算）' : '') }),
              el('span', { class: 'cal-plan-range', text: `${md(p.from)} ~ ${md(p.to)} · ${p.days} 天${work}` })
            ])
          );
        }
      }
      detail.append(planBox);

      const layout = el('div', { class: 'cal-expanded' }, [gridBox, detail]);
      body.append(head, layout);
    };
    render();
  }
};

/* =========================================================
 * E3 世界时钟（自定义时区）
 * ========================================================= */

const ZONE_LIST = [];
{
  const seen = new Set();
  for (const [name, , , tz] of CITY_PRESETS) {
    if (!seen.has(tz)) {
      seen.add(tz);
      ZONE_LIST.push([tz, name]);
    }
  }
}

function zoneLabel(tz) {
  const hit = CITY_PRESETS.find((c) => c[3] === tz);
  if (hit) return hit[0];
  return tz.split('/').pop().replace(/_/g, ' ');
}

const worldclock = {
  type: 'worldclock',
  name: '世界时钟',
  icon: '🌍',
  cat: '时间',
  desc: '自定义时区，多城市当前时间（E3）',
  w: 2,
  configurable: true,
  clearable: true,
  mount(body, api) {
    let alive = true;
    let editing = false;
    const d = () => api.widget.data || {};
    const citiesOf = () => (Array.isArray(d().cities) && d().cities.length ? d().cities : ['Asia/Shanghai', 'Europe/London', 'America/New_York']);

    const timeText = (tz) => {
      try {
        return new Intl.DateTimeFormat('zh-CN', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
      } catch {
        return '--:--';
      }
    };
    const dateText = (tz) => {
      try {
        return new Intl.DateTimeFormat('zh-CN', { timeZone: tz, month: '2-digit', day: '2-digit', weekday: 'short' }).format(new Date());
      } catch {
        return '';
      }
    };

    const render = () => {
      if (!alive) return;
      body.textContent = '';
      if (editing) {
        const cur = citiesOf();
        const wrap = el('div', { class: 'w-config w-zone-cfg' });
        wrap.append(el('div', { class: 'w-config-title', text: '选择城市（最多 6 个）' }));
        const chips = el('div', { class: 'w-chips' });
        for (const [tz, name] of ZONE_LIST) {
          const on = cur.includes(tz);
          const chip = el('button', { class: 'w-chip' + (on ? ' is-on' : ''), type: 'button', text: name });
          chip.addEventListener('click', () => {
            let next = citiesOf().slice();
            if (next.includes(tz)) next = next.filter((x) => x !== tz);
            else if (next.length < 6) next.push(tz);
            else toast('最多 6 个城市', 'info', 1400);
            api.save({ cities: next });
            render();
          });
          chips.append(chip);
        }
        wrap.append(chips, el('div', { class: 'w-row' }, [btn('完成', 'w-btn w-btn-primary', () => { editing = false; render(); })]));
        body.append(wrap);
        return;
      }
      const rows = el('div', { class: 'w-scroll w-clock-list' });
      for (const tz of citiesOf()) {
        rows.append(
          el('div', { class: 'w-clock-row' }, [
            el('span', { class: 'w-clock-city', text: zoneLabel(tz) }),
            el('span', { class: 'w-clock-date', text: dateText(tz) }),
            el('span', { class: 'w-clock-time', text: timeText(tz) })
          ])
        );
      }
      body.append(rows);
    };

    api.onConfig(() => {
      editing = true;
      render();
    });
    render();
    api.every(15 * 1000, () => {
      if (editing) return;
      const nodes = body.querySelectorAll('.w-clock-row');
      const cities = citiesOf();
      nodes.forEach((row, i) => {
        const t = row.querySelector('.w-clock-time');
        const dt = row.querySelector('.w-clock-date');
        if (t) t.textContent = timeText(cities[i]);
        if (dt) dt.textContent = dateText(cities[i]);
      });
    });
    return () => {
      alive = false;
    };
  }
};

/* =========================================================
 * E13 待办（分类 + 总数统计）
 * ========================================================= */

const CATS = ['工作', '生活', '学习'];

const todo = {
  type: 'todo',
  name: '待办',
  icon: '✅',
  cat: '效率',
  desc: '分类待办清单，带完成统计（E13）',
  w: 2,
  configurable: false,
  clearable: true,
  mount(body, api) {
    const d = () => api.widget.data || {};
    const todosOf = () => (Array.isArray(d().todos) ? d().todos : []);
    const save = (todos) => api.save({ todos });

    const render = () => {
      body.textContent = '';
      const todos = todosOf();
      const done = todos.filter((t) => t.done).length;
      const stat = el('div', { class: 'w-todo-stat' }, [
        el('span', { text: `已完成 ${done} / 共 ${todos.length}` }),
        ...CATS.map((c) => el('span', { class: 'w-todo-cat-tag', text: `${c} ${todos.filter((t) => t.cat === c && !t.done).length}` }))
      ]);
      const list = el('div', { class: 'w-scroll w-todo-list' });
      if (!todos.length) list.append(el('div', { class: 'w-empty', text: '暂无待办，先加一条吧' }));
      for (const t of todos) {
        const cb = el('input', { type: 'checkbox', class: 'w-check', 'aria-label': `完成 ${t.text}` });
        cb.checked = !!t.done;
        cb.addEventListener('change', () => {
          save(todos.map((x) => (x.id === t.id ? { ...x, done: cb.checked } : x)));
          render();
        });
        const del = btn('×', 'w-btn w-btn-xs w-del', () => {
          save(todos.filter((x) => x.id !== t.id));
          render();
        });
        list.append(
          el('div', { class: 'w-todo-item' + (t.done ? ' is-done' : '') }, [
            cb,
            el('span', { class: 'w-todo-cat', text: t.cat || '工作' }),
            el('span', { class: 'w-todo-text', text: t.text, title: t.text }),
            del
          ])
        );
      }
      const text = inputEl({ placeholder: '添加待办，回车确认', 'aria-label': '新待办' });
      const cat = selectEl(CATS.map((c) => [c, c]), CATS[0], { 'aria-label': '分类' });
      const add = btn('＋', 'w-btn w-btn-primary', () => {
        const v = text.value.trim();
        if (!v) return;
        save([...todosOf(), { id: store.uid(), text: v.slice(0, 80), done: false, cat: cat.value }]);
        render();
        const next = body.querySelector('.w-todo-add .w-input');
        if (next) next.focus();
      });
      text.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          add.click();
        }
      });
      body.append(stat, list, el('div', { class: 'w-row w-gap-sm w-todo-add' }, [cat, text, add]));
    };
    render();
  }
};

/* =========================================================
 * E14 倒数日（多个事件）
 * ========================================================= */

function daysLabel(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const diff = daysBetween(new Date(), target);
  if (diff === 0) return { text: '就是今天', diff };
  if (diff > 0) return { text: `还有 ${diff} 天`, diff };
  return { text: `已过 ${-diff} 天`, diff };
}

const countdown = {
  type: 'countdown',
  name: '倒数日',
  icon: '⏳',
  cat: '时间',
  desc: '一个组件管理多个纪念日与目标日（E14）',
  w: 2,
  configurable: true,
  clearable: true,
  mount(body, api) {
    let editing = false;
    const d = () => api.widget.data || {};
    const eventsOf = () => (Array.isArray(d().events) ? d().events : []);

    const render = () => {
      body.textContent = '';
      const events = eventsOf();
      if (editing) {
        const list = el('div', { class: 'w-config-list w-scroll' });
        for (const ev of events) {
          list.append(el('div', { class: 'w-config-item' }, [el('span', { class: 'w-config-name', text: `${ev.name} · ${ev.date}` }), btn('删除', 'w-btn w-btn-xs w-del', () => {
            api.save({ events: events.filter((x) => x.id !== ev.id) });
            render();
          })]));
        }
        const name = inputEl({ placeholder: '事件名称，如 生日', 'aria-label': '事件名称' });
        const date = el('input', { class: 'w-input', type: 'date', 'aria-label': '日期' });
        const add = btn('添加', 'w-btn w-btn-primary', () => {
          if (!name.value.trim() || !date.value) {
            toast('请填写名称和日期', 'info', 1400);
            return;
          }
          api.save({ events: [...eventsOf(), { id: store.uid(), name: name.value.trim().slice(0, 24), date: date.value }] });
          render();
        });
        body.append(el('div', { class: 'w-config' }, [list, el('div', { class: 'w-row w-gap-sm' }, [name, date, add]), el('div', { class: 'w-row' }, [btn('完成', 'w-btn w-btn-primary', () => { editing = false; render(); })])]));
        return;
      }
      if (!events.length) {
        body.append(el('div', { class: 'w-empty', text: '还没有倒数日，点右上角 ⚙ 添加' }));
        return;
      }
      const sorted = events
        .map((ev) => ({ ev, lb: daysLabel(ev.date) }))
        .sort((a, b) => Math.abs(a.lb.diff || 1e9) - Math.abs(b.lb.diff || 1e9));
      const list = el('div', { class: 'w-scroll w-cd-list' });
      for (const { ev, lb } of sorted) {
        list.append(
          el('div', { class: 'w-cd-row' }, [
            el('span', { class: 'w-cd-name', text: ev.name }),
            el('span', { class: 'w-cd-date', text: ev.date }),
            el('span', { class: 'w-cd-days' + (lb.diff === 0 ? ' is-today' : lb.diff > 0 ? '' : ' is-past'), text: lb.text })
          ])
        );
      }
      body.append(list);
    };

    api.onConfig(() => {
      editing = !editing;
      render();
    });
    render();
  }
};

/* =========================================================
 * E15 倒数日 · 单事件独立组件
 * ========================================================= */

const countdown1 = {
  type: 'countdown1',
  name: '倒数日·单事件',
  icon: '🎯',
  cat: '时间',
  desc: '一个组件专注一个目标日，大字显示（E15）',
  w: 1,
  configurable: true,
  clearable: true,
  mount(body, api) {
    let editing = false;
    const d = () => api.widget.data || {};
    const render = () => {
      body.textContent = '';
      const data = d();
      if (!data.name || !data.date) editing = true;
      if (editing) {
        const name = inputEl({ value: data.name || '', placeholder: '事件名，如 考试', 'aria-label': '事件名称' });
        const date = el('input', { class: 'w-input', type: 'date', value: data.date || '', 'aria-label': '日期' });
        const save = btn('保存', 'w-btn w-btn-primary', () => {
          if (!name.value.trim() || !date.value) {
            toast('请填写名称和日期', 'info', 1400);
            return;
          }
          api.save({ name: name.value.trim().slice(0, 24), date: date.value });
          editing = false;
          render();
        });
        body.append(el('div', { class: 'w-config' }, [name, date, el('div', { class: 'w-row' }, [save])]));
        return;
      }
      const lb = daysLabel(data.date);
      body.append(
        el('div', { class: 'w-cd1' }, [
          el('div', { class: 'w-cd1-name', text: data.name }),
          el('div', { class: 'w-cd1-num', text: lb ? (lb.diff === 0 ? '今天' : String(Math.abs(lb.diff))) : '—' }),
          el('div', { class: 'w-sub', text: lb ? (lb.diff === 0 ? '就是今天 🎉' : lb.diff > 0 ? '天后' : '天前') : '' }),
          el('div', { class: 'w-hint', text: data.date })
        ])
      );
    };
    api.onConfig(() => {
      editing = true;
      render();
    });
    render();
  }
};

/* =========================================================
 * E16 下班倒计时（含今日收入）
 * ========================================================= */

function parseHM(str) {
  const m = String(str || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return 0;
  return Math.min(24 * 60, Number(m[1]) * 60 + Number(m[2]));
}

const offwork = {
  type: 'offwork',
  name: '下班倒计时',
  icon: '💼',
  cat: '时间',
  desc: '距离下班还有多久 + 今日已赚（E16）',
  w: 2,
  configurable: true,
  clearable: true,
  mount(body, api) {
    let editing = false;
    const d = () => api.widget.data || {};
    const val = () => ({
      start: d().start || '09:00',
      end: d().end || '18:00',
      salary: Number(d().salary) > 0 ? Number(d().salary) : 12000,
      days: Number(d().days) > 0 ? Number(d().days) : 21.75
    });

    const calc = () => {
      const v = val();
      const now = new Date();
      const nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
      const start = parseHM(v.start);
      const end = parseHM(v.end);
      const total = Math.max(1, end - start);
      const remainMin = end - nowMin;
      let text;
      let sub;
      if (remainMin <= 0) {
        text = '已下班 🎉';
      } else if (nowMin < start) {
        const m = Math.ceil(remainMin);
        text = `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
      } else {
        const s = Math.max(0, Math.floor(remainMin * 60));
        text = `${pad2(Math.floor(s / 3600))}:${pad2(Math.floor((s % 3600) / 60))}:${pad2(s % 60)}`;
      }
      const elapsed = Math.max(0, Math.min(1, (nowMin - start) / total));
      const earned = (v.salary / v.days) * (nowMin < start ? 0 : nowMin >= end ? 1 : elapsed);
      sub = `今日已赚 ¥${earned.toFixed(2)} · 月薪 ¥${v.salary} / ${v.days} 天 · ${v.start}–${v.end}`;
      return { text, sub };
    };

    const render = () => {
      body.textContent = '';
      if (editing) {
        const v = val();
        const start = inputEl({ value: v.start, placeholder: '09:00', 'aria-label': '上班时间' });
        const end = inputEl({ value: v.end, placeholder: '18:00', 'aria-label': '下班时间' });
        const salary = el('input', { class: 'w-input', type: 'number', value: String(v.salary), 'aria-label': '月薪' });
        const days = el('input', { class: 'w-input', type: 'number', step: '0.25', value: String(v.days), 'aria-label': '每月计薪天数' });
        const save = btn('保存', 'w-btn w-btn-primary', () => {
          api.save({ start: start.value.trim() || '09:00', end: end.value.trim() || '18:00', salary: Number(salary.value) || 12000, days: Number(days.value) || 21.75 });
          editing = false;
          render();
        });
        body.append(el('div', { class: 'w-config' }, [
          el('div', { class: 'w-row w-gap-sm' }, [start, el('span', { class: 'w-hint', text: '至' }), end]),
          el('div', { class: 'w-row w-gap-sm' }, [el('span', { class: 'w-hint', text: '月薪' }), salary, el('span', { class: 'w-hint', text: '计薪天' }), days]),
          el('div', { class: 'w-row' }, [save])
        ]));
        return;
      }
      const r = calc();
      const time = el('div', { class: 'w-big w-offwork-time', text: r.text });
      const sub = el('div', { class: 'w-sub', text: r.sub });
      body.append(el('div', { class: 'w-offwork' }, [time, sub]));
    };

    api.onConfig(() => {
      editing = true;
      render();
    });
    render();
    api.every(1000, () => {
      if (editing) return;
      const r = calc();
      const t = body.querySelector('.w-offwork-time');
      const s = body.querySelector('.w-offwork .w-sub');
      if (t) t.textContent = r.text;
      if (s) s.textContent = r.sub;
    });
  }
};

/* =========================================================
 * E17 下一个假期
 * ========================================================= */

const holiday = {
  type: 'holiday',
  name: '下一个假期',
  icon: '🏖️',
  cat: '时间',
  desc: '自动计算距离下一个法定节假日还有几天（E17）',
  w: 1,
  configurable: false,
  clearable: false,
  mount(body, api) {
    const render = () => {
      body.textContent = '';
      const h = nextHoliday(new Date());
      if (!h) {
        body.append(el('div', { class: 'w-empty', text: '暂无假期数据' }));
        return;
      }
      const range = h.start === h.end ? h.start : `${h.start.slice(5)} ~ ${h.end.slice(5)}`;
      const totalDays = daysBetween(new Date(`${h.start}T00:00:00`), new Date(`${h.end}T00:00:00`)) + 1;
      body.append(
        el('div', { class: 'w-holiday' }, [
          el('div', { class: 'w-sub', text: h.state === 'ongoing' ? `${h.name}假期中 🎉` : `距离 ${h.name}` }),
          el('div', { class: 'w-big', text: h.state === 'ongoing' ? '放假中' : `${h.days} 天` }),
          el('div', { class: 'w-hint', text: `${range} · 共 ${totalDays} 天${h.est ? '（估算）' : ''}` })
        ])
      );
    };
    render();
    api.every(60 * 1000, render);
  }
};

/* =========================================================
 * E18 习惯养成
 * ========================================================= */

const habit = {
  type: 'habit',
  name: '习惯养成',
  icon: '🔁',
  cat: '效率',
  desc: '每日打卡、连续天数，可手动重置（E18）',
  w: 2,
  configurable: true,
  clearable: true,
  mount(body, api) {
    let editing = false;
    const d = () => api.widget.data || {};
    const habitsOf = () => (Array.isArray(d().habits) ? d().habits : []);

    const render = () => {
      body.textContent = '';
      const today = dateKey();
      const habits = habitsOf();
      if (editing) {
        const list = el('div', { class: 'w-config-list w-scroll' });
        for (const h of habits) {
          list.append(el('div', { class: 'w-config-item' }, [el('span', { class: 'w-config-name', text: `${h.name} · 连续 ${h.streak || 0} 天` }), btn('删除', 'w-btn w-btn-xs w-del', () => {
            api.save({ habits: habits.filter((x) => x.id !== h.id) });
            render();
          })]));
        }
        const name = inputEl({ placeholder: '新习惯，如 喝水 / 阅读 20 分钟', 'aria-label': '习惯名称' });
        const add = btn('添加', 'w-btn w-btn-primary', () => {
          const v = name.value.trim();
          if (!v) return;
          api.save({ habits: [...habitsOf(), { id: store.uid(), name: v.slice(0, 24), streak: 0, last: '' }] });
          render();
        });
        name.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            add.click();
          }
        });
        body.append(el('div', { class: 'w-config' }, [list, el('div', { class: 'w-row w-gap-sm' }, [name, add]), el('div', { class: 'w-row' }, [btn('完成', 'w-btn w-btn-primary', () => { editing = false; render(); })])]));
        return;
      }
      if (!habits.length) {
        body.append(el('div', { class: 'w-empty', text: '还没有习惯，点右上角 ⚙ 添加' }));
        return;
      }
      const list = el('div', { class: 'w-scroll w-habit-list' });
      for (const h of habits) {
        const doneToday = h.last === today;
        const check = btn(doneToday ? '已打卡 ✓' : '打卡', 'w-btn w-btn-xs' + (doneToday ? '' : ' w-btn-primary'), () => {
          const next = habitsOf().map((x) => {
            if (x.id !== h.id) return x;
            if (x.last === today) return x;
            const yesterday = dateKey(new Date(Date.now() - 86400000));
            return { ...x, streak: (x.last === yesterday ? x.streak || 0 : 0) + 1, last: today };
          });
          api.save({ habits: next });
          render();
        });
        if (doneToday) check.disabled = true;
        const reset = btn('重置', 'w-btn w-btn-xs w-del', () => {
          api.save({ habits: habitsOf().map((x) => (x.id === h.id ? { ...x, streak: 0, last: '' } : x)) });
          render();
        });
        list.append(
          el('div', { class: 'w-habit-row' }, [
            el('span', { class: 'w-habit-name', text: h.name, title: h.name }),
            el('span', { class: 'w-habit-streak', text: `🔥 ${h.streak || 0} 天` }),
            check,
            reset
          ])
        );
      }
      body.append(list);
    };

    api.onConfig(() => {
      editing = !editing;
      render();
    });
    render();
  }
};

/* =========================================================
 * E19 番茄时钟（背景白噪音）
 * ========================================================= */

const pomoStates = new Map();
const pomoAudio = { ctx: null, gain: null, src: null, on: false };

function setAmbient(on) {
  if (!on) {
    if (pomoAudio.gain) pomoAudio.gain.gain.value = 0;
    pomoAudio.on = false;
    return true;
  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    if (!pomoAudio.ctx) {
      pomoAudio.ctx = new AC();
      const len = pomoAudio.ctx.sampleRate * 2;
      const buf = pomoAudio.ctx.createBuffer(1, len, pomoAudio.ctx.sampleRate);
      const ch = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i += 1) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.02 * white) / 1.02; // 偏棕噪音，更柔和
        ch[i] = last * 3.2;
      }
      const src = pomoAudio.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = pomoAudio.ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(pomoAudio.ctx.destination);
      src.start();
      pomoAudio.src = src;
      pomoAudio.gain = gain;
    }
    if (pomoAudio.ctx.state === 'suspended') pomoAudio.ctx.resume();
    pomoAudio.gain.gain.value = 0.05;
    pomoAudio.on = true;
    return true;
  } catch {
    return false;
  }
}

const pomodoro = {
  type: 'pomodoro',
  name: '番茄时钟',
  icon: '🍅',
  cat: '效率',
  desc: '25 分钟专注 + 5 分钟休息，可开启柔和白噪音（E19）',
  w: 1,
  configurable: true,
  clearable: true,
  mount(body, api) {
    const d = () => api.widget.data || {};
    const workMin = () => Math.max(1, Number(d().work) || 25);
    const breakMin = () => Math.max(1, Number(d().break) || 5);
    let st = pomoStates.get(api.widget.id);
    if (!st) {
      st = { mode: 'work', remain: workMin() * 60, running: false, sessions: 0, lastTs: 0 };
      pomoStates.set(api.widget.id, st);
    }
    let editing = false;

    const mmss = () => `${pad2(Math.floor(st.remain / 60))}:${pad2(st.remain % 60)}`;
    const render = () => {
      body.textContent = '';
      if (editing) {
        const work = el('input', { class: 'w-input', type: 'number', min: '1', max: '180', value: String(workMin()), 'aria-label': '专注分钟' });
        const brk = el('input', { class: 'w-input', type: 'number', min: '1', max: '60', value: String(breakMin()), 'aria-label': '休息分钟' });
        const save = btn('保存', 'w-btn w-btn-primary', () => {
          api.save({ work: Math.max(1, Number(work.value) || 25), break: Math.max(1, Number(brk.value) || 5) });
          st.remain = (st.mode === 'work' ? workMin() : breakMin()) * 60;
          st.running = false;
          editing = false;
          render();
        });
        body.append(el('div', { class: 'w-config' }, [
          el('div', { class: 'w-row w-gap-sm' }, [el('span', { class: 'w-hint', text: '专注' }), work, el('span', { class: 'w-hint', text: '休息' }), brk]),
          el('div', { class: 'w-row' }, [save])
        ]));
        return;
      }
      const time = el('div', { class: 'w-pomo-time', text: mmss() });
      const label = el('div', { class: 'w-hint', text: `${st.mode === 'work' ? '专注' : '休息'} · 今日完成 ${st.sessions} 个` });
      const startBtn = btn(st.running ? '暂停' : '开始', 'w-btn w-btn-primary w-btn-xs', () => {
        st.running = !st.running;
        st.lastTs = Date.now();
        render();
      });
      const resetBtn = btn('重置', 'w-btn w-btn-xs', () => {
        st.running = false;
        st.remain = (st.mode === 'work' ? workMin() : breakMin()) * 60;
        render();
      });
      const skipBtn = btn('跳过', 'w-btn w-btn-xs', () => {
        st.mode = st.mode === 'work' ? 'break' : 'work';
        st.remain = (st.mode === 'work' ? workMin() : breakMin()) * 60;
        st.running = false;
        render();
      });
      const soundBtn = btn(pomoAudio.on ? '🔊' : '🔈', 'w-btn w-btn-xs', () => {
        setAmbient(!pomoAudio.on);
        soundBtn.textContent = pomoAudio.on ? '🔊' : '🔈';
        soundBtn.title = pomoAudio.on ? '关闭背景音' : '开启背景音（柔和白噪音）';
      });
      soundBtn.title = pomoAudio.on ? '关闭背景音' : '开启背景音（柔和白噪音）';
      body.append(el('div', { class: 'w-pomo' }, [time, label, el('div', { class: 'w-row w-gap-sm' }, [startBtn, resetBtn, skipBtn, soundBtn])]));
    };

    api.onConfig(() => {
      editing = true;
      render();
    });
    render();
    api.every(500, () => {
      if (!st.running) return;
      const now = Date.now();
      if (now - st.lastTs >= 1000) {
        const step = Math.floor((now - st.lastTs) / 1000);
        st.lastTs += step * 1000;
        st.remain -= step;
        if (st.remain <= 0) {
          if (st.mode === 'work') st.sessions += 1;
          st.mode = st.mode === 'work' ? 'break' : 'work';
          st.remain = (st.mode === 'work' ? workMin() : breakMin()) * 60;
          st.running = false;
          toast(st.mode === 'break' ? '专注完成，休息一下吧' : '休息结束，继续加油');
          render();
          return;
        }
        const t = body.querySelector('.w-pomo-time');
        if (t) t.textContent = mmss();
      }
    });
    return () => {
      // 关闭组件时保留计时状态，暂停运行
      if (st && st.running) {
        st.running = false;
      }
    };
  }
};

/* =========================================================
 * E20 时间戳转换
 * ========================================================= */

function tsParts(ms) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const mo = pad2(d.getMonth() + 1);
  const da = pad2(d.getDate());
  const h = pad2(d.getHours());
  const mi = pad2(d.getMinutes());
  const s = pad2(d.getSeconds());
  const wd = '日一二三四五六'[d.getDay()];
  return { local: `${y}-${mo}-${da} ${h}:${mi}:${s} 周${wd}`, iso: d.toISOString() };
}

function parseTsInput(raw) {
  const v = String(raw || '').trim();
  if (!v) return null;
  if (/^\d{10}$/.test(v)) return Number(v) * 1000;
  if (/^\d{13}$/.test(v)) return Number(v);
  if (/^\d{11,12}$/.test(v)) return null;
  const norm = v.replace(/年|月/g, '-').replace(/日/g, ' ').replace(/\//g, '-').trim();
  const t = Date.parse(norm.replace(/-/g, '/').replace(/\s+(\d{2}:\d{2})/, ' $1'));
  if (Number.isFinite(t)) return t;
  const t2 = Date.parse(v);
  return Number.isFinite(t2) ? t2 : null;
}

const timestamp = {
  type: 'timestamp',
  name: '时间戳转换',
  icon: '🕒',
  cat: '工具',
  desc: 'Unix 时间戳与日期互转（E20）',
  w: 2,
  configurable: false,
  clearable: true,
  mount(body, api) {
    let alive = true;
    const d = () => api.widget.data || {};
    body.textContent = '';
    const live = el('div', { class: 'w-ts-live' });
    const input = inputEl({ value: d().input || '', placeholder: '输入 10/13 位时间戳，或 2026-12-18 15:30', 'aria-label': '时间戳或日期' });
    const out = el('div', { class: 'w-ts-out' });
    const copy = (text, label) => btn('复制', 'w-btn w-btn-xs', async () => {
      try {
        await navigator.clipboard.writeText(text);
        toast(`已复制${label} ${text}`);
      } catch {
        /* ignore */
      }
    });

    const paintLive = () => {
      const now = Date.now();
      live.textContent = '';
      live.append(el('span', { class: 'w-hint', text: '当前' }), el('span', { class: 'w-ts-now', text: String(Math.floor(now / 1000)) }), copy(String(Math.floor(now / 1000)), '秒级时间戳'));
    };
    const paintOut = () => {
      const ms = parseTsInput(input.value);
      out.textContent = '';
      if (ms === null) {
        out.append(el('span', { class: 'w-hint', text: input.value.trim() ? '无法识别，请输入 10 / 13 位数字或日期' : '输入时间戳或日期' }));
        return;
      }
      const p = tsParts(ms);
      const rows = [
        ['秒级', String(Math.floor(ms / 1000))],
        ['毫秒', String(ms)],
        ['本地', p.local],
        ['ISO', p.iso]
      ];
      for (const [k, v] of rows) {
        out.append(el('div', { class: 'w-ts-row' }, [el('span', { class: 'w-hint', text: k }), el('span', { class: 'w-ts-val', text: v, title: v }), copy(v, k)]));
      }
    };
    input.addEventListener('input', () => {
      paintOut();
      api.save({ input: input.value });
    });
    body.append(live, el('div', { class: 'w-row w-gap-sm' }, [input]), out);
    paintLive();
    paintOut();
    api.every(1000, () => {
      if (alive) paintLive();
    });
    return () => {
      alive = false;
    };
  }
};

/* =========================================================
 * E21 数字转大写（人民币）
 * ========================================================= */

const rmb = {
  type: 'rmb',
  name: '数字转大写',
  icon: '💰',
  cat: '工具',
  desc: '金额数字转人民币大写（E21）',
  w: 2,
  configurable: false,
  clearable: true,
  mount(body, api) {
    const d = () => api.widget.data || {};
    body.textContent = '';
    const input = inputEl({ value: d().input || '', placeholder: '输入金额，如 123456.78', 'aria-label': '金额数字' });
    const out = el('div', { class: 'w-rmb-out' });
    const copy = btn('复制大写', 'w-btn w-btn-xs', async () => {
      const text = out.dataset.value || '';
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        toast('已复制大写金额');
      } catch {
        /* ignore */
      }
    });
    const paint = () => {
      const raw = input.value.trim().replace(/,/g, '');
      const text = raw === '' ? '' : rmbUppercase(raw);
      out.textContent = text || '大写结果会显示在这里';
      out.dataset.value = text || '';
    };
    input.addEventListener('input', () => {
      paint();
      api.save({ input: input.value });
    });
    body.append(el('div', { class: 'w-row w-gap-sm' }, [input, copy]), out);
    paint();
  }
};

/* =========================================================
 * E22 换算器（单位 / 进制）
 * ========================================================= */

const converter = {
  type: 'converter',
  name: '换算器',
  icon: '📐',
  cat: '工具',
  desc: '长度 / 重量 / 面积 / 温度 / 进制换算（E22）',
  w: 2,
  configurable: false,
  clearable: true,
  mount(body, api) {
    const d = () => api.widget.data || {};
    const data = d();
    const state = {
      cat: data.cat || 'length',
      value: data.value != null ? String(data.value) : '1',
      from: data.from || (data.cat === 'base' ? '10' : data.cat === 'temp' ? 'C' : 'm'),
      to: data.to || (data.cat === 'base' ? '16' : data.cat === 'temp' ? 'F' : 'km')
    };

    const unitOptions = (cat) => {
      if (cat === 'temp') return [['C', '°C 摄氏'], ['F', '°F 华氏'], ['K', 'K 开尔文']];
      if (cat === 'base') return [['10', '十进制'], ['2', '二进制'], ['8', '八进制'], ['16', '十六进制']];
      return CONVERT_CATS[cat].units.map(([id, name]) => [id, name]);
    };
    const firstUnit = (cat) => unitOptions(cat)[0][0];
    const secondUnit = (cat) => unitOptions(cat)[Math.min(1, unitOptions(cat).length - 1)][0];

    const catSel = selectEl([['length', '长度'], ['weight', '重量'], ['area', '面积'], ['temp', '温度'], ['base', '进制']], state.cat, { 'aria-label': '换算类别' });
    let fromSel = selectEl(unitOptions(state.cat), state.from, { 'aria-label': '源单位' });
    let toSel = selectEl(unitOptions(state.cat), state.to, { 'aria-label': '目标单位' });
    if (!unitOptions(state.cat).some(([v]) => v === state.from)) fromSel.value = firstUnit(state.cat);
    if (!unitOptions(state.cat).some(([v]) => v === state.to)) toSel.value = secondUnit(state.cat);
    const valInput = inputEl({ value: state.value, inputmode: 'decimal', 'aria-label': '待换算数值' });
    const out = el('div', { class: 'w-conv-out' });
    const persist = () => api.save({ cat: state.cat, value: valInput.value, from: fromSel.value, to: toSel.value });
    const paint = () => {
      const raw = valInput.value.trim();
      if (raw === '') {
        out.textContent = '—';
        return;
      }
      const r = convertValue(state.cat, raw, fromSel.value, toSel.value);
      if (typeof r === 'string') out.textContent = r;
      else if (Number.isFinite(r)) out.textContent = formatNumber(r, 8);
      else out.textContent = state.cat === 'base' ? '进制不匹配' : '无法换算';
    };
    const bindUnitEvents = (s) => {
      s.addEventListener('change', () => {
        paint();
        persist();
      });
    };
    catSel.addEventListener('change', () => {
      state.cat = catSel.value;
      fromSel = selectEl(unitOptions(state.cat), firstUnit(state.cat), { 'aria-label': '源单位' });
      toSel = selectEl(unitOptions(state.cat), secondUnit(state.cat), { 'aria-label': '目标单位' });
      bindUnitEvents(fromSel);
      bindUnitEvents(toSel);
      rebuild();
      paint();
      persist();
    });
    bindUnitEvents(fromSel);
    bindUnitEvents(toSel);
    valInput.addEventListener('input', () => {
      paint();
      persist();
    });

    const unitsRow = el('div', { class: 'w-row w-gap-sm' });
    const rebuild = () => {
      unitsRow.textContent = '';
      unitsRow.append(fromSel, el('span', { class: 'w-hint', text: '→' }), toSel);
    };
    rebuild();
    body.append(el('div', { class: 'w-conv' }, [el('div', { class: 'w-row w-gap-sm' }, [catSel, valInput]), unitsRow, out]));
    paint();
  }
};

/* =========================================================
 * E25 每日英语（iciba 每日一句；失败退本地内容包）
 * ========================================================= */

const english = {
  type: 'english',
  name: '每日英语',
  icon: '📖',
  cat: '内容',
  desc: '每日一句英文 + 中文释义（金山词霸每日一句，失败用本地句子）（E25）',
  w: 2,
  configurable: false,
  clearable: true,
  mount(body, api) {
    let alive = true;
    const d = () => api.widget.data || {};
    const today = dateKey();
    let playing = null;

    const render = (loading) => {
      if (!alive) return;
      body.textContent = '';
      const cache = d().cache;
      if (!cache) {
        body.append(el('div', { class: 'w-empty', text: loading ? '正在获取每日一句…' : '暂无内容' }));
        return;
      }
      const audio = btn('🔊', 'w-btn w-btn-xs', () => {
        if (!cache.tts) {

          toast('这条没有音频', 'info', 1200);
          return;
        }
        try {
          if (playing) playing.pause();
          playing = new Audio(cache.tts);
          playing.play().catch(() => toast('音频播放失败', 'error'));
        } catch {
          /* ignore */
        }
      });
      audio.title = '播放朗读';
      const next = btn('换一句', 'w-btn w-btn-xs', () => load(true));
      body.append(
        el('div', { class: 'w-english' }, [
          el('div', { class: 'w-en-sentence', text: cache.content }),
          el('div', { class: 'w-sub', text: cache.note || '' }),
          el('div', { class: 'w-row w-between' }, [el('span', { class: 'w-hint', text: cache.src === 'local' ? '本地句子' : '金山词霸 · 每日一句' }), el('div', { class: 'w-row w-gap-sm' }, [audio, next])])
        ])
      );
    };

    const load = async (force) => {
      const cache = d().cache;
      if (!force && cache && cache.date === today) {
        render();
        return;
      }
      render(true);
      try {
        const res = await fetch('https://open.iciba.com/dsapi/', { cache: 'no-store' });
        if (!res.ok) throw new Error('bad');
        const j = await res.json();
        if (!j || !j.content) throw new Error('bad');
        if (!alive) return;
        api.save({ cache: { date: today, content: j.content, note: j.note || '', tts: j.tts || '', src: 'iciba' } });
        render();
      } catch {
        if (!alive) return;
        const offset = Number(d().offset) || 0;
        const nextOffset = force ? offset + 1 : offset;
        const [en, zh] = ENGLISH_FALLBACK[(((dayOfYear() + nextOffset) % ENGLISH_FALLBACK.length) + ENGLISH_FALLBACK.length) % ENGLISH_FALLBACK.length];
        api.save({ offset: nextOffset, cache: { date: today, content: en, note: zh, tts: '', src: 'local' } });
        render();
      }
    };

    render();
    load(false);
    return () => {
      alive = false;
      if (playing) {
        playing.pause();
        playing = null;
      }
    };
  }
};

/* =========================================================
 * E26 今日诗词（本地内容包）
 * ========================================================= */

const poem = {
  type: 'poem',
  name: '今日诗词',
  icon: '🎋',
  cat: '内容',
  desc: '每日一首古诗词，本地内容包（E26）',
  w: 2,
  configurable: false,
  clearable: true,
  mount(body, api) {
    const d = () => api.widget.data || {};
    const render = () => {
      body.textContent = '';
      const offset = Number(d().offset) || 0;
      const item = POEMS[(((dayOfYear() + offset) % POEMS.length) + POEMS.length) % POEMS.length];
      const next = btn('换一首', 'w-btn w-btn-xs', () => {
        api.save({ offset: offset + 1 });
        render();
      });
      body.append(
        el('div', { class: 'w-poem' }, [
          el('div', { class: 'w-poem-lines' }, item.lines.map((line) => el('div', { class: 'w-poem-line', text: line }))),
          el('div', { class: 'w-row w-between' }, [el('span', { class: 'w-hint', text: `《${item.title}》 ${item.author}` }), next])
        ])
      );
    };
    render();
  }
};

/* =========================================================
 * E27 每日一言（hitokoto；失败退本地句子）
 * ========================================================= */

const quote = {
  type: 'quote',
  name: '每日一言',
  icon: '💬',
  cat: '内容',
  desc: '一句话温暖今天（hitokoto 接口，失败用本地句子）（E27）',
  w: 2,
  configurable: false,
  clearable: true,
  mount(body, api) {
    let alive = true;
    const d = () => api.widget.data || {};
    const today = dateKey();

    const render = (loading) => {
      if (!alive) return;
      body.textContent = '';
      const cache = d().cache;
      if (!cache) {
        body.append(el('div', { class: 'w-empty', text: loading ? '正在获取…' : '暂无内容' }));
        return;
      }
      const next = btn('换一句', 'w-btn w-btn-xs', () => load(true));
      body.append(
        el('div', { class: 'w-quote' }, [
          el('div', { class: 'w-quote-text', text: cache.text }),
          el('div', { class: 'w-row w-between' }, [el('span', { class: 'w-hint', text: `— ${cache.from || '佚名'}${cache.src === 'local' ? ' · 本地' : ''}` }), next])
        ])
      );
    };

    const load = async (force) => {
      const cache = d().cache;
      if (!force && cache && cache.date === today) {
        render();
        return;
      }
      render(true);
      try {
        const res = await fetch('https://v1.hitokoto.cn/?encode=json', { cache: 'no-store' });
        if (!res.ok) throw new Error('bad');
        const j = await res.json();
        if (!j || !j.hitokoto) throw new Error('bad');
        if (!alive) return;
        api.save({ cache: { date: today, text: j.hitokoto, from: j.from || '佚名', src: 'hitokoto' } });
        render();
      } catch {
        if (!alive) return;
        const offset = Number(d().offset) || 0;
        const nextOffset = force ? offset + 1 : offset;
        const [text, from] = QUOTES[(((dayOfYear() + nextOffset) % QUOTES.length) + QUOTES.length) % QUOTES.length];
        api.save({ offset: nextOffset, cache: { date: today, text, from, src: 'local' } });
        render();
      }
    };

    render();
    load(false);
    return () => {
      alive = false;
    };
  }
};

/* =========================================================
 * E32 头像生成器
 * ========================================================= */

const avatar = {
  type: 'avatar',
  name: '头像生成器',
  icon: '🎨',
  cat: '创意',
  desc: '输入文字生成对称像素头像，可下载 SVG / PNG（E32）',
  w: 2,
  configurable: false,
  clearable: true,
  mount(body, api) {
    const d = () => api.widget.data || {};
    const render = () => {
      body.textContent = '';
      const text = d().text != null ? d().text : 'TinyTab';
      const variant = Number(d().variant) || 0;
      const svg = avatarSvg(text || 'TinyTab', variant);
      const preview = el('div', { class: 'w-avatar-preview', html: svg });
      const input = inputEl({ value: text, placeholder: '输入文字（昵称 / 关键词）', 'aria-label': '头像文字' });
      input.addEventListener('input', () => {
        api.save({ text: input.value });
        preview.innerHTML = avatarSvg(input.value || 'TinyTab', variant);
      });
      const dice = btn('🎲', 'w-btn w-btn-xs', () => {
        api.save({ variant: variant + 1 });
        render();
      });
      dice.title = '换一个样式';
      const currentText = () => input.value.trim() || 'TinyTab';
      const svgBtn = btn('SVG', 'w-btn w-btn-xs', () => {
        downloadText('tinytab-avatar.svg', avatarSvg(currentText(), variant), 'image/svg+xml');
      });
      const pngBtn = btn('PNG', 'w-btn w-btn-xs', () => {
        const img = new Image();
        const url = URL.createObjectURL(new Blob([avatarSvg(currentText(), variant)], { type: 'image/svg+xml' }));
        img.onload = () => {
          const canvas = document.createElement('canvas');
          canvas.width = 512;
          canvas.height = 512;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(img, 0, 0, 512, 512);
          URL.revokeObjectURL(url);
          canvas.toBlob((blob) => {
            if (!blob) return;
            const a = document.createElement('a');
            const u = URL.createObjectURL(blob);
            a.href = u;
            a.download = 'tinytab-avatar.png';
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(u), 2000);
          }, 'image/png');
        };
        img.src = url;
      });
      body.append(el('div', { class: 'w-avatar' }, [preview, el('div', { class: 'w-avatar-side' }, [input, el('div', { class: 'w-row w-gap-sm' }, [dice, svgBtn, pngBtn])])]));
    };
    render();
  }
};

/* =========================================================
 * E41 壁纸组件
 * ========================================================= */

const wallpaperWidget = {
  type: 'wallpaper',
  name: '壁纸组件',
  icon: '🖼️',
  cat: '外观',
  desc: '显示当前壁纸，一键换一张、收藏或打开壁纸库（E41）',
  w: 2,
  configurable: false,
  clearable: false,
  mount(body, api) {
    const render = () => {
      body.textContent = '';
      const cfg = store.get();
      const wp = cfg.settings.wallpaper || {};
      const thumb = el('div', { class: 'w-wp-thumb' });
      if (wp.type === 'image' && wp.value) thumb.style.backgroundImage = `url("${String(wp.value).replace(/["\\\n]/g, '')}")`;
      else if (wp.type === 'video') thumb.classList.add('is-video');
      else if (wp.type === 'color') thumb.style.background = wp.value;
      else thumb.style.backgroundImage = wp.value;
      const label = wallpaper.sourceLabel(wp.source || wp.type);
      const fav = !!wallpaper.isFavorite(wp.type === 'image' ? wp.value : '');
      const favBtn = btn(fav ? '★ 已收藏' : '☆ 收藏', 'w-btn w-btn-xs', () => {
        const ok = wallpaper.toggleFavoriteCurrent();
        toast(ok === 'added' ? '已加入壁纸收藏' : ok === 'removed' ? '已取消收藏' : '仅图片壁纸可收藏', 'info', 1600);
        render();
      });
      const rand = btn('换一张', 'w-btn w-btn-xs w-btn-primary', async () => {
        rand.disabled = true;
        rand.textContent = '换…';
        const ok = await wallpaper.randomWallpaper();
        if (!ok) {
          toast('换壁纸失败：壁纸源暂不可用', 'error', 2400);
          render();
        }
      });
      const open = btn('壁纸库', 'w-btn w-btn-xs', () => wallpaper.openWallpaperApp());
      body.append(
        el('div', { class: 'w-wp-widget' }, [
          thumb,
          el('div', { class: 'w-wp-info' }, [
            el('div', { class: 'w-wp-title', text: wp.title || (wp.type === 'image' ? wp.value.split('/').pop().split('?')[0] : `${label}壁纸`), title: wp.value || '' }),
            el('div', { class: 'w-hint', text: `来源：${label}${wp.auto && wp.auto.enabled ? ` · 每 ${wp.auto.minutes} 分钟自动切换` : ''}` }),
            el('div', { class: 'w-row w-gap-sm' }, [rand, favBtn, open])
          ])
        ])
      );
    };
    render();
    const unsub = store.subscribe((cfg, reason) => {
      if (reason === 'wallpaper' || reason === 'settings' || reason === 'remote' || reason === 'import') render();
    });
    return () => unsub();
  }
};

/* =========================================================
 * 汇总
 * ========================================================= */

export const LOCAL_WIDGETS = {
  memo,
  calendar,
  worldclock,
  todo,
  countdown,
  countdown1,
  offwork,
  holiday,
  habit,
  pomodoro,
  timestamp,
  rmb,
  converter,
  english,
  poem,
  quote,
  avatar,
  wallpaper: wallpaperWidget
};

export const WIDGETS = { ...LOCAL_WIDGETS, ...NET_WIDGETS };

export const WIDGET_CATS = ['时间', '效率', '联网', '内容', '工具', '创意', '外观'];

/** 组件商城列表用的元信息（E42） */
export const WIDGET_LIST = Object.values(WIDGETS).map((w) => ({
  type: w.type,
  name: w.name,
  icon: w.icon,
  cat: w.cat,
  desc: w.desc,
  w: w.w || 2,
  h: w.h || 1
}));

export function getWidgetDef(type) {
  return WIDGETS[type] || null;
}