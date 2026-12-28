<script setup lang="ts">
// 组合小太阳（F-60 comboSun）：左半点击切明暗（system 按当前解析色切相反固定档），右半箭头弹出主题快切浮层
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { BaseMode } from '../../../shared/settings'
import { settingsState, updateSettingAction } from '../core/stores/settingsStore'
import {
  appearanceUiState,
  closeTopQuickOpen,
  openSettings,
  toggleTopQuickOpen
} from '../core/stores/uiStore'
import { listThemes } from '../core/theme/themeRegistry'
import { ACCENT_PRESET_COLORS, BASE_MODE_OPTIONS } from '../core/theme/appearancePresets'
import { appearanceAssetState, refreshAppearanceAssetsFlow } from '../core/flows/appearanceFlow'

withDefaults(
  defineProps<{
    /** 左半按钮保留的原 data-action 锚点：'toggle-color-mode' 或 'toggle-color-mode-bar' */
    actionKey?: string
  }>(),
  { actionKey: 'toggle-color-mode' }
)

const rootRef = ref<HTMLDivElement | null>(null)
const popRef = ref<HTMLDivElement | null>(null)
const popPos = ref<{ top: string; right: string }>({ top: '42px', right: '16px' })
const systemDark = ref(false)

let mql: MediaQueryList | null = null

const isLightNow = computed<boolean>(() => {
  if (settingsState.baseMode === 'system') return !systemDark.value
  return settingsState.baseMode !== 'dark'
})

const themeOptions = computed(() => {
  const builtin = listThemes()
    .filter((t) => t.kind === 'builtin')
    .map((t) => ({ id: t.id, label: t.name }))
  const ext = appearanceAssetState.externalThemes.map((t) => ({
    id: t.id,
    label: `${t.name}（外部）`
  }))
  const all = [...builtin, ...ext]
  if (settingsState.themeId && !all.some((o) => o.id === settingsState.themeId)) {
    all.push({ id: settingsState.themeId, label: `${settingsState.themeId}（加载中…）` })
  }
  return all
})

const colorPickerValue = computed(() => settingsState.accentColor ?? '#d97757')

function updatePopPosition(): void {
  const rect = rootRef.value?.getBoundingClientRect()
  if (!rect) return
  const top = Math.round(rect.bottom + 6)
  const right = Math.max(8, Math.round(window.innerWidth - rect.right))
  popPos.value = { top: `${top}px`, right: `${right}px` }
}

function onLeftModeClick(): void {
  const next: BaseMode = isLightNow.value ? 'dark' : 'light'
  void updateSettingAction({ baseMode: next })
}

function onCaretClick(): void {
  const willOpen = !appearanceUiState.topQuickOpen
  toggleTopQuickOpen()
  if (willOpen) {
    updatePopPosition()
    void refreshAppearanceAssetsFlow()
  }
}

function onQuickThemeChange(e: Event): void {
  const value = (e.target as HTMLSelectElement | null)?.value
  if (typeof value === 'string' && value.length > 0) {
    void updateSettingAction({ themeId: value })
  }
}

function onQuickBaseMode(mode: BaseMode): void {
  void updateSettingAction({ baseMode: mode })
}

function onQuickAccent(color: string): void {
  void updateSettingAction({ accentColor: color })
}

function onQuickResetAccent(): void {
  void updateSettingAction({ accentColor: null })
}

function onQuickCustomAccent(e: Event): void {
  const value = (e.target as HTMLInputElement | null)?.value
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) {
    void updateSettingAction({ accentColor: value.toLowerCase() })
  }
}

function onOpenFullThemeSettings(): void {
  openSettings('appear')
}

function onWindowMousedownCapture(e: MouseEvent): void {
  if (!appearanceUiState.topQuickOpen) return
  const target = e.target as Node | null
  if (!target) return
  if (rootRef.value?.contains(target) || popRef.value?.contains(target)) return
  closeTopQuickOpen()
}

function onWindowKeydownCapture(e: KeyboardEvent): void {
  if (e.key === 'Escape' && appearanceUiState.topQuickOpen) {
    e.preventDefault()
    e.stopPropagation()
    closeTopQuickOpen()
  }
}

function syncSystemDark(): void {
  if (mql) systemDark.value = mql.matches
  else if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    systemDark.value = window.matchMedia('(prefers-color-scheme: dark)').matches
  }
}

onMounted(() => {
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mql = window.matchMedia('(prefers-color-scheme: dark)')
    syncSystemDark()
    mql.addEventListener('change', syncSystemDark)
  }
  window.addEventListener('mousedown', onWindowMousedownCapture, true)
  window.addEventListener('keydown', onWindowKeydownCapture, true)
})

onBeforeUnmount(() => {
  if (mql) {
    mql.removeEventListener('change', syncSystemDark)
    mql = null
  }
  window.removeEventListener('mousedown', onWindowMousedownCapture, true)
  window.removeEventListener('keydown', onWindowKeydownCapture, true)
  // 组件卸载时收起浮层防孤儿浮层残留（例如隐藏面包屑副栏使按钮挪到顶栏时）
  closeTopQuickOpen()
})
</script>

<template>
  <div ref="rootRef" class="theme-combo" :data-action-key="actionKey">
    <div class="theme-combo-pill">
      <button
        class="theme-mode-btn theme-combo-left"
        type="button"
        :title="
          settingsState.baseMode === 'system'
            ? isLightNow
              ? '当前跟随系统（浅色），点击切到固定深色'
              : '当前跟随系统（深色），点击切到固定浅色'
            : isLightNow
              ? '当前为浅色，点击切换为深色'
              : '当前为深色，点击切换为浅色'
        "
        :aria-label="isLightNow ? '切换为深色' : '切换为浅色'"
        :data-action="actionKey"
        data-part="toggle-mode"
        @click="onLeftModeClick"
      >
        <svg
          v-if="isLightNow"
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

      <button
        class="theme-combo-caret"
        :class="{ open: appearanceUiState.topQuickOpen }"
        type="button"
        title="快速切换主题与颜色"
        aria-label="打开主题快切浮层"
        :aria-expanded="appearanceUiState.topQuickOpen"
        data-action="toggle-theme-quick"
        data-part="toggle-popover"
        @click="onCaretClick"
      >
        <svg
          viewBox="0 0 16 16"
          width="11"
          height="11"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
    </div>

    <Teleport to="body">
      <div
        v-if="appearanceUiState.topQuickOpen"
        ref="popRef"
        class="tq-pop"
        role="dialog"
        aria-label="主题快速切换"
        :style="{ top: popPos.top, right: popPos.right }"
      >
        <div class="tq-title">快速切换主题</div>

        <div class="tq-row">
          <span class="tq-label">主题包</span>
          <select
            class="tq-select"
            :value="settingsState.themeId"
            data-action="quick-theme-select"
            aria-label="快切主题包"
            @change="onQuickThemeChange"
          >
            <option v-for="opt in themeOptions" :key="opt.id" :value="opt.id">
              {{ opt.label }}
            </option>
          </select>
        </div>

        <div class="tq-row">
          <span class="tq-label">明暗</span>
          <div class="tq-seg" role="group" aria-label="快切明暗">
            <button
              v-for="opt in BASE_MODE_OPTIONS"
              :key="opt.value"
              class="tq-seg-btn"
              :class="{ 'is-active': settingsState.baseMode === opt.value }"
              :data-mode="opt.value"
              data-action="quick-base-mode"
              type="button"
              @click="onQuickBaseMode(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <div class="tq-row tq-row-swatch">
          <span class="tq-label">强调色</span>
          <div class="tq-swatches">
            <button
              class="tq-sw-default"
              :class="{ 'is-active': settingsState.accentColor === null }"
              type="button"
              data-action="quick-reset-accent"
              title="恢复主题默认色"
              @click="onQuickResetAccent"
            >
              默认
            </button>
            <button
              v-for="c in ACCENT_PRESET_COLORS"
              :key="c.value"
              class="tq-sw-dot"
              :class="{
                'is-active': settingsState.accentColor?.toLowerCase() === c.value.toLowerCase()
              }"
              :style="{ backgroundColor: c.value }"
              :data-accent="c.value"
              type="button"
              :title="c.label"
              :aria-label="`强调色 ${c.label}`"
              @click="onQuickAccent(c.value)"
            ></button>
            <label class="tq-sw-custom" title="自定义强调色">
              <input
                type="color"
                class="tq-color-input"
                :value="colorPickerValue"
                data-action="quick-custom-accent"
                aria-label="快切自定义强调色"
                @change="onQuickCustomAccent"
              />
              <span aria-hidden="true">+</span>
            </label>
          </div>
        </div>

        <div class="tq-footer">
          <button
            class="tq-open-settings"
            type="button"
            data-action="open-full-theme-settings"
            @click="onOpenFullThemeSettings"
          >
            打开完整主题设置 →
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.theme-combo {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
}

.theme-combo-pill {
  display: inline-flex;
  align-items: stretch;
  height: 25px;
  border: 1px solid var(--theme-btn-border);
  border-radius: 999px;
  background-color: var(--theme-btn-bg);
  color: var(--theme-btn-fg);
  overflow: hidden;
  transition:
    border-color 0.12s ease,
    background-color 0.12s ease;
}

.theme-combo-pill:hover {
  border-color: var(--accent-border);
  background-color: var(--theme-btn-hover-bg);
}

.theme-mode-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 25px;
  height: 23px;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}

.theme-mode-btn:hover {
  background-color: var(--theme-btn-hover-bg);
  color: var(--theme-btn-hover-fg);
}

.theme-combo-caret {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 23px;
  padding: 0;
  border: none;
  border-left: 1px solid var(--theme-btn-border);
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}

.theme-combo-caret svg {
  transition: transform 0.15s ease;
}

.theme-combo-caret.open svg {
  transform: rotate(180deg);
}

.theme-combo-caret:hover {
  background-color: var(--theme-btn-hover-bg);
  color: var(--text-1);
}

.tq-pop {
  position: fixed;
  z-index: 350;
  width: 296px;
  padding: 13px 14px 11px;
  background: var(--bg-menu);
  color: var(--text-1);
  border: 1px solid var(--border-strong);
  border-radius: 12px;
  box-shadow: var(--shadow-modal);
  font-family: var(--ui-font);
}

.tq-title {
  font-size: 12.5px;
  font-weight: 700;
  margin-bottom: 10px;
  color: var(--accent-fg);
}

.tq-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 11px;
}

.tq-row-swatch {
  margin-bottom: 10px;
}

.tq-label {
  font-size: 11px;
  color: var(--text-3);
}

.tq-select {
  width: 100%;
  font-family: var(--ui-font);
  font-size: 12px;
  padding: 5px 8px;
  border-radius: 7px;
  background: var(--bg-input);
  color: var(--text-1);
  border: 1px solid var(--border-strong);
  outline: none;
  cursor: pointer;
}

.tq-select:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.tq-seg {
  display: flex;
  gap: 4px;
  padding: 2px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  border-radius: 999px;
}

.tq-seg-btn {
  flex: 1;
  font-family: var(--ui-font);
  font-size: 11px;
  padding: 3px 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
}

.tq-seg-btn.is-active {
  background: var(--accent-soft);
  color: var(--accent-fg);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px var(--accent-border);
}

.tq-swatches {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
}

.tq-sw-default {
  font-family: var(--ui-font);
  font-size: 10.5px;
  padding: 3px 7px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--bg-btn);
  color: var(--text-2);
  cursor: pointer;
}

.tq-sw-default.is-active {
  background: var(--accent-soft);
  color: var(--accent-fg);
  border-color: var(--accent-border);
}

.tq-sw-dot {
  width: 19px;
  height: 19px;
  border-radius: 50%;
  border: 2px solid var(--bg-menu);
  box-shadow: 0 0 0 1px var(--border-strong);
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
}

.tq-sw-dot.is-active {
  box-shadow:
    0 0 0 2px var(--bg-menu),
    0 0 0 3.5px var(--accent);
}

.tq-sw-custom {
  position: relative;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 1px dashed var(--accent-border);
  background: var(--accent-soft);
  color: var(--accent-fg);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  cursor: pointer;
  overflow: hidden;
  flex-shrink: 0;
}

.tq-color-input {
  position: absolute;
  inset: -4px;
  width: 30px;
  height: 30px;
  opacity: 0;
  cursor: pointer;
}

.tq-footer {
  border-top: 1px solid var(--border);
  padding-top: 8px;
}

.tq-open-settings {
  width: 100%;
  font-family: var(--ui-font);
  font-size: 12px;
  padding: 6px 10px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--accent-fg);
  cursor: pointer;
  text-align: center;
  font-weight: 600;
}

.tq-open-settings:hover {
  background: var(--accent-soft);
  border-color: var(--accent-border);
}
</style>
