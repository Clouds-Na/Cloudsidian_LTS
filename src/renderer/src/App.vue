<script setup lang="ts">
import { disposeExternalFileSync, initExternalFileSync } from './core/flows/externalSyncFlow'
import { closeTabAction, cycleTabAction, loadWorkspace } from './core/flows/tabFlow'
import { initAppearanceAssetsFlow } from './core/flows/appearanceFlow'
import { openGlobalSearchShortcutAction } from './core/stores/searchStore'
import { settingsState } from './core/stores/settingsStore'
import { saveActiveNote, tabsState } from './core/stores/tabsStore'
import {
  dialogState,
  quickOpenState,
  toastState,
  toggleQuickOpen,
  toggleSettings,
  uiState
} from './core/stores/uiStore'
import {
  toggleSidebarCollapsedAction,
  vaultState,
  setSidebarWidthPreview
} from './core/stores/vaultStore'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { resolveBubbleShortcut, resolveCaptureShortcut } from './shortcutRules'
import type { ShortcutDecision, ShortcutUiContext } from './shortcutRules'
import Sidebar from './components/Sidebar.vue'
import EditorPane from './components/EditorPane.vue'
import WindowTitleBar from './components/WindowTitleBar.vue'
import PromptDialog from './components/PromptDialog.vue'
import QuickOpen from './components/QuickOpen.vue'
import SettingsModal from './components/SettingsModal.vue'

function getShortcutUiContext(): ShortcutUiContext {
  return {
    settingsOpen: uiState.settingsOpen,
    dialogVisible: dialogState.visible,
    quickOpenVisible: quickOpenState.visible
  }
}

function applyShortcutDecision(d: ShortcutDecision | null, e: KeyboardEvent): void {
  if (!d) return
  if (d.preventDefault) e.preventDefault()
  if (d.stopPropagation) e.stopPropagation()
  const action = d.action
  if (!action) return
  switch (action.type) {
    case 'toggleSettings':
      toggleSettings()
      break
    case 'openGlobalSearch':
      openGlobalSearchShortcutAction()
      break
    case 'toggleQuickOpen':
      toggleQuickOpen()
      break
    case 'toggleSidebarCollapsed':
      toggleSidebarCollapsedAction()
      break
    case 'closeActiveTab':
      void closeTabAction(tabsState.activeFilePath)
      break
    case 'cycleTab':
      cycleTabAction(action.direction)
      break
    case 'saveActiveNote':
      void saveActiveNote()
      break
  }
}

function onGlobalKeydown(e: KeyboardEvent): void {
  applyShortcutDecision(resolveBubbleShortcut(e, getShortcutUiContext()), e)
}

// 捕获阶段拦截 Ctrl+,（设置）、Ctrl/Cmd+P（防打印）以及 Ctrl+W / Ctrl+Tab（防默认关闭整个窗口）
function onCaptureKeydown(e: KeyboardEvent): void {
  applyShortcutDecision(resolveCaptureShortcut(e, getShortcutUiContext()), e)
}

onMounted(() => {
  initExternalFileSync()
  void loadWorkspace().then(() => initAppearanceAssetsFlow())
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('keydown', onCaptureKeydown, true)
})

// ---------- 侧栏宽度拖拽（F-44）：拖动中只改内存，松手/双击才持久化写配置 ----------
const SIDEBAR_DEFAULT_WIDTH = 232
const SIDEBAR_MIN_WIDTH = 180
const sidebarDragging = ref(false)
let dragStartX = 0
let dragStartWidth = SIDEBAR_DEFAULT_WIDTH

function getMaxSidebarWidth(): number {
  return Math.max(SIDEBAR_MIN_WIDTH, Math.min(560, Math.floor(window.innerWidth * 0.45)))
}

function clampSidebarWidth(w: number): number {
  return Math.round(Math.max(SIDEBAR_MIN_WIDTH, Math.min(getMaxSidebarWidth(), w)))
}

function persistSidebarWidth(width: number): void {
  void window.api.saveSidebarWidth(width).catch((e: unknown) => {
    console.warn('[sidebar] 保存侧栏宽度失败:', e)
  })
}

function onResizerPointerDown(e: PointerEvent): void {
  if (e.button !== 0) return
  e.preventDefault()
  sidebarDragging.value = true
  dragStartX = e.clientX
  dragStartWidth = vaultState.sidebarWidth
  const target = e.currentTarget as HTMLElement | null
  try {
    target?.setPointerCapture(e.pointerId)
  } catch {
    // 某些合成事件指针无活跃 id 时忽略捕获失败，后续 move 仍能走元素回调
  }
  document.body.style.userSelect = 'none'
  document.body.style.cursor = 'col-resize'
}

function onResizerPointerMove(e: PointerEvent): void {
  if (!sidebarDragging.value) return
  setSidebarWidthPreview(clampSidebarWidth(dragStartWidth + (e.clientX - dragStartX)))
}

function finishSidebarResize(): void {
  if (!sidebarDragging.value) return
  sidebarDragging.value = false
  document.body.style.userSelect = ''
  document.body.style.cursor = ''
  // 松手时才持久化一次，避免拖动过程频繁写硬盘
  persistSidebarWidth(vaultState.sidebarWidth)
}

function onResizerDblClick(): void {
  setSidebarWidthPreview(SIDEBAR_DEFAULT_WIDTH)
  persistSidebarWidth(SIDEBAR_DEFAULT_WIDTH)
}

onBeforeUnmount(() => {
  document.body.style.userSelect = ''
  document.body.style.cursor = ''
  disposeExternalFileSync()
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('keydown', onCaptureKeydown, true)
})

// ---------- 底部合并状态栏计算（F-38 合并底栏，F-54 左侧改为当前激活笔记绝对路径） ----------
// tabsState.activeFilePath 由多标签唯一激活入口与改名/关闭逻辑同步维护，天然跟随当前激活标签
const activeNotePathStatusText = computed<string>(() => {
  return '当前笔记路径：' + (tabsState.activeFilePath || '未打开笔记')
})
const isDirty = computed<boolean>(
  () => Boolean(tabsState.activeFilePath) && tabsState.draft !== tabsState.savedContent
)
const saveStatusKind = computed<'idle' | 'dirty' | 'saved'>(() => {
  if (!tabsState.activeFilePath) return 'idle'
  if (tabsState.saving || isDirty.value) return 'dirty'
  return 'saved'
})
const saveStatusText = computed<string>(() => {
  if (!tabsState.activeFilePath) return '未打开笔记'
  if (tabsState.loadingNote) return '正在读取…'
  if (tabsState.saving) return '保存中…'
  if (isDirty.value) {
    return `未保存 · ${settingsState.autosaveDelayMs / 1000} 秒后自动保存（或 Ctrl+S）`
  }
  return '已保存'
})
</script>

<template>
  <div class="app-shell">
    <WindowTitleBar />
    <div class="app-body">
      <Sidebar />
      <div
        v-show="!vaultState.sidebarCollapsed"
        class="sidebar-resizer"
        :class="{ dragging: sidebarDragging }"
        title="左右拖动调整侧栏宽度（双击恢复默认宽度）"
        role="separator"
        aria-orientation="vertical"
        @pointerdown="onResizerPointerDown"
        @pointermove="onResizerPointerMove"
        @pointerup="finishSidebarResize"
        @pointercancel="finishSidebarResize"
        @dblclick="onResizerDblClick"
      ></div>
      <EditorPane />
    </div>

    <footer class="status-bar">
      <div class="status-left" :title="tabsState.activeFilePath || '当前未打开笔记'">
        <span class="status-path-item">
          <svg
            viewBox="0 0 24 24"
            width="13"
            height="13"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linejoin="round"
            aria-hidden="true"
            class="status-path-icon"
          >
            <path
              d="M14 2.8H6.5c-.8 0-1.5.7-1.5 1.5v15.4c0 .8.7 1.5 1.5 1.5h11c.8 0 1.5-.7 1.5-1.5V8.3z"
              fill="currentColor"
              fill-opacity="0.14"
            />
            <path d="M14 2.8v5.5h5.5M8.2 12.8h7.6M8.2 16.3h4.8" stroke-linecap="round" />
          </svg>
          <span class="status-path-text">{{ activeNotePathStatusText }}</span>
        </span>
      </div>
      <div class="status-right">
        <span class="status-save-item">
          <span class="status-dot" :class="saveStatusKind" aria-hidden="true"></span>
          <span :class="'status-text-' + saveStatusKind">{{ saveStatusText }}</span>
        </span>
        <span v-if="tabsState.activeFilePath" class="status-chars"
          >{{ tabsState.draft.length }} 字</span
        >
        <span class="status-version">Cloudsidian v4.1.0</span>
        <button
          class="settings-gear-btn"
          type="button"
          title="设置 (Ctrl+,)"
          aria-label="打开设置"
          @click="toggleSettings"
        >
          <svg
            viewBox="0 0 24 24"
            width="15"
            height="15"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path
              d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
            />
            <circle cx="12" cy="12" r="3.3" class="gear-core-circle" stroke-width="2.5" />
          </svg>
        </button>
      </div>
    </footer>

    <PromptDialog />
    <QuickOpen />
    <SettingsModal />
    <div v-if="toastState.visible" class="app-toast" role="status">{{ toastState.text }}</div>
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  background-color: var(--bg-editor);
}

.app-body {
  flex: 1;
  min-height: 0;
  display: flex;
  overflow: hidden;
}

.app-toast {
  position: fixed;
  right: 20px;
  bottom: 38px;
  z-index: 400;
  max-width: 520px;
  padding: 9px 16px;
  font-family: var(--ui-font);
  font-size: 12px;
  color: var(--toast-fg);
  background-color: var(--toast-bg);
  border: 1px solid var(--toast-border);
  border-radius: 9px;
  box-shadow: var(--shadow-toast);
}

.sidebar-resizer {
  width: 6px;
  flex-shrink: 0;
  margin-left: -3px;
  margin-right: -3px;
  cursor: col-resize;
  z-index: 20;
  position: relative;
  background-color: transparent;
  transition: background-color 0.15s ease;
}

.sidebar-resizer:hover,
.sidebar-resizer.dragging {
  background-color: var(--accent-border);
}

.status-bar {
  height: 27px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 12px;
  font-family: var(--ui-font);
  font-size: 11px;
  color: var(--text-3);
  background-color: var(--bg-footer);
  border-top: 1px solid var(--border);
}

.status-left {
  min-width: 0;
  flex: 1;
  overflow: hidden;
}

.status-path-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
}

.status-path-icon {
  flex-shrink: 0;
  color: var(--icon-path);
}

.status-path-text {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--text-2);
}

.status-right {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-shrink: 0;
}

.settings-gear-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}

.settings-gear-btn:hover {
  background: var(--bg-hover);
  color: var(--accent-fg);
}

.settings-gear-btn .gear-core-circle {
  stroke: var(--icon-gear-core);
  fill: var(--icon-gear-core-fill);
}

.status-save-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}

.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  display: inline-block;
  background-color: var(--text-faint);
}

.status-dot.saved {
  background-color: var(--ok-dot);
}

.status-dot.dirty {
  background-color: var(--dirty-dot);
}

.status-text-saved {
  color: var(--ok-fg);
}

.status-text-dirty {
  color: var(--dirty-fg);
}

.status-chars {
  color: var(--text-muted);
}

.status-version {
  color: var(--text-3);
}
</style>
