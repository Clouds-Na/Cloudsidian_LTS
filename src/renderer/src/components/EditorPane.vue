<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Compartment, EditorState, Transaction } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  activateTabAction,
  closeTabAction,
  getActiveTab,
  getCachedEditorState,
  notifyTabEdited,
  registerEditorFocusHandler,
  saveActiveNote,
  setCachedEditorState,
  updateSettingAction,
  workspace
} from '../workspace'
import type { NoteTab } from '../workspace'
import { createEditorExtensions, lineWrapCompartment } from '../editor/baseExtensions'
import { inlineLivePreview } from '../editor/inlineLivePreview'
import { blockLivePreview } from '../editor/blockLivePreview'
import { extraLivePreview } from '../editor/extraLivePreview'

const hostRef = ref<HTMLDivElement | null>(null)
const tabsListRef = ref<HTMLDivElement | null>(null)
const editableCompartment = new Compartment()
const livePreviewCompartment = new Compartment()
let view: EditorView | null = null
/** 程序性切换/外部同步写入编辑器时置 true，防止被当成用户敲字触发自动保存 */
let isProgrammatic = false

function tabDisplayName(tab: NoteTab): string {
  return tab.fullPath.split(/[\\/]/).pop() ?? tab.fullPath
}

function isTabDirty(tab: NoteTab): boolean {
  return tab.draft !== tab.savedContent
}

function isTabActive(tab: NoteTab): boolean {
  return workspace.activeTabId === tab.id
}

// 切换/新增标签后让当前激活标签在横向标签栏中自动滚到可见位置
watch(
  () => [workspace.tabs.length, workspace.activeTabId],
  async () => {
    await nextTick()
    const el = tabsListRef.value?.querySelector('.tab.active') as HTMLElement | null
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
)

// 布局 2（F-38 用户拍板）：副栏左侧显示真实路径面包屑「仓库名 › 相对目录 › 文件名」
const vaultDisplayName = computed<string>(() => {
  if (!workspace.rootPath) return '未打开仓库'
  return workspace.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? workspace.rootPath
})

const breadcrumbItems = computed<string[]>(() => {
  if (!workspace.rootPath) return ['未打开仓库']
  if (!workspace.activeFilePath) return [vaultDisplayName.value, '未选择笔记']
  const normRoot = workspace.rootPath.replace(/[\\/]+$/, '')
  const normFile = workspace.activeFilePath
  const rel =
    normFile.toLowerCase().startsWith(normRoot.toLowerCase() + '\\') ||
    normFile.toLowerCase().startsWith(normRoot.toLowerCase() + '/')
      ? normFile.slice(normRoot.length + 1)
      : normFile
  const parts = rel.split(/[\\/]/).filter(Boolean)
  return [vaultDisplayName.value, ...parts]
})

function buildLivePreviewExtensions(): Extension {
  // S2 行内 + S3 块级（传当前引用块 > 显形范围 F-52）+ 格式防漏补充包，共用同一实时预览开关
  return [inlineLivePreview(), blockLivePreview(workspace.quoteRevealMode), extraLivePreview()]
}

/** 一次性对齐实时预览与软换行两个 Compartment（切标签恢复缓存与设置热切换共用，不污染脏标记与撤销栈） */
function reconfigureModeAndWrap(): void {
  if (!view) return
  isProgrammatic = true
  try {
    view.dispatch({
      effects: [
        livePreviewCompartment.reconfigure(
          workspace.livePreviewEnabled ? buildLivePreviewExtensions() : []
        ),
        lineWrapCompartment.reconfigure(workspace.lineWrapEnabled ? EditorView.lineWrapping : [])
      ]
    })
  } finally {
    isProgrammatic = false
  }
  const active = getActiveTab()
  if (active) setCachedEditorState(active.id, view.state)
}

function createState(tab: NoteTab | null): EditorState {
  return EditorState.create({
    doc: tab ? tab.draft : '',
    extensions: [
      editableCompartment.of(EditorView.editable.of(Boolean(tab))),
      livePreviewCompartment.of(workspace.livePreviewEnabled ? buildLivePreviewExtensions() : []),
      ...createEditorExtensions(
        {
          onUserChange: (text) => {
            // 闭包直接绑定所属 NoteTab：无论从哪个标签状态写入，只会写它自己那份草稿，绝不串台
            if (isProgrammatic || !tab) return
            tab.draft = text
            notifyTabEdited(tab)
          },
          onSave: () => {
            void saveActiveNote()
          }
        },
        workspace.lineWrapEnabled
      )
    ]
  })
}

onMounted(() => {
  if (!hostRef.value) return
  const initialTab = getActiveTab() ?? null
  view = new EditorView({
    state: createState(initialTab),
    parent: hostRef.value
  })
  if (initialTab) setCachedEditorState(initialTab.id, view.state)
  registerEditorFocusHandler(() => {
    view?.focus()
  })
})

onBeforeUnmount(() => {
  const active = getActiveTab()
  if (view && active) setCachedEditorState(active.id, view.state)
  registerEditorFocusHandler(null)
  view?.destroy()
  view = null
})

// 监听「当前激活的 NoteTab 对象引用」：重命名只改属性不改对象引用 → 完全不动编辑器；切标签/替换标签才切换
watch(
  () => getActiveTab(),
  (newTab, oldTab) => {
    if (!view) return
    // 只有旧标签仍在列表中（只是切走）才把最新编辑器状态存回它的快照缓存
    if (oldTab && oldTab !== newTab && workspace.tabs.includes(oldTab)) {
      setCachedEditorState(oldTab.id, view.state)
    }

    isProgrammatic = true
    try {
      if (!newTab) {
        if (view.state.doc.length > 0 || view.state.facet(EditorView.editable)) {
          view.setState(createState(null))
          reconfigureModeAndWrap()
        }
        return
      }
      if (oldTab && oldTab.id === newTab.id) {
        // 同一个标签（例如仅重命名改了路径），只刷新快照指针不动视图
        setCachedEditorState(newTab.id, view.state)
        return
      }

      const cached = getCachedEditorState(newTab.id)
      if (cached) {
        view.setState(cached)
      } else {
        view.setState(createState(newTab))
      }
      // 无论缓存恢复还是新建状态，setState 后都统一对齐当前全局模式与软换行设置
      reconfigureModeAndWrap()
      setCachedEditorState(newTab.id, view.state)
    } finally {
      isProgrammatic = false
    }
  }
)

// 当前激活标签的正文被外部同步/冲突选择替换时，同步到视图（不进撤销历史、不触发自动保存）
watch(
  () => getActiveTab()?.draft,
  (newDraft) => {
    if (!view || isProgrammatic || typeof newDraft !== 'string') return
    const tab = getActiveTab()
    if (!tab) return
    if (view.state.doc.toString() === newDraft) return
    isProgrammatic = true
    try {
      const sel = view.state.selection.main
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: newDraft },
        selection: {
          anchor: Math.min(sel.anchor, newDraft.length),
          head: Math.min(sel.head, newDraft.length)
        },
        annotations: Transaction.addToHistory.of(false)
      })
      setCachedEditorState(tab.id, view.state)
    } finally {
      isProgrammatic = false
    }
  }
)

// 设置面板或副栏按钮改动实时预览/软换行/引用块 > 显示范围时，统一热切对齐（不强抢设置弹窗焦点）
watch(
  () => [workspace.livePreviewEnabled, workspace.lineWrapEnabled, workspace.quoteRevealMode],
  () => {
    reconfigureModeAndWrap()
  }
)

// 全局正文搜索跳转（F-09）：监听跳转序号与激活标签变化，flush: 'post' 确保 getActiveTab watch 的 setState 已先完成
let lastAppliedJumpSeq = 0
function applyPendingJump(): void {
  const jump = workspace.pendingEditorJump
  if (!view || !jump) return
  if (lastAppliedJumpSeq === jump.seq) return
  const active = getActiveTab()
  if (!active || active.fullPath.toLowerCase() !== jump.fullPath.toLowerCase()) return
  lastAppliedJumpSeq = jump.seq

  const doc = view.state.doc
  const len = doc.length
  let from = Math.max(0, Math.min(len, jump.from))
  let to = Math.max(from, Math.min(len, jump.to))

  // 若文件在搜索后又发生了改动导致原偏移处不再是目标词，回退找全文首个匹配；仍找不到则只定位到该行行首
  const needle = jump.query.trim()
  const equalsQuery = (s: string): boolean =>
    jump.caseSensitive ? s === needle : s.toLowerCase() === needle.toLowerCase()
  if (needle && !equalsQuery(doc.sliceString(from, to))) {
    const full = doc.toString()
    const idx = jump.caseSensitive
      ? full.indexOf(needle)
      : full.toLowerCase().indexOf(needle.toLowerCase())
    if (idx >= 0) {
      from = idx
      to = idx + needle.length
    } else {
      const line = doc.lineAt(from)
      from = line.from
      to = line.from
    }
  }

  isProgrammatic = true
  try {
    view.dispatch({
      selection: { anchor: from, head: to },
      effects: EditorView.scrollIntoView(from, { y: 'center' }),
      annotations: Transaction.addToHistory.of(false)
    })
  } finally {
    isProgrammatic = false
  }
  view.focus()
  setCachedEditorState(active.id, view.state)
}

watch(
  () => [workspace.pendingEditorJump?.seq ?? 0, workspace.activeTabId],
  () => {
    applyPendingJump()
  },
  { flush: 'post' }
)

function toggleLivePreview(): void {
  // 副栏/标签栏模式按钮点击同样走设置持久化（与设置面板双向同步、重启记忆）
  void updateSettingAction({ livePreviewEnabled: !workspace.livePreviewEnabled })
  // 从工具栏按钮点击时把焦点还给编辑器；设置弹窗内改开关不经过这里，焦点留在弹窗内
  view?.focus()
}
</script>

<template>
  <section class="editor-pane">
    <!-- 多标签栏（F-46）：真实多标签渲染、点击切换、× 关闭；Ctrl+鼠标左键在左栏新标签打开 -->
    <div class="tabs-bar">
      <div ref="tabsListRef" class="tabs-list" role="tablist">
        <div
          v-for="tab in workspace.tabs"
          :key="tab.id"
          class="tab"
          :class="{ active: isTabActive(tab) }"
          :title="tab.fullPath"
          role="tab"
          :aria-selected="isTabActive(tab)"
          @click="activateTabAction(tab.fullPath)"
        >
          <span class="tab-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none">
              <path
                d="M14 2.8H6.5c-.8 0-1.5.7-1.5 1.5v15.4c0 .8.7 1.5 1.5 1.5h11c.8 0 1.5-.7 1.5-1.5V8.3z"
                fill="#60a5fa"
                fill-opacity="0.12"
                stroke="#60a5fa"
                stroke-width="1.7"
                stroke-linejoin="round"
              />
              <path
                d="M14 2.8v5.5h5.5M8.2 12.8h7.6"
                stroke="#60a5fa"
                stroke-width="1.6"
                stroke-linecap="round"
              />
            </svg>
          </span>
          <span class="tab-name">{{ tabDisplayName(tab) }}</span>
          <span v-if="isTabDirty(tab)" class="dirty-dot" title="有未保存更改">●</span>
          <button
            class="tab-close"
            type="button"
            title="关闭标签（Ctrl+W）"
            aria-label="关闭标签"
            @click.stop="closeTabAction(tab.fullPath)"
          >
            ×
          </button>
        </div>
      </div>
      <!-- F-40 铁律：当面包屑副栏被设置隐藏时，模式切换胶囊自动挪到标签栏右侧固定显示，绝不丢入口 -->
      <div v-if="!workspace.showBreadcrumb" class="tabs-bar-actions">
        <button
          class="mode-btn"
          :class="{ active: workspace.livePreviewEnabled }"
          type="button"
          :title="
            workspace.livePreviewEnabled
              ? '当前为实时预览，点击切换为纯源码模式'
              : '当前为纯源码模式，点击开启实时预览'
          "
          @click="toggleLivePreview"
        >
          <span class="mode-dot"></span>{{ workspace.livePreviewEnabled ? '实时预览' : '源码模式' }}
        </button>
      </div>
    </div>

    <div v-if="workspace.showBreadcrumb" class="pane-header">
      <div
        class="breadcrumb"
        :title="workspace.activeFilePath || workspace.rootPath || '未打开仓库'"
      >
        <template v-for="(part, index) in breadcrumbItems" :key="index">
          <span v-if="index > 0" class="crumb-sep" aria-hidden="true">›</span>
          <span
            :class="
              index === breadcrumbItems.length - 1 && workspace.activeFilePath
                ? 'crumb-current'
                : 'crumb-dir'
            "
          >
            {{ part }}
          </span>
        </template>
      </div>
      <button
        class="mode-btn"
        :class="{ active: workspace.livePreviewEnabled }"
        type="button"
        :title="
          workspace.livePreviewEnabled
            ? '当前为实时预览，点击切换为纯源码模式'
            : '当前为纯源码模式，点击开启实时预览'
        "
        @click="toggleLivePreview"
      >
        <span class="mode-dot"></span>{{ workspace.livePreviewEnabled ? '实时预览' : '源码模式' }}
      </button>
    </div>

    <div class="editor-host-wrap">
      <div ref="hostRef" class="editor-host" aria-label="笔记编辑区"></div>
      <div v-if="!workspace.activeFilePath" class="editor-placeholder">
        在左侧点击一篇 .md 笔记开始编辑…
      </div>
    </div>
  </section>
</template>

<style scoped>
.editor-pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background-color: #1e1e22;
}

.tabs-bar {
  height: 38px;
  flex-shrink: 0;
  display: flex;
  align-items: stretch;
  padding: 0 6px;
  background-color: #19191d;
  border-bottom: 1px solid #2c2c33;
}

.tabs-list {
  display: flex;
  align-items: stretch;
  gap: 3px;
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: thin;
  scrollbar-color: #33313f transparent;
}

.tabs-list::-webkit-scrollbar {
  height: 4px;
}

.tabs-list::-webkit-scrollbar-thumb {
  background-color: #33313f;
  border-radius: 4px;
}

.tab {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  min-width: 120px;
  max-width: 210px;
  padding: 0 8px 0 11px;
  color: #9b9aa6;
  border-bottom: 2px solid transparent;
  font-size: 12px;
  cursor: pointer;
  user-select: none;
  border-top-left-radius: 5px;
  border-top-right-radius: 5px;
}

.tab:hover {
  background-color: rgba(255, 255, 255, 0.04);
}

.tab.active {
  color: #f0f0f5;
  background-color: #24242b;
  border-bottom-color: #8b7cf6;
}

.tab-icon {
  display: inline-flex;
  flex-shrink: 0;
}

.tab-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.tab-close {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: #8c8a99;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

.tab-close:hover {
  background-color: rgba(255, 255, 255, 0.12);
  color: #ffffff;
}

.tab.active {
  color: #f0f0f5;
  background-color: #24242b;
  border-bottom-color: #8b7cf6;
}

.dirty-dot {
  font-size: 10px;
  color: #a88bfa;
}

.tabs-bar-actions {
  display: flex;
  align-items: center;
  flex-shrink: 0;
  padding: 0 6px 0 10px;
}

.pane-header {
  height: 32px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px;
  font-size: 12px;
  color: #a3a2ae;
  background-color: #212126;
  border-bottom: 1px solid #2a2a31;
}

.breadcrumb {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  flex: 1;
  overflow: hidden;
  white-space: nowrap;
}

.crumb-sep {
  color: #5f5d6e;
  flex-shrink: 0;
}

.crumb-dir {
  color: #8d8b9c;
  overflow: hidden;
  text-overflow: ellipsis;
}

.crumb-current {
  color: #dcdae8;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mode-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  font-size: 11px;
  color: #a3a2ae;
  background-color: #26262e;
  border: 1px solid #34343e;
  border-radius: 12px;
  cursor: pointer;
}

.mode-btn:hover {
  background-color: #2e2e38;
  color: #e0dff0;
}

.mode-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: #6d6b78;
}

.mode-btn.active {
  color: #d8d2fa;
  border-color: #544894;
  background-color: #2a263d;
}

.mode-btn.active .mode-dot {
  background-color: #a88bfa;
}

.editor-host-wrap {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.editor-host {
  flex: 1;
  min-height: 0;
  height: 100%;
}

.editor-host :deep(.cm-editor) {
  height: 100%;
  background-color: #1e1e22;
}

.editor-host :deep(.cm-gutters) {
  background-color: #1b1b1f;
}

.editor-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #6d6b78;
  font-size: 14px;
  pointer-events: none;
}
</style>
