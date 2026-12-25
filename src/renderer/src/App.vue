<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Sidebar from './components/Sidebar.vue'
import EditorPane from './components/EditorPane.vue'
import PromptDialog from './components/PromptDialog.vue'
import QuickOpen from './components/QuickOpen.vue'
import {
  closeTabAction,
  cycleTabAction,
  dialogState,
  disposeExternalFileSync,
  initExternalFileSync,
  loadWorkspace,
  quickOpenState,
  saveActiveNote,
  toastState,
  toggleQuickOpen,
  workspace
} from './workspace'

function onGlobalKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    void saveActiveNote()
  }
  // 浮层打开期间兜底拦截 Esc（防止焦点不在 input 时 Esc 不关闭）
  if (e.key === 'Escape' && quickOpenState.visible) {
    e.preventDefault()
  }
}

// 捕获阶段拦截 Ctrl/Cmd+P（防浏览器打印），以及多标签快捷键 Ctrl+W / Ctrl+Tab（防默认关闭整个窗口）
function onCaptureKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
    e.preventDefault()
    e.stopPropagation()
    toggleQuickOpen()
    return
  }

  // 弹窗或快速找文件浮层打开时不劫持 Ctrl+W / Ctrl+Tab，避免误关底下标签或焦点异常
  if (dialogState.visible || quickOpenState.visible) return

  // Ctrl+W：只关闭当前标签页，绝不能把 Electron 软件窗口关掉退出
  if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'w') {
    e.preventDefault()
    e.stopPropagation()
    void closeTabAction(workspace.activeFilePath)
    return
  }

  // Ctrl+Tab / Ctrl+Shift+Tab：在已打开标签间循环切换
  if (e.ctrlKey && !e.altKey && e.key === 'Tab') {
    e.preventDefault()
    e.stopPropagation()
    cycleTabAction(e.shiftKey ? -1 : 1)
  }
}

onMounted(() => {
  initExternalFileSync()
  void loadWorkspace()
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('keydown', onCaptureKeydown, true)
})

// ---------- 侧栏宽度拖拽（F-44）：拖动中只改内存，松手/双击才持久化写配置 ----------
const SIDEBAR_DEFAULT_WIDTH = 256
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
  dragStartWidth = workspace.sidebarWidth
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
  workspace.sidebarWidth = clampSidebarWidth(dragStartWidth + (e.clientX - dragStartX))
}

function finishSidebarResize(): void {
  if (!sidebarDragging.value) return
  sidebarDragging.value = false
  document.body.style.userSelect = ''
  document.body.style.cursor = ''
  // 松手时才持久化一次，避免拖动过程频繁写硬盘
  persistSidebarWidth(workspace.sidebarWidth)
}

function onResizerDblClick(): void {
  workspace.sidebarWidth = SIDEBAR_DEFAULT_WIDTH
  persistSidebarWidth(SIDEBAR_DEFAULT_WIDTH)
}

onBeforeUnmount(() => {
  document.body.style.userSelect = ''
  document.body.style.cursor = ''
  disposeExternalFileSync()
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('keydown', onCaptureKeydown, true)
})

// ---------- 底部合并状态栏计算（F-38，替代原先两条重复底栏） ----------
const vaultDisplayName = computed<string>(() => {
  if (!workspace.rootPath) return '未打开仓库'
  return workspace.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? workspace.rootPath
})
const isDirty = computed<boolean>(
  () => Boolean(workspace.activeFilePath) && workspace.draft !== workspace.savedContent
)
const saveStatusKind = computed<'idle' | 'dirty' | 'saved'>(() => {
  if (!workspace.activeFilePath) return 'idle'
  if (workspace.saving || isDirty.value) return 'dirty'
  return 'saved'
})
const saveStatusText = computed<string>(() => {
  if (!workspace.activeFilePath) return '未打开笔记'
  if (workspace.loadingNote) return '正在读取…'
  if (workspace.saving) return '保存中…'
  if (isDirty.value) return '未保存 · 1 秒后自动保存（或 Ctrl+S）'
  return '已保存'
})
</script>

<template>
  <div class="app-shell">
    <div class="app-body">
      <Sidebar />
      <div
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
      <div class="status-left" :title="workspace.rootPath || '未打开仓库'">
        <span class="status-vault-item">
          <svg viewBox="0 0 24 24" width="13" height="13" fill="none" aria-hidden="true">
            <path
              d="M3.2 6.6c0-.8.6-1.4 1.4-1.4h4.3l1.9 2.2h8.6c.8 0 1.4.6 1.4 1.4v9.6c0 .8-.6 1.4-1.4 1.4H4.6c-.8 0-1.4-.6-1.4-1.4V6.6z"
              stroke="#a78bfa"
              stroke-width="1.8"
              stroke-linejoin="round"
            />
          </svg>
          <span class="status-vault-text">仓库：{{ vaultDisplayName }}</span>
        </span>
      </div>
      <div class="status-right">
        <span class="status-save-item">
          <span class="status-dot" :class="saveStatusKind" aria-hidden="true"></span>
          <span :class="'status-text-' + saveStatusKind">{{ saveStatusText }}</span>
        </span>
        <span v-if="workspace.activeFilePath" class="status-chars"
          >{{ workspace.draft.length }} 字</span
        >
        <span class="status-version">Cloudsidian v2.2.1</span>
      </div>
    </footer>

    <PromptDialog />
    <QuickOpen />
    <div v-if="toastState.visible" class="app-toast" role="status">{{ toastState.text }}</div>
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
}

.app-body {
  flex: 1;
  min-height: 0;
  display: flex;
}

.app-toast {
  position: fixed;
  right: 20px;
  bottom: 38px;
  z-index: 400;
  max-width: 520px;
  padding: 9px 16px;
  font-size: 12px;
  color: #f0eef8;
  background-color: #33304a;
  border: 1px solid #5b5094;
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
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
  background-color: rgba(139, 124, 246, 0.5);
}

.status-bar {
  height: 27px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 12px;
  font-size: 11px;
  color: #8d8c98;
  background-color: #18181c;
  border-top: 1px solid #2c2c33;
}

.status-left {
  min-width: 0;
  flex: 1;
  overflow: hidden;
}

.status-vault-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
}

.status-vault-text {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: #c8c4dc;
  font-weight: 600;
}

.status-right {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-shrink: 0;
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
  background-color: #6d6b78;
}

.status-dot.saved {
  background-color: #4ade80;
}

.status-dot.dirty {
  background-color: #c084fc;
}

.status-text-saved {
  color: #8fd6a4;
}

.status-text-dirty {
  color: #d8b4fe;
}

.status-chars {
  color: #a5a3b3;
}

.status-version {
  color: #666473;
}
</style>
