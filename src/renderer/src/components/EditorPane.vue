<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Compartment, EditorState, Transaction } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { registerEditorFocusHandler, saveActiveNote, workspace } from '../workspace'
import { createEditorExtensions } from '../editor/baseExtensions'
import { inlineLivePreview } from '../editor/inlineLivePreview'
import { blockLivePreview } from '../editor/blockLivePreview'
import { extraLivePreview } from '../editor/extraLivePreview'

const hostRef = ref<HTMLDivElement | null>(null)
const editableCompartment = new Compartment()
const livePreviewCompartment = new Compartment()
const livePreviewEnabled = ref<boolean>(true)
let view: EditorView | null = null

const isDirty = computed<boolean>(
  () => Boolean(workspace.activeFilePath) && workspace.draft !== workspace.savedContent
)

const activeFileName = computed<string>(() => {
  if (!workspace.activeFilePath) return '未选择笔记'
  return workspace.activeFilePath.split(/[\\/]/).pop() ?? workspace.activeFilePath
})

const statusText = computed<string>(() => {
  if (!workspace.activeFilePath) return '未打开笔记'
  if (workspace.loadingNote) return '正在读取…'
  if (workspace.saving) return '保存中…'
  if (isDirty.value) return '未保存（1 秒后自动保存，或按 Ctrl+S）'
  return '已保存'
})

function buildLivePreviewExtensions(): Extension {
  // S2 行内 + S3 块级 + 格式防漏补充包（复选框/分割线/代码块），共用同一开关一起开/关
  return [inlineLivePreview(), blockLivePreview(), extraLivePreview()]
}

function createState(doc: string, editable: boolean): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      editableCompartment.of(EditorView.editable.of(editable)),
      livePreviewCompartment.of(livePreviewEnabled.value ? buildLivePreviewExtensions() : []),
      ...createEditorExtensions({
        onUserChange: (text) => {
          // 用户在 CM6 内输入 → 单向写入共享 draft，由 workspace 现有 watch 负责自动保存与预览联动
          workspace.draft = text
        },
        onSave: () => {
          void saveActiveNote()
        }
      })
    ]
  })
}

onMounted(() => {
  if (!hostRef.value) return
  view = new EditorView({
    state: createState(workspace.draft, Boolean(workspace.activeFilePath)),
    parent: hostRef.value
  })
  registerEditorFocusHandler(() => {
    view?.focus()
  })
})

onBeforeUnmount(() => {
  registerEditorFocusHandler(null)
  view?.destroy()
  view = null
})

watch([() => workspace.activeFilePath, () => workspace.draft], ([path], [oldPath]) => {
  if (!view) return
  const canEdit = Boolean(path)
  if (view.state.facet(EditorView.editable) !== canEdit) {
    view.dispatch({
      effects: editableCompartment.reconfigure(EditorView.editable.of(canEdit))
    })
  }

  // 文档内容一致：例如只是重命名改了路径，或刚才是用户在 CM6 里敲的字 → 不动光标和撤销栈
  if (view.state.doc.toString() === workspace.draft) return

  if (path !== oldPath) {
    // 真正切换/清空笔记：重建 EditorState 隔离撤销栈，防止 Ctrl+Z 把 A 内容撤销进 B 并自动保存
    view.setState(createState(workspace.draft, canEdit))
  } else {
    // 同一笔记的外部内容同步（F-11）：替换文本但不进用户撤销栈（addToHistory: false），保留选区位置且不强制滚动
    const sel = view.state.selection.main
    const anchor = Math.min(sel.anchor, workspace.draft.length)
    const head = Math.min(sel.head, workspace.draft.length)
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: workspace.draft },
      selection: { anchor, head },
      annotations: Transaction.addToHistory.of(false)
    })
  }
})

function toggleLivePreview(): void {
  livePreviewEnabled.value = !livePreviewEnabled.value
  if (view) {
    view.dispatch({
      effects: livePreviewCompartment.reconfigure(
        livePreviewEnabled.value ? buildLivePreviewExtensions() : []
      )
    })
    // 切换后焦点还给编辑器，可直接接着敲字（光标由 preserveSelectionOnExternalFocus 保持原位）
    view.focus()
  }
}
</script>

<template>
  <section class="editor-pane">
    <!-- 保留标签栏外观，只显示当前打开的真实笔记 -->
    <div class="tabs-bar">
      <div class="tab active">
        <span>📄 {{ activeFileName }}</span>
        <span v-if="isDirty" class="dirty-dot" title="有未保存更改">●</span>
      </div>
    </div>

    <div class="pane-header">
      <span>编辑区</span>
      <button
        class="mode-btn"
        :class="{ active: livePreviewEnabled }"
        type="button"
        :title="
          livePreviewEnabled
            ? '当前为实时预览，点击切换为纯源码模式'
            : '当前为纯源码模式，点击开启实时预览'
        "
        @click="toggleLivePreview"
      >
        <span class="mode-dot"></span>{{ livePreviewEnabled ? '实时预览' : '源码模式' }}
      </button>
    </div>

    <div class="editor-host-wrap">
      <div ref="hostRef" class="editor-host" aria-label="笔记编辑区"></div>
      <div v-if="!workspace.activeFilePath" class="editor-placeholder">
        在左侧点击一篇 .md 笔记开始编辑…
      </div>
    </div>

    <div class="pane-footer">
      <span>{{ statusText }}</span>
      <span>{{ workspace.draft.length }} 字</span>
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
  gap: 4px;
  padding: 0 8px;
  background-color: #19191d;
  border-bottom: 1px solid #2c2c33;
}

.tab {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
  color: #9b9aa6;
  border-bottom: 2px solid transparent;
  font-size: 12px;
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

.pane-header {
  height: 34px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 16px;
  font-size: 12px;
  color: #a3a2ae;
  background-color: #212126;
  border-bottom: 1px solid #2a2a31;
}

.mode-btn {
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

.pane-footer {
  display: flex;
  justify-content: space-between;
  padding: 6px 16px;
  font-size: 11px;
  color: #8e8c9b;
  background-color: #1b1b1f;
  border-top: 1px solid #282830;
}
</style>
