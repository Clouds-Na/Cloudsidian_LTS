<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Compartment, EditorState, Transaction } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  getActiveTab,
  getCachedEditorState,
  notifyTabEdited,
  registerEditorFocusHandler,
  saveActiveNote,
  setCachedEditorState,
  showToast,
  updateSettingAction,
  workspace
} from '../workspace'
import type { NoteTab } from '../workspace'
import { createEditorExtensions, lineWrapCompartment } from '../editor/baseExtensions'
import { inlineLivePreview } from '../editor/inlineLivePreview'
import { blockLivePreview } from '../editor/blockLivePreview'
import { extraLivePreview } from '../editor/extraLivePreview'
import { codeCopyButton } from '../editor/codeCopyButton'
import { countPureCodeLines } from '../editor/codeCopyRules'

const hostRef = ref<HTMLDivElement | null>(null)
const editableCompartment = new Compartment()
const livePreviewCompartment = new Compartment()
let view: EditorView | null = null
/** 程序性切换/外部同步写入编辑器时置 true，防止被当成用户敲字触发自动保存 */
let isProgrammatic = false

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

/** F-42：代码块复制回调（await 剪贴板写入成功后再亮绿勾与弹全局 toast，失败绝不假报成功） */
async function handleCopyCodeText(codeText: string): Promise<boolean> {
  try {
    await window.api.copyCodeText(codeText)
    showToast(`已复制代码到剪贴板（共 ${countPureCodeLines(codeText)} 行）`)
    return true
  } catch {
    showToast('复制代码失败，请重试')
    return false
  }
}

function handleCopyEmptyCode(): void {
  showToast('代码块为空')
}

function buildLivePreviewExtensions(): Extension {
  // S2 行内 + S3 块级（传当前引用块 > 显形范围 F-52）+ 格式防漏补充包 + F-42 代码块复制按钮，共用同一实时预览开关
  return [
    inlineLivePreview(),
    blockLivePreview(workspace.quoteRevealMode),
    extraLivePreview(),
    codeCopyButton({ onCopyCode: handleCopyCodeText, onCopyEmpty: handleCopyEmptyCode })
  ]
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
  background-color: #fffdf8;
}

.pane-header {
  height: 41px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px;
  font-size: 13px;
  color: #695e54;
  background-color: #fffdf8;
  border-bottom: 1px solid #e7e0d6;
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
  color: #807366;
  flex-shrink: 0;
}

.crumb-dir {
  color: #807366;
  overflow: hidden;
  text-overflow: ellipsis;
}

.crumb-current {
  color: #50473f;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mode-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 11px;
  font-size: 12px;
  color: #695e54;
  background-color: #f4f0e8;
  border: 1px solid #e1dbd1;
  border-radius: 12px;
  cursor: pointer;
}

.mode-btn:hover {
  background-color: #f4f0e8;
  color: #50473f;
}

.mode-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: #807366;
}

.mode-btn.active {
  color: #a74c24;
  border-color: #dec0a8;
  background-color: #f8ebe0;
}

.mode-btn.active .mode-dot {
  background-color: #a74c24;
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
  background-color: #fffdf8;
}

.editor-host :deep(.cm-gutters) {
  background-color: #f9f6ef;
}

.editor-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #807366;
  font-size: 14px;
  pointer-events: none;
}
</style>
