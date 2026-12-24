<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { VaultNode } from '../../../shared/vault'
import {
  chooseVaultAction,
  createFolderAction,
  createNoteAction,
  copyFileAction,
  deleteSelectedAction,
  openNoteAction,
  openTodayNoteAction,
  pasteClipboardAction,
  renameSelectedAction,
  revealInExplorerAction,
  toggleExpandAction,
  workspace
} from '../workspace'

interface FlatRow {
  node: VaultNode
  depth: number
}

// 当前激活文件变化时（含快速打开深层文件自动展开后），确保左侧高亮项在可视区域内
watch(
  () => workspace.activeFilePath,
  () => {
    nextTick(() => {
      document.querySelector('.sidebar .file-item.active')?.scrollIntoView({ block: 'nearest' })
    })
  }
)

// 树按展开状态压扁成带深度的列表，避免写递归组件
const visibleRows = computed<FlatRow[]>(() => {
  const result: FlatRow[] = []
  const expanded = new Set(workspace.expandedPaths)
  const walk = (list: VaultNode[], depth: number): void => {
    for (const node of list) {
      result.push({ node, depth })
      if (node.isDirectory && node.children && expanded.has(node.fullPath)) {
        walk(node.children, depth + 1)
      }
    }
  }
  walk(workspace.nodes, 0)
  return result
})

const vaultName = computed<string>(() => {
  if (!workspace.rootPath) return '未打开仓库'
  return workspace.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? workspace.rootPath
})

const canEditSelected = computed<boolean>(
  () => Boolean(workspace.selectedItemPath) && workspace.selectedItemPath !== workspace.rootPath
)

function handleRowClick(node: VaultNode): void {
  workspace.selectedItemPath = node.fullPath
  if (node.isDirectory) {
    toggleExpandAction(node.fullPath)
  } else {
    void openNoteAction(node.fullPath)
  }
}

// ---------- 右键上下文菜单 ----------
const contextMenu = reactive({
  visible: false,
  x: 0,
  y: 0,
  targetPath: null as string | null, // null 表示列表空白处右键（仅在根目录新建/粘贴）
  targetIsDir: false,
  canPaste: false
})
const menuRef = ref<HTMLUListElement | null>(null)

function openContextMenu(node: VaultNode | null, event: MouseEvent): void {
  event.preventDefault()
  contextMenu.targetPath = node ? node.fullPath : null
  contextMenu.targetIsDir = node ? node.isDirectory : false
  contextMenu.canPaste = false
  // 行右键先选中目标行以复用现有动作；空白处设为 null 让 resolveCreateDir 返回根目录
  workspace.selectedItemPath = node ? node.fullPath : null
  contextMenu.x = event.clientX
  contextMenu.y = event.clientY
  contextMenu.visible = true

  // 异步查询系统剪贴板里是否有文件，动态控制「粘贴」是否可点
  void window.api
    .hasClipboardFiles()
    .then((has) => {
      if (contextMenu.visible) contextMenu.canPaste = has
    })
    .catch(() => {
      if (contextMenu.visible) contextMenu.canPaste = false
    })

  nextTick(() => {
    const el = menuRef.value
    if (!el) return
    const rect = el.getBoundingClientRect()
    const maxX = Math.max(8, window.innerWidth - rect.width - 8)
    const maxY = Math.max(8, window.innerHeight - rect.height - 8)
    contextMenu.x = Math.min(Math.max(8, contextMenu.x), maxX)
    contextMenu.y = Math.min(Math.max(8, contextMenu.y), maxY)
  })
}

function closeContextMenu(): void {
  contextMenu.visible = false
}

type MenuActionKind = 'createNote' | 'createFolder' | 'rename' | 'delete'

async function runContextMenuAction(kind: MenuActionKind): Promise<void> {
  const target = contextMenu.targetPath
  closeContextMenu()
  // 执行前恢复菜单目标为当前选中项（防止打开菜单期间选中态变化）
  workspace.selectedItemPath = target
  if (kind === 'createNote') await createNoteAction()
  else if (kind === 'createFolder') await createFolderAction()
  else if (kind === 'rename') await renameSelectedAction()
  else if (kind === 'delete') await deleteSelectedAction()
}

function onMenuCopy(): void {
  const target = contextMenu.targetPath
  const isDir = contextMenu.targetIsDir
  closeContextMenu()
  if (target && !isDir) void copyFileAction(target)
}

function onMenuPaste(): void {
  if (!contextMenu.canPaste) return
  const target = contextMenu.targetPath // 空白处为 null -> 根目录；文件夹 -> 文件夹内；文件 -> 同级目录
  closeContextMenu()
  void pasteClipboardAction(target)
}

function onMenuReveal(): void {
  const target = contextMenu.targetPath
  closeContextMenu()
  if (target) void revealInExplorerAction(target)
}

function onWindowMouseDownForMenu(e: MouseEvent): void {
  if (!contextMenu.visible) return
  const menuEl = menuRef.value
  if (menuEl && e.target instanceof Node && menuEl.contains(e.target)) return
  closeContextMenu()
}

function onWindowKeydownForMenu(e: KeyboardEvent): void {
  if (contextMenu.visible && e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    closeContextMenu()
  }
}

watch(
  () => workspace.rootPath,
  () => closeContextMenu()
)

onMounted(() => {
  window.addEventListener('mousedown', onWindowMouseDownForMenu, true)
  window.addEventListener('keydown', onWindowKeydownForMenu, true)
  window.addEventListener('blur', closeContextMenu)
})

onBeforeUnmount(() => {
  window.removeEventListener('mousedown', onWindowMouseDownForMenu, true)
  window.removeEventListener('keydown', onWindowKeydownForMenu, true)
  window.removeEventListener('blur', closeContextMenu)
})
</script>

<template>
  <aside class="sidebar">
    <div class="vault-bar">
      <span class="vault-name" :title="workspace.rootPath ?? ''">{{ vaultName }}</span>
      <button
        class="small-btn"
        type="button"
        :disabled="workspace.loadingNote"
        @click="chooseVaultAction"
      >
        切换仓库
      </button>
    </div>

    <div class="toolbar">
      <button
        class="tool-btn"
        type="button"
        :disabled="!workspace.rootPath"
        title="在选中文件夹（或根目录）下新建笔记"
        @click="createNoteAction"
      >
        ＋ 笔记
      </button>
      <button
        class="tool-btn"
        type="button"
        :disabled="!workspace.rootPath"
        title="在选中文件夹（或根目录）下新建文件夹"
        @click="createFolderAction"
      >
        ＋ 文件夹
      </button>
      <button
        class="tool-btn"
        type="button"
        :disabled="!canEditSelected"
        title="重命名当前选中的文件或文件夹"
        @click="renameSelectedAction"
      >
        重命名
      </button>
      <button
        class="tool-btn danger"
        type="button"
        :disabled="!canEditSelected"
        title="移入 Windows 系统回收站（可还原）"
        @click="deleteSelectedAction"
      >
        删除
      </button>
      <button
        class="tool-btn today-btn"
        type="button"
        :disabled="!workspace.rootPath"
        title="打开或新建今日日记（YYYY-MM-DD.md，保存在仓库根目录）"
        @click="openTodayNoteAction"
      >
        今日
      </button>
    </div>

    <ul class="file-list" @contextmenu="openContextMenu(null, $event)">
      <li v-if="!workspace.rootPath" class="empty-tip">
        尚未打开仓库。点击上方「切换仓库」选择一个本地文件夹。
      </li>
      <li v-else-if="visibleRows.length === 0" class="empty-tip">仓库内暂无笔记</li>

      <template v-else>
        <li
          v-for="row in visibleRows"
          :key="row.node.fullPath"
          class="file-item"
          :class="{
            folder: row.node.isDirectory,
            selected: row.node.fullPath === workspace.selectedItemPath,
            active: row.node.fullPath === workspace.activeFilePath
          }"
          :style="{ paddingLeft: 10 + row.depth * 16 + 'px' }"
          :title="row.node.fullPath"
          @click="handleRowClick(row.node)"
          @contextmenu.stop="openContextMenu(row.node, $event)"
        >
          <span v-if="row.node.isDirectory" class="arrow-icon">
            {{ workspace.expandedPaths.includes(row.node.fullPath) ? '▾' : '▸' }}
          </span>
          <span v-else class="arrow-icon">{{
            row.node.fullPath === workspace.activeFilePath ? '●' : ''
          }}</span>
          {{ row.node.name }}
        </li>
      </template>
    </ul>

    <div v-if="workspace.errorText" class="error-bar" :title="workspace.errorText">
      {{ workspace.errorText }}
    </div>
    <div class="sidebar-footer" :title="workspace.rootPath ?? ''">
      {{ workspace.rootPath ? workspace.rootPath : '只读模式 · 已连接本地磁盘' }}
    </div>
    <Teleport to="body">
      <ul
        v-if="contextMenu.visible"
        ref="menuRef"
        class="context-menu"
        :style="{ left: contextMenu.x + 'px', top: contextMenu.y + 'px' }"
        role="menu"
      >
        <li class="menu-item" @click="runContextMenuAction('createNote')">新建笔记</li>
        <li class="menu-item" @click="runContextMenuAction('createFolder')">新建文件夹</li>
        <li class="menu-divider"></li>
        <li
          v-if="contextMenu.targetPath !== null && !contextMenu.targetIsDir"
          class="menu-item"
          @click="onMenuCopy"
        >
          复制
        </li>
        <li class="menu-item" :class="{ disabled: !contextMenu.canPaste }" @click="onMenuPaste">
          粘贴
        </li>
        <template v-if="contextMenu.targetPath !== null">
          <li class="menu-divider"></li>
          <li class="menu-item" @click="onMenuReveal">在文件资源管理器中显示</li>
          <li class="menu-divider"></li>
          <li class="menu-item" @click="runContextMenuAction('rename')">重命名</li>
          <li class="menu-item danger" @click="runContextMenuAction('delete')">移入回收站</li>
        </template>
      </ul>
    </Teleport>
  </aside>
</template>

<style scoped>
.sidebar {
  width: 256px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  background-color: #19191d;
  border-right: 1px solid #2c2c33;
}

.vault-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px;
  border-bottom: 1px solid #28282e;
}

.vault-name {
  font-weight: 600;
  font-size: 14px;
  color: #e8e8ee;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.small-btn {
  flex-shrink: 0;
  font-size: 11px;
  padding: 3px 8px;
  color: #b9adff;
  background-color: #252332;
  border: 1px solid #3d3856;
  border-radius: 4px;
  cursor: pointer;
}

.small-btn:hover {
  border-color: #8b7cf6;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 12px 6px;
}

.context-menu {
  position: fixed;
  z-index: 300;
  min-width: 148px;
  margin: 0;
  padding: 5px;
  list-style: none;
  background-color: #27262f;
  border: 1px solid #3f3d52;
  border-radius: 8px;
  box-shadow: 0 10px 32px rgba(0, 0, 0, 0.5);
}

.menu-item {
  padding: 6px 12px;
  font-size: 12px;
  color: #e2e0ec;
  border-radius: 5px;
  cursor: pointer;
  user-select: none;
}

.menu-item:hover {
  background-color: #3a3458;
}

.menu-item.disabled {
  color: #666472;
  cursor: default;
}

.menu-item.disabled:hover {
  background-color: transparent;
}

.menu-item.danger {
  color: #f18f8f;
}

.menu-item.danger:hover {
  background-color: #4a292f;
  color: #ffb3b3;
}

.menu-divider {
  height: 1px;
  margin: 4px 6px;
  background-color: #3a3947;
}

.today-btn {
  color: #cfc4ff;
  border-color: #4a4170;
}

.tool-btn {
  font-size: 11px;
  padding: 4px 7px;
  color: #c2c1cc;
  background-color: #24242b;
  border: 1px solid #30303a;
  border-radius: 4px;
  cursor: pointer;
}

.tool-btn:hover:not(:disabled) {
  border-color: #8b7cf6;
}

.tool-btn.danger:hover:not(:disabled) {
  border-color: #ef6461;
  color: #ff9d9a;
}

.tool-btn:disabled {
  color: #666571;
  background-color: #1e1e24;
  cursor: not-allowed;
}

.file-list {
  flex: 1;
  margin: 0;
  padding: 6px 8px;
  list-style: none;
  overflow-y: auto;
}

.file-item {
  padding-top: 4px;
  padding-bottom: 4px;
  padding-right: 10px;
  border-radius: 5px;
  color: #c6c6ce;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  cursor: pointer;
  user-select: none;
}

.file-item:hover {
  background-color: rgba(255, 255, 255, 0.04);
}

.file-item.selected {
  background-color: rgba(139, 124, 246, 0.18);
}

.file-item.active {
  color: #ffffff;
  background-color: rgba(139, 124, 246, 0.28);
}

.arrow-icon {
  display: inline-block;
  width: 16px;
  font-size: 10px;
  color: #9d8ff0;
}

.empty-tip {
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.6;
  color: #777582;
}

.error-bar {
  padding: 6px 12px;
  font-size: 11px;
  line-height: 1.5;
  color: #ff8a8a;
  background-color: rgba(255, 80, 80, 0.08);
  border-top: 1px solid rgba(255, 80, 80, 0.2);
}

.sidebar-footer {
  padding: 8px 12px;
  font-size: 11px;
  color: #777582;
  border-top: 1px solid #25252c;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
