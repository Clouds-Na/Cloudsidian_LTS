<script setup lang="ts">
import {
  resetSettingsAction,
  updateSettingAction,
  settingsState
} from '../core/stores/settingsStore'
import {
  appearanceUiState,
  closeManageThemes,
  closeSettings,
  settingsNavState,
  uiState
} from '../core/stores/uiStore'
import type { SettingsCategoryId } from '../core/stores/uiStore'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { buildSelectPatch, getListSettingsSchema } from '../../../shared/settingsSchema'
import type { AppSettings } from '../../../shared/settings'
import ThemeAppearanceSection from './ThemeAppearanceSection.vue'
import AppearanceManageModal from './AppearanceManageModal.vue'

type CategoryId = SettingsCategoryId
type SettingItem = ReturnType<typeof getListSettingsSchema>[number]

const categories: Array<{ id: CategoryId; title: string }> = [
  { id: 'editor', title: '编辑器' },
  { id: 'appear', title: '外观与侧栏' },
  { id: 'vault', title: '文件与仓库' }
]

// 通用 v-for 列表项（排除由顶部主题区块渲染的 baseMode 明暗胶囊；appear 组 3 行 + editor 5 + vault 3 = 11 行）
const items: SettingItem[] = getListSettingsSchema()

const activeCategory = ref<CategoryId>('editor')
const closeBtnRef = ref<HTMLButtonElement | null>(null)
const resetHintActive = ref(false)
let hintTimer: ReturnType<typeof setTimeout> | null = null

const visibleItems = computed<SettingItem[]>(() =>
  items.filter((i) => i.visibleInPanel && i.group === activeCategory.value)
)
const currentCategoryTitle = computed<string>(
  () => categories.find((c) => c.id === activeCategory.value)?.title ?? '设置'
)

function boolVal(key: keyof AppSettings): boolean {
  return Boolean(settingsState[key])
}

function onSwitchClick(item: SettingItem): void {
  if (item.kind !== 'switch') return
  const nextVal = !boolVal(item.key)
  void updateSettingAction({ [item.key]: nextVal } as Partial<AppSettings>)
}

function onSelectChange(item: SettingItem, e: Event): void {
  const raw = (e.target as HTMLSelectElement | null)?.value
  if (raw === undefined) return
  try {
    void updateSettingAction(buildSelectPatch(item.key, raw))
  } catch (err) {
    // 非法下拉值拒绝写入，绝不用 else 兜底强转到其它字段（如 defaultExpandMode）
    console.warn('[Settings] 忽略非法下拉值:', item.key, raw, err)
  }
}

async function onResetClick(): Promise<void> {
  const ok = await resetSettingsAction()
  if (!ok) return
  resetHintActive.value = true
  if (hintTimer) clearTimeout(hintTimer)
  hintTimer = setTimeout(() => {
    resetHintActive.value = false
    hintTimer = null
  }, 2200)
}

function onWindowKeydownCapture(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    // Esc 分层：先只关闭上层「已安装主题管理」子弹窗，再按一次才关设置弹窗
    if (appearanceUiState.manageThemesOpen) {
      closeManageThemes()
      return
    }
    closeSettings()
  }
}

function applyRequestedCategory(): void {
  const req = settingsNavState.requestedCategory
  if (req === 'editor' || req === 'appear' || req === 'vault') {
    activeCategory.value = req
  }
  settingsNavState.requestedCategory = ''
}

watch(
  () => uiState.settingsOpen,
  (open, _old, onCleanup) => {
    if (!open) return
    applyRequestedCategory()
    window.addEventListener('keydown', onWindowKeydownCapture, true)
    onCleanup(() => window.removeEventListener('keydown', onWindowKeydownCapture, true))
    nextTick(() => closeBtnRef.value?.focus())
  }
)

// 设置弹窗已打开时，外部再次请求直达某分类（例如浮层「打开完整主题设置 →」）
watch(
  () => settingsNavState.requestedCategory,
  (req) => {
    if (uiState.settingsOpen && req) applyRequestedCategory()
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeydownCapture, true)
  if (hintTimer) clearTimeout(hintTimer)
})
</script>

<template>
  <div v-if="uiState.settingsOpen" class="settings-overlay" @mousedown.self="closeSettings">
    <div class="settings-modal" role="dialog" aria-modal="true" aria-label="设置">
      <aside class="settings-nav">
        <div>
          <div class="settings-nav-title">设置</div>
          <div
            v-for="c in categories"
            :key="c.id"
            class="settings-nav-item"
            :class="{ active: activeCategory === c.id }"
            :data-category="c.id"
            role="button"
            tabindex="0"
            @click="activeCategory = c.id"
            @keydown.enter="activeCategory = c.id"
          >
            {{ c.title }}
          </div>
        </div>
        <div class="settings-nav-foot">
          快捷键：Ctrl + , 开关设置<br />
          Esc 关闭并回到编辑器<br />
          所有修改即时生效并自动保存
        </div>
      </aside>

      <section class="settings-main">
        <div class="settings-header">
          <h3>{{ currentCategoryTitle }}</h3>
          <button
            ref="closeBtnRef"
            class="s-close"
            type="button"
            title="关闭 (Esc)"
            aria-label="关闭设置"
            @click="closeSettings"
          >
            ×
          </button>
        </div>

        <div class="settings-body">
          <ThemeAppearanceSection v-if="activeCategory === 'appear'" />
          <div v-for="item in visibleItems" :key="item.key" class="s-opt-row">
            <div class="s-opt-text">
              <div class="s-opt-name">{{ item.name }}</div>
              <div class="s-opt-desc">{{ item.desc }}</div>
            </div>
            <button
              v-if="item.kind === 'switch'"
              class="s-switch"
              :class="{ on: boolVal(item.key) }"
              :data-setting-key="item.key"
              type="button"
              role="switch"
              :aria-checked="boolVal(item.key)"
              @click="onSwitchClick(item)"
            ></button>
            <select
              v-else
              class="s-select"
              :data-setting-key="item.key"
              :value="String(settingsState[item.key])"
              @change="onSelectChange(item, $event)"
            >
              <option v-for="c in item.choices" :key="c.value" :value="c.value">
                {{ c.label }}
              </option>
            </select>
          </div>
        </div>

        <div class="settings-footer">
          <button
            class="s-btn-reset"
            type="button"
            data-action="reset-settings"
            @click="onResetClick"
          >
            恢复默认设置
          </button>
          <div class="s-foot-r">
            <span class="s-saved-hint">{{
              resetHintActive ? '已恢复默认设置' : '所有更改已自动保存'
            }}</span>
            <button class="s-btn-done" type="button" @click="closeSettings">完成</button>
          </div>
        </div>
      </section>
    </div>
    <AppearanceManageModal />
  </div>
</template>

<style scoped>
.settings-overlay {
  position: fixed;
  inset: 0;
  z-index: 90;
  background: var(--overlay-bg);
}

.settings-modal {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 780px;
  max-width: 94vw;
  height: 550px;
  max-height: 88vh;
  font-family: var(--ui-font);
  background: var(--bg-modal);
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  box-shadow: var(--shadow-modal);
  display: flex;
  overflow: hidden;
  color: var(--text-1);
}

.settings-nav {
  width: 178px;
  flex-shrink: 0;
  background: var(--bg-modal-nav);
  border-right: 1px solid var(--border);
  padding: 16px 10px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.settings-nav-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--text-1);
  padding: 0 10px 14px;
}

.settings-nav-item {
  padding: 8px 11px;
  border-radius: 8px;
  font-size: 12.5px;
  color: var(--text-2);
  cursor: pointer;
  margin-bottom: 3px;
  user-select: none;
  outline: none;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}

.settings-nav-item:hover {
  background: var(--bg-hover);
  color: var(--text-1);
}

.settings-nav-item.active {
  background: var(--accent-soft);
  color: var(--accent-fg);
  font-weight: 600;
}

.settings-nav-foot {
  font-size: 10.5px;
  color: var(--text-3);
  padding: 10px 10px 0;
  border-top: 1px solid var(--border);
  line-height: 1.65;
}

.settings-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.settings-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  border-bottom: 1px solid var(--border);
  flex-shrink: 0;
}

.settings-header h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: var(--text-1);
}

.s-close {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  border: none;
  background: transparent;
  color: var(--text-3);
  font-size: 20px;
  cursor: pointer;
  line-height: 1;
}

.s-close:hover {
  background: var(--bg-hover);
  color: var(--text-1);
}

.settings-body {
  flex: 1;
  overflow-y: auto;
  padding: 8px 20px 16px;
  scrollbar-color: var(--scrollbar) transparent;
}

.settings-body::-webkit-scrollbar {
  width: 8px;
}

.settings-body::-webkit-scrollbar-thumb {
  background: var(--scrollbar);
  border-radius: 4px;
}

.s-opt-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 14px 0;
  border-bottom: 1px solid var(--s-row-border);
}

.s-opt-row:last-child {
  border-bottom: none;
}

.s-opt-text {
  min-width: 0;
}

.s-opt-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-1);
}

.s-opt-desc {
  font-size: 11.5px;
  color: var(--text-3);
  margin-top: 3px;
  line-height: 1.5;
}

.s-switch {
  position: relative;
  width: 36px;
  height: 20px;
  border-radius: 999px;
  background: var(--s-switch-bg);
  border: none;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.15s ease;
  padding: 0;
}

.s-switch::after {
  content: '';
  position: absolute;
  left: 3px;
  top: 3px;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: var(--s-switch-knob);
  transition: transform 0.15s ease;
}

.s-switch.on {
  background: var(--s-switch-on-bg);
}

.s-switch.on::after {
  transform: translateX(16px);
}

.s-select {
  font-family: var(--ui-font);
  background: var(--s-select-bg);
  color: var(--s-select-fg);
  border: 1px solid var(--s-select-border);
  border-radius: 7px;
  padding: 5px 10px;
  font-size: 12px;
  outline: none;
  cursor: pointer;
  flex-shrink: 0;
  min-width: 172px;
  transition:
    border-color 0.12s ease,
    box-shadow 0.12s ease;
}

.s-select:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.settings-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 20px;
  border-top: 1px solid var(--border);
  flex-shrink: 0;
  background: var(--bg-modal-footer);
  gap: 10px;
}

.s-btn-reset {
  font-family: var(--ui-font);
  font-size: 12px;
  padding: 6px 12px;
  border-radius: 7px;
  background: var(--s-reset-bg);
  color: var(--s-reset-fg);
  border: 1px solid var(--s-reset-border);
  cursor: pointer;
}

.s-btn-reset:hover {
  border-color: var(--accent-border);
  background: var(--s-reset-hover-bg);
}

.s-foot-r {
  display: flex;
  align-items: center;
  gap: 14px;
}

.s-saved-hint {
  font-size: 11px;
  color: var(--ok-fg);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}

.s-saved-hint::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ok-dot);
  display: inline-block;
}

.s-btn-done {
  font-family: var(--ui-font);
  font-size: 12px;
  padding: 6px 16px;
  border-radius: 7px;
  background: var(--s-done-bg);
  color: var(--s-done-fg);
  border: none;
  cursor: pointer;
  font-weight: 600;
}

.s-btn-done:hover {
  background: var(--s-done-hover-bg);
}
</style>
