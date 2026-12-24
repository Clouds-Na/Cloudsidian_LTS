<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import Sidebar from './components/Sidebar.vue'
import EditorPane from './components/EditorPane.vue'
import PreviewPane from './components/PreviewPane.vue'
import PromptDialog from './components/PromptDialog.vue'
import { loadWorkspace, saveActiveNote, workspace } from './workspace'

function onGlobalKeydown(e: KeyboardEvent): void {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault()
    void saveActiveNote()
  }
}

onMounted(() => {
  void loadWorkspace()
  window.addEventListener('keydown', onGlobalKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
})
</script>

<template>
  <div class="app-shell">
    <div class="app-body">
      <Sidebar />
      <EditorPane />
      <PreviewPane />
    </div>

    <footer class="status-bar">
      <span>Cloudsidian V1.0.0 MVP · 本地纯 Markdown 笔记</span>
      <span>{{ workspace.activeFilePath ? '笔记已打开' : '就绪' }}</span>
    </footer>

    <PromptDialog />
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
