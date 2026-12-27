<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { VaultNode } from '../../../shared/vault'
import { computeRowGuideOffsets } from '../treeGuideRules'
import SidebarSearchPanel from './SidebarSearchPanel.vue'
import {
  chooseVaultAction,
  copyPathAction,
  createFolderAction,
  createNoteAction,
  copyFileAction,
  deleteSelectedAction,
  globalSearchState,
  openGlobalSearchAction,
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
  /** 该行应显示的缩进引导竖线中心 X 坐标（相对 li 左边缘像素，F-50 方案 A） */
  guides: number[]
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

// 树按展开状态压扁成带深度的列表（并算出各行归属竖线位置），避免写递归组件
const visibleRows = computed<FlatRow[]>(() => {
  const base: Array<{ node: VaultNode; depth: number; isDirectory: boolean; isExpanded: boolean }> =
    []
  const expanded = new Set(workspace.expandedPaths)
  const walk = (list: VaultNode[], depth: number): void => {
    for (const node of list) {
      const isExpanded = Boolean(node.isDirectory && expanded.has(node.fullPath))
      base.push({ node, depth, isDirectory: node.isDirectory, isExpanded })
      if (node.isDirectory && node.children && isExpanded) {
        walk(node.children, depth + 1)
      }
    }
  }
  walk(workspace.nodes, 0)
  const guideOffsets = computeRowGuideOffsets(base, { show: workspace.showTreeGuides })
  return base.map((row, i) => ({
    node: row.node,
    depth: row.depth,
    guides: guideOffsets[i] ?? []
  }))
})

const vaultName = computed<string>(() => {
  if (!workspace.rootPath) return '未打开仓库'
  return workspace.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? workspace.rootPath
})

const canEditSelected = computed<boolean>(
  () => Boolean(workspace.selectedItemPath) && workspace.selectedItemPath !== workspace.rootPath
)

function handleRowClick(node: VaultNode, event?: MouseEvent): void {
  workspace.selectedItemPath = node.fullPath
  if (node.isDirectory) {
    toggleExpandAction(node.fullPath)
  } else {
    // F-46：普通左键在当前标签打开；按住 Ctrl（或 Mac Cmd）+ 左键在新标签页多开
    const newTab = Boolean(event?.ctrlKey || event?.metaKey)
    void openNoteAction(node.fullPath, { newTab })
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

function onMenuCopyPath(): void {
  const target = contextMenu.targetPath
  closeContextMenu()
  if (target) void copyPathAction(target)
}

function switchToFilesView(): void {
  globalSearchState.view = 'files'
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
  <aside
    class="sidebar"
    :class="{ 'no-arrow-anim': !workspace.treeArrowAnim }"
    :style="{ width: workspace.sidebarWidth + 'px' }"
  >
    <div class="vault-bar">
      <span class="vault-name" :title="workspace.rootPath ?? ''">{{ vaultName }}</span>
      <button
        class="small-btn"
        type="button"
        :disabled="workspace.loadingNote || workspace.switchingVault"
        @click="chooseVaultAction"
      >
        切换仓库
      </button>
    </div>

    <div class="toolbar">
      <button
        class="icon-tool-btn"
        type="button"
        :disabled="!workspace.rootPath"
        title="新建笔记（在选中文件夹或根目录下）"
        aria-label="新建笔记"
        @click="createNoteAction"
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z" />
          <path d="M14 2.5V8h5.5" />
          <path d="M12 11.8v5.4M9.3 14.5h5.4" class="ico-accent" stroke-width="2.3" />
        </svg>
      </button>
      <button
        class="icon-tool-btn"
        type="button"
        :disabled="!workspace.rootPath"
        title="新建文件夹（在选中文件夹或根目录下）"
        aria-label="新建文件夹"
        @click="createFolderAction"
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path
            d="M21.5 18.5a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h5l2 2.8h8a2 2 0 0 1 2 2z"
          />
          <path d="M12 11.2v5.6M9.2 14h5.6" class="ico-warm" stroke-width="2.3" />
        </svg>
      </button>
      <button
        class="icon-tool-btn"
        type="button"
        :disabled="!canEditSelected"
        title="重命名当前选中的文件或文件夹"
        aria-label="重命名"
        @click="renameSelectedAction"
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M12 20.5h8.5" />
          <path d="M16.6 3.4a2.12 2.12 0 0 1 3 3L7.5 18.5 3.5 19.5l1-4z" class="ico-warm-pencil" />
        </svg>
      </button>
      <button
        class="icon-tool-btn"
        type="button"
        :disabled="!canEditSelected"
        title="移入 Windows 系统回收站（可还原）"
        aria-label="删除（移入回收站）"
        @click="deleteSelectedAction"
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M3.5 6.5h17" />
          <path d="M8.5 6.5V4.8a1.5 1.5 0 0 1 1.5-1.5h4a1.5 1.5 0 0 1 1.5 1.5v1.7" />
          <path d="M18.8 6.5l-.9 12.7a2 2 0 0 1-2 1.8H8.1a2 2 0 0 1-2-1.8L5.2 6.5" />
          <path d="M10 10.8v5.7M14 10.8v5.7" class="ico-danger-part" stroke-width="2.2" />
        </svg>
      </button>
      <button
        class="icon-tool-btn search-tool-btn"
        :class="{ active: globalSearchState.view === 'search' }"
        type="button"
        :disabled="!workspace.rootPath"
        title="搜索笔记正文（Ctrl+Shift+F）"
        aria-label="搜索笔记正文"
        data-action="open-global-search"
        @click="openGlobalSearchAction"
      >
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
        >
          <circle cx="11" cy="11" r="7" />
          <line x1="16.5" y1="16.5" x2="21" y2="21" />
        </svg>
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

    <div class="sidebar-view-tabs" role="tablist" aria-label="侧栏视图切换">
      <button
        type="button"
        class="sv-tab"
        :class="{ active: globalSearchState.view === 'files' }"
        role="tab"
        :aria-selected="globalSearchState.view === 'files'"
        data-view-tab="files"
        @click="switchToFilesView"
      >
        文件
      </button>
      <button
        type="button"
        class="sv-tab"
        :class="{ active: globalSearchState.view === 'search' }"
        role="tab"
        :aria-selected="globalSearchState.view === 'search'"
        data-view-tab="search"
        @click="openGlobalSearchAction"
      >
        搜索
      </button>
    </div>

    <ul
      v-show="globalSearchState.view === 'files'"
      class="file-list"
      @contextmenu="openContextMenu(null, $event)"
    >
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
          @click="handleRowClick(row.node, $event)"
          @contextmenu.stop="openContextMenu(row.node, $event)"
        >
          <span
            v-for="gx in row.guides"
            :key="gx"
            class="tree-guide-line"
            :style="{ left: gx + 'px' }"
            aria-hidden="true"
          ></span>
          <span
            class="tree-arrow"
            :class="{
              open: row.node.isDirectory && workspace.expandedPaths.includes(row.node.fullPath)
            }"
            aria-hidden="true"
          >
            <svg v-if="row.node.isDirectory" viewBox="0 0 14 14" width="13" height="13" fill="none">
              <path
                d="M5.1 3.4 L8.7 7 L5.1 10.6"
                stroke="currentColor"
                stroke-width="2.3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </span>
          <svg
            v-if="row.node.isDirectory"
            class="tree-svg-icon tree-svg-folder"
            viewBox="0 0 24 24"
            width="15"
            height="15"
            aria-hidden="true"
          >
            <path
              d="M3.2 6.6c0-.8.6-1.4 1.4-1.4h4.3l1.9 2.2h8.6c.8 0 1.4.6 1.4 1.4v9.6c0 .8-.6 1.4-1.4 1.4H4.6c-.8 0-1.4-.6-1.4-1.4V6.6z"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linejoin="round"
            />
          </svg>
          <svg
            v-else
            class="tree-svg-icon tree-svg-note"
            viewBox="0 0 24 24"
            width="15"
            height="15"
            aria-hidden="true"
          >
            <path
              d="M14 2.8H6.5c-.8 0-1.5.7-1.5 1.5v15.4c0 .8.7 1.5 1.5 1.5h11c.8 0 1.5-.7 1.5-1.5V8.3z"
              class="note-icon-bg"
              :fill-opacity="row.node.fullPath === workspace.activeFilePath ? 0.2 : 0.1"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linejoin="round"
            />
            <path
              d="M14 2.8v5.5h5.5M8.2 12.8h7.6M8.2 16.3h4.8"
              fill="none"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
            />
          </svg>
          <span class="file-label">{{ row.node.name }}</span>
        </li>
      </template>
    </ul>
    <SidebarSearchPanel v-show="globalSearchState.view === 'search'" />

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
          <li class="menu-item" data-menu="copy-path" @click="onMenuCopyPath">复制路径</li>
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
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  font-family: var(--ui-font);
  background-color: var(--bg-sidebar);
  border-right: 1px solid var(--border);
}

.vault-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--border-subtle);
}

.vault-name {
  font-weight: 700;
  font-size: 14px;
  color: var(--text-1);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.small-btn {
  flex-shrink: 0;
  font-size: 11px;
  padding: 3px 9px;
  color: var(--small-btn-fg);
  background-color: var(--small-btn-bg);
  border: 1px solid var(--small-btn-border);
  border-radius: 6px;
  cursor: pointer;
  transition:
    background-color 0.12s ease,
    border-color 0.12s ease;
}

.small-btn:hover:not(:disabled) {
  background-color: var(--accent-soft);
  border-color: var(--small-btn-hover-border);
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px;
  margin: 8px 10px 4px;
  padding: 3px 4px;
  background-color: var(--bg-hover);
  border-radius: 9px;
}

.sidebar-view-tabs {
  display: flex;
  gap: 3px;
  padding: 3px;
  margin: 4px 10px 7px;
  background: var(--seg-bg);
  border-radius: 9px;
}

.sv-tab {
  flex: 1;
  text-align: center;
  font-family: var(--ui-font);
  font-size: 12px;
  height: 26px;
  padding: 0;
  border-radius: 6px;
  color: var(--seg-tab-fg);
  background: transparent;
  border: 1px solid transparent;
  cursor: pointer;
  user-select: none;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}

.sv-tab:hover {
  background: var(--seg-tab-hover-bg);
  color: var(--seg-tab-hover-fg);
}

.sv-tab.active {
  background: var(--seg-tab-active-bg);
  color: var(--seg-tab-active-fg);
  border-color: var(--seg-tab-active-border);
  font-weight: 600;
}

.icon-tool-btn.active {
  background-color: var(--accent-soft);
  border-color: var(--accent-border);
  color: var(--accent-fg);
}

/* 右键菜单 Teleport 到 body：颜色全部走 <html> 上的 CSS 变量以支持跟随主题 */
.context-menu {
  position: fixed;
  z-index: 300;
  min-width: 152px;
  margin: 0;
  padding: 5px;
  list-style: none;
  font-family: var(--ui-font);
  background-color: var(--bg-menu);
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  box-shadow: var(--shadow-menu);
}

.menu-item {
  padding: 6px 12px;
  font-size: 12px;
  color: var(--text-1);
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
}

.menu-item:hover {
  background-color: var(--accent-soft);
  color: var(--accent-fg);
}

.menu-item.disabled {
  color: var(--text-faint);
  cursor: default;
}

.menu-item.disabled:hover {
  background-color: transparent;
  color: var(--text-faint);
}

.menu-item.danger {
  color: var(--danger-fg);
}

.menu-item.danger:hover {
  background-color: var(--danger-hover-bg);
  color: var(--danger-soft-fg);
}

.menu-divider {
  height: 1px;
  margin: 4px 6px;
  background-color: var(--border);
}

.today-btn {
  color: var(--accent-fg);
  border-color: var(--small-btn-border);
  background-color: var(--small-btn-bg);
}

.icon-tool-btn {
  width: 29px;
  height: 28px;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  color: var(--icon-primary);
  background-color: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  cursor: pointer;
  transition:
    background-color 0.12s ease,
    border-color 0.12s ease,
    color 0.12s ease;
}

.icon-tool-btn .ico-accent {
  stroke: var(--icon-accent);
}
.icon-tool-btn .ico-warm {
  stroke: var(--icon-warm);
}
.icon-tool-btn .ico-warm-pencil {
  stroke: var(--icon-warm);
}
.icon-tool-btn .ico-danger-part {
  stroke: var(--icon-danger);
}

.search-tool-btn {
  color: var(--icon-search);
}

.icon-tool-btn:hover:not(:disabled) {
  background-color: var(--bg-elev);
  border-color: var(--border);
  color: var(--text-1);
}

.icon-tool-btn:hover:not(:disabled) svg {
  stroke: var(--text-1);
}

.icon-tool-btn:disabled {
  opacity: 0.35;
  background-color: transparent;
  border-color: transparent;
  cursor: not-allowed;
}

.tool-btn {
  font-family: var(--ui-font);
  font-size: 11px;
  padding: 4px 8px;
  color: var(--text-2);
  background-color: var(--bg-btn);
  border: 1px solid var(--border);
  border-radius: 6px;
  cursor: pointer;
}

.tool-btn:hover:not(:disabled) {
  border-color: var(--small-btn-hover-border);
  background-color: var(--accent-soft);
}

.tool-btn.danger:hover:not(:disabled) {
  border-color: var(--danger);
  color: var(--danger-fg);
}

.tool-btn:disabled {
  color: var(--text-faint);
  background-color: var(--bg-btn-disabled);
  cursor: not-allowed;
}

.file-list {
  flex: 1;
  margin: 0;
  padding: 4px 8px;
  list-style: none;
  overflow-y: auto;
  scrollbar-color: var(--scrollbar) transparent;
}

.file-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 27px;
  padding-top: 3px;
  padding-bottom: 3px;
  padding-right: 10px;
  border-radius: 7px;
  color: var(--text-2);
  white-space: nowrap;
  overflow: hidden;
  cursor: pointer;
  user-select: none;
  transition:
    background-color 0.1s ease,
    color 0.1s ease;
}

/* F-50 缩进引导竖线 */
.tree-guide-line {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 0;
  border-left: 1px solid var(--tree-guide);
  pointer-events: none;
}

.tree-svg-icon {
  flex-shrink: 0;
  display: block;
}

.tree-svg-folder {
  color: var(--icon-folder);
}

.tree-svg-note {
  color: var(--icon-note);
}

.tree-svg-note .note-icon-bg {
  fill: var(--bg-elev);
  fill-opacity: 0.65;
}

.file-item.active .tree-svg-note {
  color: var(--icon-note-active);
}

.file-label {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.file-item:hover {
  background-color: var(--bg-hover);
  color: var(--text-1);
}

.file-item.selected {
  background-color: var(--tree-row-selected-bg);
}

.file-item.active {
  color: var(--tree-row-active-fg);
  background-color: var(--tree-row-active-bg);
  font-weight: 600;
}

.tree-arrow {
  width: 12px;
  height: 15px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--tree-arrow);
}

.tree-arrow svg {
  display: block;
  transition:
    transform 0.16s ease,
    color 0.12s ease;
}

.sidebar.no-arrow-anim .tree-arrow svg {
  transition: none;
}

.file-item:hover .tree-arrow {
  color: var(--tree-arrow-hover);
}

.tree-arrow.open {
  color: var(--tree-arrow-open);
}

.tree-arrow.open svg {
  transform: rotate(90deg);
}

.empty-tip {
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-3);
}

.error-bar {
  padding: 6px 12px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--danger-fg);
  background-color: var(--danger-bg);
  border-top: 1px solid var(--danger-border);
}

.sidebar-footer {
  padding: 8px 12px;
  font-size: 11px;
  color: var(--text-3);
  border-top: 1px solid var(--border-subtle);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
