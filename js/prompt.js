/** prompt.js —— 单行输入弹窗（新建/重命名分组等） */

import { el, svgIcon } from './ui.js';

let lastFocus = null;

function close() {
  const modal = document.getElementById('modal');
  const backdrop = document.getElementById('modal-backdrop');
  if (!modal || !modal.classList.contains('is-open')) return;
  modal.classList.remove('is-open');
  if (backdrop) backdrop.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  setTimeout(() => {
    if (!modal.classList.contains('is-open')) {
      modal.hidden = true;
      modal.textContent = '';
    }
  }, 200);
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  lastFocus = null;
}

export function openPrompt({
  title = '输入',
  label = '',
  value = '',
  placeholder = '',
  confirmText = '确定',
  onConfirm
} = {}) {
  const modal = document.getElementById('modal');
  const backdrop = document.getElementById('modal-backdrop');
  if (!modal) return;

  lastFocus = document.activeElement;

  const input = el('input', {
    class: 'field',
    id: 'prompt-input',
    type: 'text',
    maxlength: '24',
    placeholder,
    value
  });

  const submit = () => {
    const text = input.value.trim();
    if (!text) {
      input.focus();
      return;
    }
    close();
    if (typeof onConfirm === 'function') onConfirm(text);
  };

  const form = el('form', {}, [
    el('div', { class: 'modal-head' }, [
      el('h2', { class: 'modal-title', text: title }),
      el('button', {
        class: 'icon-btn',
        type: 'button',
        'aria-label': '关闭',
        html: svgIcon('close', 16),
        onclick: close
      })
    ]),
    el('div', { class: 'field-group' }, [
      label ? el('label', { class: 'field-label', for: 'prompt-input', text: label }) : null,
      input
    ]),
    el('div', { class: 'modal-foot' }, [
      el('span', { class: 'mono', text: 'Enter 确认 · Esc 取消' }),
      el('div', { class: 'btn-row', style: 'margin-top:0' }, [
        el('button', { class: 'btn', type: 'button', text: '取消', onclick: close }),
        el('button', { class: 'btn btn-primary', type: 'submit', text: confirmText })
      ])
    ])
  ]);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit();
  });

  modal.textContent = '';
  modal.append(form);
  modal.hidden = false;
  modal.setAttribute('aria-hidden', 'false');
  backdrop.hidden = false;
  void modal.offsetWidth;
  modal.classList.add('is-open');
  backdrop.classList.add('is-open');

  if (!backdrop.dataset.promptBound) {
    backdrop.dataset.promptBound = '1';
    backdrop.addEventListener('click', close);
  }

  setTimeout(() => {
    input.focus();
    input.select();
  }, 40);
}

export function closePrompt() {
  close();
}
