<script setup lang="ts">
import { computed } from 'vue'
import { saveActiveNote, workspace } from '../workspace'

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

function onInput(e: Event): void {
  workspace.draft = (e.target as HTMLTextAreaElement).value
}

function onKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    void saveActiveNote()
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
      <span class="badge">V1.0.0 纯文本编辑（支持 Ctrl+S / 自动保存）</span>
    </div>

    <textarea
      class="editor-textarea"
      :value="workspace.draft"
      :disabled="!workspace.activeFilePath"
      :placeholder="workspace.activeFilePath ? '' : '在左侧点击一篇 .md 笔记开始编辑…'"
      spellcheck="false"
      aria-label="笔记编辑区"
      @input="onInput"
      @keydown="onKeydown"
    ></textarea>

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

.badge {
  font-size: 11px;
  color: #8d84c4;
}

.editor-textarea {
  flex: 1;
  width: 100%;
  min-height: 0;
  padding: 20px 24px;
  box-sizing: border-box;
  resize: none;
  border: none;
  outline: none;
  background-color: transparent;
  color: #d8d8e0;
  font-family: Consolas, 'Courier New', monospace;
  font-size: 14px;
  line-height: 1.8;
}

.editor-textarea:disabled {
  color: #777582;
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
