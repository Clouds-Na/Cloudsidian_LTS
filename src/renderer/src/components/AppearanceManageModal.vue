<script setup lang="ts">
// 已安装主题管理子弹窗（F-60）：内置主题使用、外部主题使用与移入系统回收站（内联二次确认防误触，Esc 由 SettingsModal 统一分层处理）
import { onBeforeUnmount, ref, watch } from 'vue'
import { settingsState, updateSettingAction } from '../core/stores/settingsStore'
import { appearanceUiState, closeManageThemes } from '../core/stores/uiStore'
import { listThemes } from '../core/theme/themeRegistry'
import type { ThemePack } from '../core/theme/themeTypes'
import {
  appearanceAssetState,
  importExternalThemeFlow,
  openAppearanceFolderFlow,
  refreshAppearanceAssetsFlow,
  removeExternalThemeFlow
} from '../core/flows/appearanceFlow'

interface ManageRow {
  id: string
  name: string
  fileName: string | null
  kind: 'builtin' | 'external-css'
}

const builtinRows: ManageRow[] = listThemes()
  .filter((t: ThemePack) => t.kind === 'builtin')
  .map((t) => ({ id: t.id, name: t.name, fileName: null, kind: 'builtin' }))

const confirmFileName = ref<string | null>(null)
let confirmTimer: ReturnType<typeof setTimeout> | null = null

function clearConfirmTimer(): void {
  if (confirmTimer) {
    clearTimeout(confirmTimer)
    confirmTimer = null
  }
}

function onRemoveButtonClick(row: ManageRow): void {
  if (!row.fileName) return
  if (confirmFileName.value !== row.fileName) {
    confirmFileName.value = row.fileName
    clearConfirmTimer()
    confirmTimer = setTimeout(() => {
      confirmFileName.value = null
      confirmTimer = null
    }, 3500)
    return
  }
  clearConfirmTimer()
  confirmFileName.value = null
  void removeExternalThemeFlow(row.fileName)
}

function onUseRow(row: ManageRow): void {
  void updateSettingAction({ themeId: row.id })
}

watch(
  () => appearanceUiState.manageThemesOpen,
  (open) => {
    if (open) {
      confirmFileName.value = null
      clearConfirmTimer()
      void refreshAppearanceAssetsFlow()
    } else {
      clearConfirmTimer()
      confirmFileName.value = null
    }
  }
)

onBeforeUnmount(() => {
  clearConfirmTimer()
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="appearanceUiState.manageThemesOpen"
      class="atm-overlay"
      data-modal="appearance-manage"
      @mousedown.self="closeManageThemes"
    >
      <div class="atm-modal" role="dialog" aria-modal="true" aria-label="已安装主题管理">
        <div class="atm-header">
          <div>
            <h4 class="atm-title">已安装主题管理</h4>
            <div class="atm-subtitle">内置主题不可移除；外部主题移入系统回收站可还原</div>
          </div>
          <button
            class="atm-close"
            type="button"
            aria-label="关闭主题管理"
            data-action="close-theme-manage"
            @click="closeManageThemes"
          >
            ×
          </button>
        </div>

        <div class="atm-toolbar">
          <button
            class="atm-btn"
            type="button"
            data-action="manage-import-theme"
            @click="importExternalThemeFlow"
          >
            导入 .css 主题
          </button>
          <button
            class="atm-btn"
            type="button"
            data-action="manage-open-themes-dir"
            @click="openAppearanceFolderFlow('themes')"
          >
            打开主题目录
          </button>
          <button
            class="atm-btn"
            type="button"
            data-action="manage-refresh"
            :disabled="appearanceAssetState.loading"
            @click="refreshAppearanceAssetsFlow"
          >
            刷新
          </button>
        </div>

        <div class="atm-list">
          <div class="atm-group-title">内置主题（4）</div>
          <div v-for="row in builtinRows" :key="row.id" class="atm-row" :data-theme-row="row.id">
            <div class="atm-row-left">
              <span class="atm-badge atm-badge-builtin">内置</span>
              <span class="atm-name">{{ row.name }}</span>
            </div>
            <div class="atm-row-actions">
              <button
                v-if="settingsState.themeId === row.id"
                class="atm-btn atm-btn-using"
                type="button"
                disabled
              >
                使用中
              </button>
              <button
                v-else
                class="atm-btn"
                type="button"
                :data-use-theme="row.id"
                @click="onUseRow(row)"
              >
                使用
              </button>
            </div>
          </div>

          <div class="atm-group-title">
            外部主题（{{ appearanceAssetState.externalThemes.length }}）
          </div>
          <div v-if="appearanceAssetState.externalThemes.length === 0" class="atm-empty">
            暂无外部主题，可点击上方「导入 .css 主题」或手动放入 themes/ 目录后刷新。
          </div>
          <div
            v-for="asset in appearanceAssetState.externalThemes"
            :key="asset.id"
            class="atm-row"
            :data-theme-row="asset.id"
          >
            <div class="atm-row-left">
              <span class="atm-badge atm-badge-ext">外部</span>
              <span class="atm-name" :title="asset.fileName">{{ asset.name }}</span>
              <span class="atm-filename">{{ asset.fileName }}</span>
            </div>
            <div class="atm-row-actions">
              <button
                v-if="settingsState.themeId === asset.id"
                class="atm-btn atm-btn-using"
                type="button"
                disabled
              >
                使用中
              </button>
              <button
                v-else
                class="atm-btn"
                type="button"
                :data-use-theme="asset.id"
                @click="
                  onUseRow({
                    id: asset.id,
                    name: asset.name,
                    fileName: asset.fileName,
                    kind: 'external-css'
                  })
                "
              >
                使用
              </button>
              <button
                class="atm-btn atm-btn-danger"
                :class="{ 'is-confirming': confirmFileName === asset.fileName }"
                type="button"
                :data-remove-theme="asset.fileName"
                @click="
                  onRemoveButtonClick({
                    id: asset.id,
                    name: asset.name,
                    fileName: asset.fileName,
                    kind: 'external-css'
                  })
                "
              >
                {{ confirmFileName === asset.fileName ? '确认移入回收站？' : '移除' }}
              </button>
            </div>
          </div>
        </div>

        <div class="atm-footer">
          <span class="atm-esc-hint">按 Esc 先关闭本管理窗口，再按一次关闭设置</span>
          <button
            class="atm-btn"
            type="button"
            data-action="done-theme-manage"
            @click="closeManageThemes"
          >
            完成
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.atm-overlay {
  position: fixed;
  inset: 0;
  z-index: 320;
  background: var(--overlay-bg);
  font-family: var(--ui-font);
}

.atm-modal {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 640px;
  max-width: 92vw;
  max-height: 82vh;
  background: var(--bg-modal);
  color: var(--text-1);
  border: 1px solid var(--border-strong);
  border-radius: 13px;
  box-shadow: var(--shadow-modal);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.atm-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 15px 20px 12px;
  border-bottom: 1px solid var(--border);
}

.atm-title {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
}

.atm-subtitle {
  font-size: 11.5px;
  color: var(--text-3);
  margin-top: 3px;
}

.atm-close {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--text-3);
  font-size: 20px;
  cursor: pointer;
}

.atm-close:hover {
  background: var(--bg-hover);
  color: var(--text-1);
}

.atm-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 20px;
  border-bottom: 1px solid var(--border);
  background: var(--bg-modal-nav);
}

.atm-list {
  flex: 1;
  overflow-y: auto;
  padding: 8px 20px 14px;
  scrollbar-color: var(--scrollbar) transparent;
}

.atm-group-title {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--text-3);
  padding: 10px 0 6px;
}

.atm-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 9px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
  margin-bottom: 4px;
  background: var(--bg-modal-nav);
}

.atm-row:hover {
  border-color: var(--border-strong);
}

.atm-row-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.atm-badge {
  font-size: 10.5px;
  padding: 1px 7px;
  border-radius: 999px;
  flex-shrink: 0;
  font-weight: 600;
}

.atm-badge-builtin {
  background: var(--bg-btn);
  color: var(--text-2);
  border: 1px solid var(--border);
}

.atm-badge-ext {
  background: var(--accent-soft);
  color: var(--accent-fg);
  border: 1px solid var(--accent-border);
}

.atm-name {
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.atm-filename {
  font-size: 11px;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.atm-row-actions {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  flex-shrink: 0;
}

.atm-btn {
  font-family: var(--ui-font);
  font-size: 12px;
  padding: 5px 11px;
  border-radius: 7px;
  background: var(--bg-btn);
  color: var(--text-1);
  border: 1px solid var(--border-strong);
  cursor: pointer;
  white-space: nowrap;
}

.atm-btn:hover {
  background: var(--bg-btn-hover);
  border-color: var(--accent-border);
}

.atm-btn:disabled {
  cursor: default;
}

.atm-btn-using {
  background: var(--accent-soft);
  color: var(--accent-fg);
  border-color: var(--accent-border);
  opacity: 1;
}

.atm-btn-danger {
  color: var(--danger);
}

.atm-btn-danger:hover {
  border-color: var(--danger);
}

.atm-btn-danger.is-confirming {
  background: var(--danger);
  color: var(--text-on-accent, #fff);
  border-color: var(--danger);
}

.atm-empty {
  font-size: 12px;
  color: var(--text-3);
  padding: 8px 10px 12px;
}

.atm-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 11px 20px;
  border-top: 1px solid var(--border);
  background: var(--bg-modal-footer);
}

.atm-esc-hint {
  font-size: 11px;
  color: var(--text-3);
}
</style>
