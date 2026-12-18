/**
 * dialog.js —— 添加 / 编辑链接弹窗（含图标定制）
 * C1 右键添加、C2 按站点名搜索添加、C5 重新获取图标、C6 图标库、C8/C9 上传图片/SVG、
 * C10 背景色（含透明）、C11 尺寸、C12 横条宽度、C15 编辑、C23 图标二次编辑
 */

import * as store from './store.js';
import { searchSites } from './sites.js';
import { el, svgIcon, toast } from './ui.js';
import { paintIcon } from './icons.js';
import { ICON_CATEGORIES, LIB_ICONS, libIconSvg } from './iconlib.js';

let lastFocus = null;
let editing = null;

const modalEl = () => document.getElementById('modal');
const backdropEl = () => document.getElementById('modal-backdrop');

const BG_COLORS = ['#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#16a34a', '#0d9488', '#334155'];

function trapFocus(container) {
  container.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const focusable = [
      ...container.querySelectorAll(
        'button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )
    ].filter((n) => n.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });
}

export function closeModal() {
  const modal = modalEl();
  const backdrop = backdropEl();
  if (!modal || !modal.classList.contains('is-open')) return;
  modal.classList.remove('is-open', 'wide');
  if (backdrop) backdrop.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  setTimeout(() => {
    if (!modal.classList.contains('is-open')) {
      modal.hidden = true;
      modal.textContent = '';
    }
  }, 200);
  if (lastFocus && typeof lastFocus.focus === 'function') {
    lastFocus.focus({ preventScroll: true });
  }
  lastFocus = null;
  editing = null;
}

/** 读本地图片并等比缩到最长边 96px 的 PNG dataURL */
function imageFileToIcon(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取失败'));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 96;
        const side = Math.max(img.width, img.height) || 1;
        const scale = Math.min(1, max / side);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        try {
          resolve(canvas.toDataURL('image/png'));
        } catch (err) {
          reject(new Error('图片转换失败'));
        }
      };
      img.onerror = () => reject(new Error('不是有效的图片'));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/**
 * @param {{mode?:'add'|'edit', link?:object, prefill?:{url?:string,title?:string}}} opts
 */
export function openLinkDialog({ mode = 'add', link = null, prefill = null } = {}) {
  const modal = modalEl();
  const backdrop = backdropEl();
  if (!modal) return;

  editing = mode === 'edit' ? link : null;
  lastFocus = document.activeElement;

  const isEdit = mode === 'edit';
  const cfg = store.get();
  const groupId = (link && link.groupId) || cfg.activeGroupId;

  const draft = {
    icon: store.normalizeIcon(link ? link.icon : {})
  };

  const nameInput = el('input', {
    class: 'field',
    id: 'dlg-name',
    type: 'text',
    maxlength: '60',
    placeholder: '例如 GitHub',
    value: link ? link.title : (prefill && prefill.title) || ''
  });

  const urlInput = el('input', {
    class: 'field',
    id: 'dlg-url',
    type: 'text',
    spellcheck: 'false',
    placeholder: 'github.com 或完整 URL',
    value: link ? link.url : (prefill && prefill.url) || ''
  });

  const groupSelect = el(
    'select',
    { class: 'field', id: 'dlg-group' },
    store.get().groups.map((g) =>
      el('option', { value: g.id, selected: g.id === groupId ? true : undefined, text: g.name })
    )
  );

  const errorNode = el('p', { class: 'field-error' });

  /* ---------- 站点库（仅添加时） ---------- */

  const siteList = el('div', { class: 'site-list' });
  const siteSearch = el('input', {
    class: 'field',
    id: 'dlg-site',
    type: 'text',
    spellcheck: 'false',
    placeholder: '搜站点名快速填充：github / 知乎 / 翻译'
  });

  const renderSites = (keyword = '') => {
    siteList.textContent = '';
    const list = searchSites(keyword, 30);
    if (!list.length) {
      siteList.append(el('p', { class: 'row-desc', text: '没有匹配的站点，直接填名称和网址即可' }));
      return;
    }
    for (const site of list) {
      const mini = el('span', { class: 'mini' });
      paintIcon(mini, { title: site.name, url: site.url, icon: {} });
      const btn = el(
        'button',
        { class: 'site-item', type: 'button', title: site.url },
        [mini, el('span', { text: site.name })]
      );
      btn.addEventListener('click', () => {
        nameInput.value = site.name;
        urlInput.value = site.url;
        errorNode.textContent = '';
        siteSearch.value = '';
        renderSites('');
        renderPreview();
        urlInput.focus();
      });
      siteList.append(btn);
    }
  };

  if (!isEdit) renderSites('');
  siteSearch.addEventListener('input', () => renderSites(siteSearch.value));

  /* ---------- 预览 ---------- */

  const previewIcon = el('span', { class: 'icon' });
  const previewLabel = el('span', { class: 'label' });
  const previewTile = el('div', { class: 'icon-preview tile' }, [previewIcon, previewLabel]);

  const renderPreview = () => {
    const rawUrl = urlInput.value.trim();
    const url = rawUrl ? store.normalizeUrl(rawUrl) : 'https://example.com';
    const title = nameInput.value.trim() || store.titleFromUrl(url);
    const sizeKey = draft.icon.size || cfg.settings.iconScale || 'md';
    previewTile.className = `icon-preview tile size-${sizeKey}` + (draft.icon.width === 2 ? ' wide' : '');
    paintIcon(previewIcon, { title, url, icon: draft.icon });
    previewLabel.textContent = title;
  };

  /* ---------- 分段控件 ---------- */

  const makeSeg = (options, current, onChange) => {
    const wrap = el('div', { class: 'segmented' });
    const buttons = options.map((o) => {
      const b = el('button', {
        type: 'button',
        class: o.value === current ? 'is-active' : '',
        'aria-pressed': String(o.value === current),
        text: o.label,
        dataset: { value: String(o.value) }
      });
      b.addEventListener('click', () => {
        buttons.forEach((x) => {
          x.classList.toggle('is-active', x === b);
          x.setAttribute('aria-pressed', String(x === b));
        });
        onChange(o.value);
      });
      wrap.append(b);
      return b;
    });
    return wrap;
  };

  /* ---------- 图标来源 tabs ---------- */

  const tabOf = (type) => (type === 'image' || type === 'svg' ? 'upload' : type || 'auto');
  let activeTab = tabOf(draft.icon.type);
  let activeCat = ICON_CATEGORIES[0].id;
  const tabBody = el('div', { class: 'icon-tab-body' });

  const renderTab = () => {
    tabBody.textContent = '';
    if (activeTab === 'auto') {
      tabBody.append(
        el('p', {
          class: 'row-desc',
          text: '使用浏览器本地缓存的站点图标（不联网下载）。站点没有图标时自动显示文字图标。'
        }),
        el('div', { class: 'btn-row' }, [
          el('button', {
            type: 'button',
            class: 'btn',
            html: `${svgIcon('refresh', 14)}<span>重新获取图标</span>`,
            onclick: () => {
              draft.icon.type = 'auto';
              draft.icon.value = '';
              draft.icon.zoom = 100;
              renderPreview();
              renderTab();
              renderAppearance();
              toast('已切换为自动图标');
            }
          })
        ])
      );
      return;
    }

    if (activeTab === 'text') {
      const input = el('input', {
        class: 'field',
        id: 'dlg-icon-text',
        type: 'text',
        maxlength: '4',
        placeholder: '1–4 个字符，留空取名称首字',
        value: draft.icon.value || ''
      });
      input.addEventListener('input', () => {
        draft.icon.type = 'text';
        draft.icon.value = input.value.trim().slice(0, 4);
        renderPreview();
      });
      tabBody.append(
        el('div', { class: 'field-group' }, [
          el('label', { class: 'field-label', for: 'dlg-icon-text', text: '文字或 Emoji' }),
          input
        ])
      );
      return;
    }

    if (activeTab === 'lib') {
      const chips = el('div', { class: 'lib-cats' });
      const grid = el('div', { class: 'icon-grid' });

      const paintGrid = () => {
        grid.textContent = '';
        const cat = ICON_CATEGORIES.find((c) => c.id === activeCat) || ICON_CATEGORIES[0];
        for (const id of cat.ids) {
          const meta = LIB_ICONS[id];
          if (!meta) continue;
          const b = el('button', {
            type: 'button',
            class: 'lib-item' + (draft.icon.type === 'lib' && draft.icon.value === id ? ' is-active' : ''),
            title: meta.name,
            'aria-label': meta.name,
            html: libIconSvg(id, 20)
          });
          b.addEventListener('click', () => {
            draft.icon.type = 'lib';
            draft.icon.value = id;
            grid.querySelectorAll('.lib-item').forEach((x) => x.classList.toggle('is-active', x === b));
            renderPreview();
          });
          grid.append(b);
        }
      };

      for (const cat of ICON_CATEGORIES) {
        const chip = el('button', {
          type: 'button',
          class: 'chip' + (cat.id === activeCat ? ' is-active' : ''),
          text: cat.name
        });
        chip.addEventListener('click', () => {
          activeCat = cat.id;
          chips.querySelectorAll('.chip').forEach((x) => x.classList.toggle('is-active', x === chip));
          paintGrid();
        });
        chips.append(chip);
      }
      paintGrid();
      tabBody.append(chips, grid);
      return;
    }

    // upload
    const status = el('p', { class: 'row-desc' });
    const updateStatus = () => {
      if (draft.icon.type === 'image') {
        status.textContent = `已选择图片图标（${Math.round(draft.icon.value.length * 0.75 / 1024)} KB）`;
      } else if (draft.icon.type === 'svg') {
        status.textContent = '已选择 SVG 图标';
      } else {
        status.textContent = '支持 PNG / JPG / WebP（自动压缩到 96px 内）或 SVG（≤ 30KB），仅保存在本地配置里。';
      }
    };

    const imgInput = el('input', {
      type: 'file',
      accept: 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml',
      class: 'visually-hidden',
      id: 'dlg-icon-file'
    });
    imgInput.addEventListener('change', async () => {
      const file = imgInput.files && imgInput.files[0];
      if (!file) return;
      try {
        if (file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)) {
          const text = await file.text();
          if (text.length > 30 * 1024) throw new Error('SVG 超过 30KB，请先精简');
          if (!/<svg[\s>]/i.test(text)) throw new Error('不是有效的 SVG 文件');
          draft.icon.type = 'svg';
          draft.icon.value = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
        } else {
          if (file.size > 4 * 1024 * 1024) throw new Error('图片超过 4MB');
          const dataUrl = await imageFileToIcon(file);
          draft.icon.type = 'image';
          draft.icon.value = dataUrl;
        }
        updateStatus();
        renderPreview();
      } catch (err) {
        toast(err.message || '图标读取失败', 'error');
      }
      imgInput.value = '';
    });

    const svgInput = el('input', {
      type: 'file',
      accept: '.svg,image/svg+xml',
      class: 'visually-hidden',
      id: 'dlg-icon-svg'
    });
    svgInput.addEventListener('change', async () => {
      const file = svgInput.files && svgInput.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        if (text.length > 30 * 1024) throw new Error('SVG 超过 30KB，请先精简');
        if (!/<svg[\s>]/i.test(text)) throw new Error('不是有效的 SVG 文件');
        draft.icon.type = 'svg';
        draft.icon.value = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
        updateStatus();
        renderPreview();
      } catch (err) {
        toast(err.message || 'SVG 读取失败', 'error');
      }
      svgInput.value = '';
    });

    updateStatus();
    tabBody.append(
      status,
      el('div', { class: 'btn-row' }, [
        el('button', {
          type: 'button',
          class: 'btn',
          html: `${svgIcon('upload', 14)}<span>上传图片</span>`,
          onclick: () => imgInput.click()
        }),
        el('button', {
          type: 'button',
          class: 'btn',
          html: `${svgIcon('upload', 14)}<span>上传 SVG</span>`,
          onclick: () => svgInput.click()
        })
      ]),
      imgInput,
      svgInput
    );
  };

  const TABS = [
    { id: 'auto', label: '自动' },
    { id: 'text', label: '文字' },
    { id: 'lib', label: '图标库' },
    { id: 'upload', label: '上传' }
  ];
  const tabBar = el('div', { class: 'icon-tabs', role: 'tablist' });
  const tabButtons = TABS.map((t) => {
    const b = el('button', {
      type: 'button',
      role: 'tab',
      class: 'icon-tab' + (t.id === activeTab ? ' is-active' : ''),
      text: t.label
    });
    b.addEventListener('click', () => {
      activeTab = t.id;
      tabButtons.forEach((x) => x.classList.toggle('is-active', x === b));
      renderTab();
    });
    tabBar.append(b);
    return b;
  });

  /* ---------- 外观：尺寸 / 宽度 / 缩放 / 背景 ---------- */

  const appearanceBox = el('div', { class: 'icon-appearance' });

  const renderAppearance = () => {
    appearanceBox.textContent = '';
    const ic = draft.icon;

    const sizeSeg = makeSeg(
      [
        { value: '', label: '默认' },
        { value: 'sm', label: '小' },
        { value: 'md', label: '中' },
        { value: 'lg', label: '大' }
      ],
      ic.size,
      (v) => {
        ic.size = v;
        renderPreview();
      }
    );

    const widthSeg = makeSeg(
      [
        { value: 1, label: '标准' },
        { value: 2, label: '横条' }
      ],
      ic.width,
      (v) => {
        ic.width = Number(v);
        renderPreview();
      }
    );

    const zoomVal = el('span', { class: 'mono zoom-val', text: `${ic.zoom}%` });
    const zoom = el('input', {
      type: 'range',
      class: 'field',
      min: '60',
      max: '160',
      step: '5',
      value: String(ic.zoom),
      'aria-label': '图标缩放'
    });
    zoom.addEventListener('input', () => {
      ic.zoom = Number(zoom.value);
      zoomVal.textContent = `${ic.zoom}%`;
      renderPreview();
    });

    const swatches = el('div', { class: 'swatches' });
    const mkSwatch = (value, label, extraClass) => {
      const b = el('button', {
        type: 'button',
        class: 'swatch ' + extraClass + (ic.bg === value ? ' is-active' : ''),
        title: label,
        'aria-label': label,
        style: value && value !== 'transparent' ? `background:${value}` : ''
      });
      b.addEventListener('click', () => {
        ic.bg = value;
        swatches.querySelectorAll('.swatch').forEach((x) => x.classList.toggle('is-active', x === b));
        renderPreview();
      });
      swatches.append(b);
    };
    mkSwatch('', '自动', 'swatch-auto');
    mkSwatch('transparent', '透明', 'swatch-transparent');
    BG_COLORS.forEach((c, i) => mkSwatch(c, `背景色 ${i + 1}`, ''));

    const row = (label, ...nodes) => el('div', { class: 'appearance-row' }, [el('span', { class: 'appearance-label', text: label }), ...nodes]);

    appearanceBox.append(
      row('尺寸', sizeSeg),
      row('宽度', widthSeg),
      row('缩放', el('div', { class: 'zoom-wrap' }, [zoom, zoomVal])),
      row('背景', swatches)
    );
  };

  /* ---------- 保存 ---------- */

  const save = () => {
    const url = store.normalizeUrl(urlInput.value);
    if (!url) {
      errorNode.textContent = '请填写网址';
      urlInput.focus();
      return;
    }
    try {
      // eslint-disable-next-line no-new
      new URL(url);
    } catch {
      errorNode.textContent = '网址格式不正确，例如 https://github.com';
      urlInput.focus();
      return;
    }
    const title = nameInput.value.trim() || store.titleFromUrl(url);
    const icon = store.normalizeIcon(draft.icon);

    if (editing) {
      store.updateLink(editing.id, { title, url, groupId: groupSelect.value, icon });
      toast('已更新');
    } else {
      store.addLink({ title, url, groupId: groupSelect.value, icon });
      toast('已添加');
    }
    closeModal();
  };

  const head = el('div', { class: 'modal-head' }, [
    el('h2', { class: 'modal-title', text: isEdit ? '编辑链接' : '添加链接' }),
    el('button', {
      class: 'icon-btn',
      type: 'button',
      'aria-label': '关闭',
      html: svgIcon('close', 16),
      onclick: closeModal
    })
  ]);

  const body = el('div', { class: 'modal-body' }, [
    isEdit
      ? null
      : el('div', { class: 'field-group' }, [
          el('label', { class: 'field-label', for: 'dlg-site', text: '站点库' }),
          el('div', { class: 'site-search' }, [siteSearch]),
          siteList
        ]),
    el('div', { class: 'field-group' }, [
      el('label', { class: 'field-label', for: 'dlg-name', text: '名称' }),
      nameInput
    ]),
    el('div', { class: 'field-group' }, [
      el('label', { class: 'field-label', for: 'dlg-url', text: '网址' }),
      urlInput
    ]),
    el('div', { class: 'field-group' }, [
      el('label', { class: 'field-label', for: 'dlg-group', text: '分组' }),
      groupSelect
    ]),
    el('div', { class: 'field-group icon-field' }, [
      el('span', { class: 'field-label', text: '图标' }),
      el('div', { class: 'icon-editor' }, [
        el('div', { class: 'icon-preview-col' }, [previewTile, el('span', { class: 'row-desc', text: '预览' })]),
        el('div', { class: 'icon-editor-main' }, [tabBar, tabBody])
      ]),
      appearanceBox
    ]),
    errorNode
  ]);

  const foot = el('div', { class: 'modal-foot' }, [
    el('span', { class: 'mono', text: isEdit ? 'Enter 保存 · Esc 取消' : 'Enter 添加 · Esc 取消' }),
    el('div', { class: 'btn-row', style: 'margin-top:0' }, [
      el('button', { class: 'btn', type: 'button', text: '取消', onclick: closeModal }),
      el('button', { class: 'btn btn-primary', type: 'button', text: isEdit ? '保存' : '添加', onclick: save })
    ])
  ]);

  const form = el('form', { class: 'modal-form' }, [body, foot]);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    save();
  });

  nameInput.addEventListener('input', renderPreview);
  urlInput.addEventListener('input', renderPreview);

  renderPreview();
  renderTab();
  renderAppearance();

  modal.textContent = '';
  modal.classList.add('wide');
  modal.append(head, form);
  modal.hidden = false;
  modal.setAttribute('aria-hidden', 'false');
  backdrop.hidden = false;
  // 强制一次布局，保证过渡从初始状态开始（也避免依赖 rAF 是否被调度）
  void modal.offsetWidth;
  modal.classList.add('is-open');
  backdrop.classList.add('is-open');

  trapFocus(modal);
  const firstInput = isEdit ? nameInput : siteSearch;
  setTimeout(() => firstInput.focus({ preventScroll: true }), 40);

  if (backdrop && !backdrop.dataset.bound) {
    backdrop.dataset.bound = '1';
    backdrop.addEventListener('click', closeModal);
  }
}

/** 全局 Esc / Enter 处理在 main.js 统一挂载，这里只导出状态查询 */
export function isModalOpen() {
  const modal = modalEl();
  return !!modal && modal.classList.contains('is-open');
}