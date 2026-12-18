/** menu.js —— 通用右键菜单 */

import { el } from './ui.js';

let open = false;

export function closeMenu() {
  const node = document.getElementById('menu');
  if (!node || node.hidden) return;
  node.classList.remove('is-open');
  open = false;
  setTimeout(() => {
    if (!open) node.hidden = true;
  }, 130);
}

/**
 * @param {number} x
 * @param {number} y
 * @param {Array<{label?:string, kbd?:string, danger?:boolean, disabled?:boolean, sep?:boolean, onSelect?:Function}>} items
 */
export function openMenu(x, y, items) {
  const node = document.getElementById('menu');
  if (!node) return;

  node.textContent = '';
  for (const item of items) {
    if (item.sep) {
      node.append(el('div', { class: 'menu-sep' }));
      continue;
    }
    const btn = el(
      'button',
      {
        class: 'menu-item' + (item.danger ? ' is-danger' : ''),
        type: 'button',
        role: 'menuitem'
      },
      [el('span', { text: item.label }), item.kbd ? el('kbd', { text: item.kbd }) : null]
    );
    if (item.disabled) btn.disabled = true;
    btn.addEventListener('click', () => {
      closeMenu();
      if (!item.disabled && typeof item.onSelect === 'function') item.onSelect();
    });
    node.append(btn);
  }

  node.hidden = false;
  node.style.left = '0px';
  node.style.top = '0px';
  const rect = node.getBoundingClientRect();
  const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
  node.style.left = `${left}px`;
  node.style.top = `${top}px`;
  open = true;
  void node.offsetWidth;
  node.classList.add('is-open');

  const first = node.querySelector('.menu-item:not([disabled])');
  if (first) first.focus({ preventScroll: true });
}

export function initMenu() {
  const node = document.getElementById('menu');
  if (!node) return;

  document.addEventListener('pointerdown', (e) => {
    if (!open) return;
    if (!node.contains(e.target)) closeMenu();
  });
  document.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeMenu();
    }
  });
  window.addEventListener('blur', closeMenu);
  window.addEventListener('resize', closeMenu);
  document.addEventListener('scroll', closeMenu, true);

  // 菜单内上下键切换
  node.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = [...node.querySelectorAll('.menu-item:not([disabled])')];
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement);
    const next = e.key === 'ArrowDown' ? idx + 1 : idx - 1;
    items[(next + items.length) % items.length].focus();
  });
}
