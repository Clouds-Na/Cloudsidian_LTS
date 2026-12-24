<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import Sidebar from './components/Sidebar.vue'
import EditorPane from './components/EditorPane.vue'
import PromptDialog from './components/PromptDialog.vue'
import QuickOpen from './components/QuickOpen.vue'
import {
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

// 捕获阶段拦截 Ctrl/Cmd+P，优先于 CM6 与浏览器默认「打印网页」行为；Ctrl+Shift+P 留给未来命令面板
function onCaptureKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
    e.preventDefault()
    e.stopPropagation()
    toggleQuickOpen()
  }
}

onMounted(() => {
  initExternalFileSync()
  void loadWorkspace()
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('keydown', onCaptureKeydown, true)
})

onBeforeUnmount(() => {
  disposeExternalFileSync()
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('keydown', onCaptureKeydown, true)
})
</script>

<template>
  <div class="app-shell">
    <div class="app-body">
      <Sidebar />
      <EditorPane />
    </div>

    <footer class="status-bar">
      <span>Cloudsidian V2.1.0 · 本地纯 Markdown 笔记</span>
      <span>{{ workspace.activeFilePath ? '笔记已打开' : '就绪' }}</span>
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

.status-bar {
  height: 26px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 14px;
  font-size: 11px;
  color: #8d8c98;
  background-color: #19191d;
  border-top: 1px solid #2c2c33;
}
</style>
