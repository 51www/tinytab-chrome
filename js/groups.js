/**
 * groups.js —— 分组条
 * B7 分组多页、B8 分组增删改、B4 拖到分组
 */

import * as store from './store.js';
import { el, svgIcon, toast } from './ui.js';
import { openMenu } from './menu.js';
import { openPrompt } from './prompt.js';

function isDraggingSomething(e) {
  const types = e.dataTransfer ? Array.from(e.dataTransfer.types) : [];
  return types.includes('text/plain');
}

function createGroup() {
  openPrompt({
    title: '新建分组',
    label: '分组名称',
    placeholder: '例如 开发 / 阅读 / 摸鱼',
    confirmText: '创建',
    onConfirm: (name) => {
      const id = store.addGroup(name);
      store.setActiveGroup(id);
      toast(`已创建「${name}」`);
    }
  });
}

function groupMenu(event, group) {
  const cfg = store.get();
  const isDefault = group.id === store.DEFAULT_GROUP_ID;
  const idx = cfg.groups.findIndex((g) => g.id === group.id);
  openMenu(event.clientX, event.clientY, [
    {
      label: '重命名',
      kbd: 'F2',
      onSelect: () => {
        openPrompt({
          title: '重命名分组',
          label: '分组名称',
          value: group.name,
          confirmText: '保存',
          onConfirm: (name) => store.renameGroup(group.id, name)
        });
      }
    },
    { sep: true },
    {
      label: '左移分组',
      disabled: idx <= 0,
      onSelect: () => {
        store.shiftGroup(group.id, -1);
        toast('分组顺序已更新');
      }
    },
    {
      label: '右移分组',
      disabled: idx >= cfg.groups.length - 1,
      onSelect: () => {
        store.shiftGroup(group.id, 1);
        toast('分组顺序已更新');
      }
    },
    { sep: true },
    {
      label: '清空分组内的图标',
      disabled: !cfg.links.some((l) => l.groupId === group.id),
      onSelect: () => {
        const victims = cfg.links.filter((l) => l.groupId === group.id);
        victims.forEach((l) => store.removeLink(l.id));
        toast(`已清空 ${victims.length} 个图标`);
      }
    },
    { sep: true },
    {
      label: isDefault ? '默认分组不可删除' : '删除分组',
      danger: !isDefault,
      disabled: isDefault || cfg.groups.length <= 1,
      onSelect: () => {
        if (store.removeGroup(group.id)) toast(`已删除「${group.name}」，图标已移到「常用」`);
      }
    }
  ]);
}

export function renderGroups() {
  const nav = document.getElementById('groups');
  if (!nav) return;
  const cfg = store.get();
  nav.textContent = '';

  for (const group of cfg.groups) {
    const tab = el('button', {
      class: 'group-tab',
      type: 'button',
      role: 'tab',
      'aria-selected': String(group.id === cfg.activeGroupId),
      dataset: { id: group.id },
      text: group.name
    });

    tab.addEventListener('click', () => store.setActiveGroup(group.id));
    tab.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      groupMenu(e, group);
    });

    tab.addEventListener('dragover', (e) => {
      if (!isDraggingSomething(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      tab.classList.add('drop-target');
    });
    tab.addEventListener('dragleave', () => tab.classList.remove('drop-target'));
    tab.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      tab.classList.remove('drop-target');
      const id = e.dataTransfer.getData('text/plain');
      if (!id) return;
      store.moveLink(id, group.id, null);
      toast(`已移到「${group.name}」`);
    });

    nav.append(tab);
  }

  const addBtn = el('button', {
    class: 'group-add',
    type: 'button',
    'aria-label': '新建分组',
    title: '新建分组',
    html: svgIcon('plus', 13)
  });
  addBtn.addEventListener('click', createGroup);
  nav.append(addBtn);
}
