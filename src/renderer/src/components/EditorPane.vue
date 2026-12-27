<script setup lang="ts">
import { settingsState, updateSettingAction } from '../core/stores/settingsStore'
import {
  getActiveTab,
  getCachedEditorState,
  notifyTabEdited,
  saveActiveNote,
  setCachedEditorState,
  tabsState
} from '../core/stores/tabsStore'
import { registerEditorFocusHandler, showToast } from '../core/stores/uiStore'
import { vaultState } from '../core/stores/vaultStore'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { EditorController } from '../editor/EditorController'
import { countPureCodeLines } from '../editor/codeCopyRules'

const hostRef = ref<HTMLDivElement | null>(null)

// 布局 2（F-38 用户拍板）：副栏左侧显示真实路径面包屑「仓库名 › 相对目录 › 文件名」
const vaultDisplayName = computed<string>(() => {
  if (!vaultState.rootPath) return '未打开仓库'
  return vaultState.rootPath.split(/[\\/]/).filter(Boolean).pop() ?? vaultState.rootPath
})

const breadcrumbItems = computed<string[]>(() => {
  if (!vaultState.rootPath) return ['未打开仓库']
  if (!tabsState.activeFilePath) return [vaultDisplayName.value, '未选择笔记']
  const normRoot = vaultState.rootPath.replace(/[\\/]+$/, '')
  const normFile = tabsState.activeFilePath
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

const editorController = new EditorController({
  getActiveTab: () => getActiveTab() ?? null,
  getActiveTabId: () => tabsState.activeTabId,
  hasTab: (tab) => tabsState.tabs.includes(tab),
  getCachedEditorState,
  setCachedEditorState,
  notifyTabEdited,
  saveActiveNote: () => {
    void saveActiveNote()
  },
  getLivePreviewEnabled: () => settingsState.livePreviewEnabled,
  getLineWrapEnabled: () => settingsState.lineWrapEnabled,
  getQuoteRevealMode: () => settingsState.quoteRevealMode,
  getPendingEditorJump: () => tabsState.pendingEditorJump,
  registerFocusHandler: registerEditorFocusHandler,
  onCopyCode: handleCopyCodeText,
  onCopyEmptyCode: handleCopyEmptyCode
})

onMounted(() => {
  if (hostRef.value) editorController.mount(hostRef.value)
})

onBeforeUnmount(() => {
  editorController.destroy()
})

function toggleColorModeFromUi(): void {
  // 与设置面板「界面明暗外观」及顶栏兜底按钮共用同一 baseMode 状态与持久化链路
  void updateSettingAction({ baseMode: settingsState.baseMode === 'light' ? 'dark' : 'light' })
}

function toggleLivePreview(): void {
  // 副栏/标签栏模式按钮点击同样走设置持久化（与设置面板双向同步、重启记忆）
  void updateSettingAction({ livePreviewEnabled: !settingsState.livePreviewEnabled })
  // 从工具栏按钮点击时把焦点还给编辑器；设置弹窗内改开关不经过这里，焦点留在弹窗内
  editorController.focus()
}
</script>

<template>
  <section class="editor-pane">
    <div v-if="settingsState.showBreadcrumb" class="pane-header">
      <div
        class="breadcrumb"
        :title="tabsState.activeFilePath || vaultState.rootPath || '未打开仓库'"
      >
        <template v-for="(part, index) in breadcrumbItems" :key="index">
          <span v-if="index > 0" class="crumb-sep" aria-hidden="true">›</span>
          <span
            :class="
              index === breadcrumbItems.length - 1 && tabsState.activeFilePath
                ? 'crumb-current'
                : 'crumb-dir'
            "
          >
            {{ part }}
          </span>
        </template>
      </div>
      <div class="pane-actions">
        <button
          class="mode-btn"
          :class="{ active: settingsState.livePreviewEnabled }"
          type="button"
          :title="
            settingsState.livePreviewEnabled
              ? '当前为实时预览，点击切换为纯源码模式'
              : '当前为纯源码模式，点击开启实时预览'
          "
          @click="toggleLivePreview"
        >
          <span class="mode-dot"></span
          >{{ settingsState.livePreviewEnabled ? '实时预览' : '源码模式' }}
        </button>

        <button
          class="theme-mode-btn"
          type="button"
          :title="
            settingsState.baseMode === 'light'
              ? '当前为 Claude 暖纸浅色，点击切换为暖墨深色（框架占位）'
              : '当前为暖墨深色占位，点击切回 Claude 暖纸浅色'
          "
          :aria-label="settingsState.baseMode === 'light' ? '切换为暖墨深色' : '切换为暖纸浅色'"
          data-action="toggle-color-mode"
          @click="toggleColorModeFromUi"
        >
          <svg
            v-if="settingsState.baseMode === 'light'"
            viewBox="0 0 24 24"
            width="13"
            height="13"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="4" />
            <path
              d="M12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"
            />
          </svg>
          <svg
            v-else
            viewBox="0 0 24 24"
            width="13"
            height="13"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5a8.5 8.5 0 1 0 10.7 10.7z" />
          </svg>
        </button>
      </div>
    </div>

    <div class="editor-host-wrap">
      <div ref="hostRef" class="editor-host" aria-label="笔记编辑区"></div>
      <div v-if="!tabsState.activeFilePath" class="editor-placeholder">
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
  background-color: var(--bg-editor);
}

.pane-header {
  height: 34px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px;
  font-family: var(--ui-font);
  font-size: 12px;
  color: var(--text-2);
  background-color: var(--bg-subbar);
  border-bottom: 1px solid var(--border);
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
  color: var(--crumb-sep);
  flex-shrink: 0;
}

.crumb-dir {
  color: var(--crumb-dir);
  overflow: hidden;
  text-overflow: ellipsis;
}

.crumb-current {
  color: var(--crumb-current);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pane-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.mode-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  font-family: var(--ui-font);
  font-size: 11px;
  color: var(--mode-btn-fg);
  background-color: var(--mode-btn-bg);
  border: 1px solid var(--mode-btn-border);
  border-radius: 999px;
  cursor: pointer;
}

.mode-btn:hover {
  background-color: var(--mode-btn-hover-bg);
  color: var(--mode-btn-hover-fg);
}

.mode-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: var(--mode-btn-dot);
}

.mode-btn.active {
  color: var(--mode-btn-active-fg);
  border-color: var(--mode-btn-active-border);
  background-color: var(--mode-btn-active-bg);
}

.mode-btn.active .mode-dot {
  background-color: var(--mode-btn-active-dot);
}

.theme-mode-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 1px solid var(--theme-btn-border);
  border-radius: 50%;
  background-color: var(--theme-btn-bg);
  color: var(--theme-btn-fg);
  cursor: pointer;
  transition:
    background-color 0.12s ease,
    color 0.12s ease,
    border-color 0.12s ease;
}
.theme-mode-btn:hover {
  background-color: var(--theme-btn-hover-bg);
  color: var(--theme-btn-hover-fg);
  border-color: var(--accent-border);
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
  background-color: var(--cm-bg);
}

.editor-host :deep(.cm-gutters) {
  background-color: var(--cm-gutter-bg);
}

.editor-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: var(--ui-font);
  color: var(--cm-placeholder-fg);
  font-size: 14px;
  pointer-events: none;
}
</style>
