/**
 * sidebar.js —— 侧边栏纵向分组（B13 / B14 自动隐藏由 body 类控制 / B20 主色由 --wp-tint 控制）
 */

import * as store from './store.js';
import { el } from './ui.js';

export function renderSidebar() {
  const nav = document.getElementById('sidebar');
  if (!nav) return;
  const cfg = store.get();
  nav.textContent = '';
  nav.setAttribute('aria-label', '侧边栏分组');
  for (const g of cfg.groups || []) {
    const active = g.id === cfg.activeGroupId;
    const item = el('button', {
      class: 'sb-item' + (active ? ' is-active' : ''),
      type: 'button',
      title: g.name,
      'aria-label': `切换到分组 ${g.name}`,
      'aria-current': active ? 'true' : 'false',
      dataset: { id: g.id }
    }, [
      el('span', { class: 'sb-dot', 'aria-hidden': 'true', text: String(g.name || '?').slice(0, 1) }),
      el('span', { class: 'sb-name', text: g.name })
    ]);
    item.addEventListener('click', () => store.setActiveGroup(g.id));
    nav.append(item);
  }
}

export function initSidebar() {
  renderSidebar();
  ensureHotZone();
}

/** B14 自动隐藏：屏幕左边缘热区 hover 时滑出侧边栏 */
function ensureHotZone() {
  if (document.querySelector('.sidebar-hot')) return;
  const hot = el('div', { class: 'sidebar-hot', 'aria-hidden': 'true' });
  document.body.append(hot);
  const nav = document.getElementById('sidebar');
  let hideTimer = 0;
  const reveal = () => {
    clearTimeout(hideTimer);
    if (nav) nav.classList.add('is-revealed');
  };
  const scheduleHide = () => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (nav) nav.classList.remove('is-revealed');
    }, 380);
  };
  hot.addEventListener('mouseenter', reveal);
  hot.addEventListener('pointerenter', reveal);
  if (nav) {
    nav.addEventListener('mouseenter', () => clearTimeout(hideTimer));
    nav.addEventListener('mouseleave', scheduleHide);
    nav.addEventListener('focusin', reveal);
    nav.addEventListener('focusout', scheduleHide);
    nav.addEventListener('click', (e) => {
      if (e.target.closest('.sb-item')) scheduleHide();
    });
  }
}