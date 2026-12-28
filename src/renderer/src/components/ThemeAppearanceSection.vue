<script setup lang="ts">
// 设置「外观与侧栏」顶部主题区块（F-60 摆法 B）：主题下拉 + 明暗三档胶囊 + 色盘 + 外部主题入口 + 底部片段折叠卡
import { computed, onMounted, ref } from 'vue'
import type { BaseMode } from '../../../shared/settings'
import type { SnippetAsset } from '../../../shared/appearance'
import { isValidCssAssetFileName } from '../../../shared/appearance'
import { settingsState, updateSettingAction } from '../core/stores/settingsStore'
import { openManageThemes } from '../core/stores/uiStore'
import { listThemes } from '../core/theme/themeRegistry'
import { ACCENT_PRESET_COLORS, BASE_MODE_OPTIONS } from '../core/theme/appearancePresets'
import {
  appearanceAssetState,
  importExternalThemeFlow,
  openAppearanceFolderFlow,
  refreshAppearanceAssetsFlow,
  toggleSnippetEnabledFlow
} from '../core/flows/appearanceFlow'

interface ThemeOption {
  id: string
  label: string
}

const snippetFoldOpen = ref(false)

const themeOptions = computed<ThemeOption[]>(() => {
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

const enabledSnippetCount = computed(
  () =>
    appearanceAssetState.snippets.filter((s) => settingsState.enabledSnippets.includes(s.fileName))
      .length
)

const colorPickerValue = computed(() => settingsState.accentColor ?? '#d97757')

onMounted(() => {
  void refreshAppearanceAssetsFlow()
})

function onThemeSelectChange(e: Event): void {
  const value = (e.target as HTMLSelectElement | null)?.value
  if (typeof value === 'string' && value.length > 0) {
    void updateSettingAction({ themeId: value })
  }
}

function onBaseModeClick(mode: BaseMode): void {
  void updateSettingAction({ baseMode: mode })
}

function onAccentPresetClick(color: string): void {
  void updateSettingAction({ accentColor: color })
}

function onAccentResetClick(): void {
  void updateSettingAction({ accentColor: null })
}

function onCustomAccentChange(e: Event): void {
  const value = (e.target as HTMLInputElement | null)?.value
  if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) {
    void updateSettingAction({ accentColor: value.toLowerCase() })
  }
}

function onSnippetToggle(snippet: SnippetAsset): void {
  if (!isValidCssAssetFileName(snippet.fileName)) return
  void toggleSnippetEnabledFlow(
    snippet.fileName,
    !settingsState.enabledSnippets.includes(snippet.fileName)
  )
}

async function onToggleSnippetFold(): Promise<void> {
  snippetFoldOpen.value = !snippetFoldOpen.value
  if (snippetFoldOpen.value) {
    await refreshAppearanceAssetsFlow()
  }
}
</script>

<template>
  <section class="theme-section" aria-label="主题与色彩">
    <div class="theme-section-head">
      <div class="ts-title">主题与色彩</div>
      <div class="ts-subtitle">换肤不重建编辑器，光标位置与撤销记录完整保留</div>
    </div>

    <div class="ts-row">
      <div class="ts-text">
        <div class="ts-name">主题包</div>
        <div class="ts-desc">
          内置 4 套主题与本地导入的外部 CSS 主题（外部主题带「外部」标识）。
        </div>
      </div>
      <div class="ts-controls">
        <select
          class="ts-select"
          :value="settingsState.themeId"
          data-action="theme-select"
          aria-label="选择主题包"
          @change="onThemeSelectChange"
        >
          <option v-for="opt in themeOptions" :key="opt.id" :value="opt.id">
            {{ opt.label }}
          </option>
        </select>
        <button
          class="ts-btn"
          type="button"
          data-action="open-theme-manage"
          @click="openManageThemes"
        >
          管理…
        </button>
      </div>
    </div>

    <div class="ts-row">
      <div class="ts-text">
        <div class="ts-name">明暗模式</div>
        <div class="ts-desc">固定浅色、固定深色，或跟随系统明暗自动切换。</div>
      </div>
      <div class="segmented" role="group" aria-label="明暗模式">
        <button
          v-for="opt in BASE_MODE_OPTIONS"
          :key="opt.value"
          class="seg-btn"
          :class="{ 'is-active': settingsState.baseMode === opt.value }"
          :data-mode="opt.value"
          data-action="set-base-mode"
          type="button"
          :aria-pressed="settingsState.baseMode === opt.value"
          @click="onBaseModeClick(opt.value)"
        >
          {{ opt.label }}
        </button>
      </div>
    </div>

    <div class="ts-row ts-row-wrap">
      <div class="ts-text">
        <div class="ts-name">强调色（点缀色）</div>
        <div class="ts-desc">默认使用主题自带色；选色后覆盖按钮、高亮等强调色。</div>
      </div>
      <div class="swatch-row">
        <button
          class="sw-default"
          :class="{ 'is-active': settingsState.accentColor === null }"
          type="button"
          data-action="reset-accent"
          title="恢复主题自带默认强调色（accentColor = null）"
          @click="onAccentResetClick"
        >
          默认
        </button>
        <button
          v-for="c in ACCENT_PRESET_COLORS"
          :key="c.value"
          class="sw-dot"
          :class="{
            'is-active': settingsState.accentColor?.toLowerCase() === c.value.toLowerCase()
          }"
          :style="{ backgroundColor: c.value }"
          :data-accent="c.value"
          type="button"
          :title="`${c.label} ${c.value}`"
          :aria-label="`强调色 ${c.label}`"
          @click="onAccentPresetClick(c.value)"
        ></button>
        <label class="sw-custom" title="自定义强调色（取色完成后自动保存）">
          <input
            type="color"
            class="sw-color-input"
            :value="colorPickerValue"
            data-action="custom-accent"
            aria-label="自定义强调色"
            @change="onCustomAccentChange"
          />
          <span class="sw-custom-icon" aria-hidden="true">+</span>
        </label>
      </div>
    </div>

    <div class="ts-row">
      <div class="ts-text">
        <div class="ts-name">本地外部主题</div>
        <div class="ts-desc">
          存放于应用配置目录 themes/（当前已识别
          {{ appearanceAssetState.externalThemes.length }} 个）。可手动放入 .css 后点刷新。
        </div>
      </div>
      <div class="ts-controls">
        <button
          class="ts-btn"
          type="button"
          data-action="import-theme"
          :disabled="appearanceAssetState.loading"
          @click="importExternalThemeFlow"
        >
          导入 .css
        </button>
        <button
          class="ts-btn"
          type="button"
          data-action="open-themes-dir"
          @click="openAppearanceFolderFlow('themes')"
        >
          打开目录
        </button>
        <button
          class="ts-btn"
          type="button"
          data-action="refresh-themes"
          :disabled="appearanceAssetState.loading"
          @click="refreshAppearanceAssetsFlow"
        >
          刷新
        </button>
      </div>
    </div>

    <div class="snippet-card" :class="{ open: snippetFoldOpen }">
      <button
        class="snippet-fold-head"
        type="button"
        data-action="toggle-snippets-fold"
        :aria-expanded="snippetFoldOpen"
        @click="onToggleSnippetFold"
      >
        <span class="sf-arrow" :class="{ open: snippetFoldOpen }" aria-hidden="true">›</span>
        <span class="sf-title">个人 CSS 片段</span>
        <span class="sf-badge"
          >已启用 {{ enabledSnippetCount }} / 共 {{ appearanceAssetState.snippets.length }}</span
        >
      </button>

      <div v-if="snippetFoldOpen" class="snippet-fold-body">
        <div class="snippet-toolbar">
          <span class="snippet-hint">片段存放在 snippets/ 目录，最后叠加优先级最高</span>
          <div class="ts-controls">
            <button
              class="ts-btn ts-btn-sm"
              type="button"
              data-action="open-snippets-dir"
              @click="openAppearanceFolderFlow('snippets')"
            >
              打开片段文件夹
            </button>
            <button
              class="ts-btn ts-btn-sm"
              type="button"
              data-action="refresh-snippets"
              :disabled="appearanceAssetState.loading"
              @click="refreshAppearanceAssetsFlow"
            >
              刷新列表
            </button>
          </div>
        </div>

        <div v-if="appearanceAssetState.snippets.length === 0" class="snippet-empty">
          snippets/ 目录下暂无 .css 片段，放入文件后点击「刷新列表」即可启用。
        </div>
        <div
          v-for="snippet in appearanceAssetState.snippets"
          :key="snippet.fileName"
          class="snippet-row"
          :data-snippet-row="snippet.fileName"
        >
          <span class="snippet-name" :title="snippet.fileName">{{ snippet.fileName }}</span>
          <button
            class="ts-switch"
            :class="{
              on: settingsState.enabledSnippets.includes(snippet.fileName)
            }"
            type="button"
            role="switch"
            :aria-checked="settingsState.enabledSnippets.includes(snippet.fileName)"
            :data-snippet="snippet.fileName"
            data-action="toggle-snippet"
            @click="onSnippetToggle(snippet)"
          ></button>
        </div>
      </div>
    </div>

    <div class="ts-divider"></div>
  </section>
</template>

<style scoped>
.theme-section {
  font-family: var(--ui-font);
  color: var(--text-1);
  padding-bottom: 2px;
}

.theme-section-head {
  padding: 10px 0 6px;
}

.ts-title {
  font-size: 13.5px;
  font-weight: 700;
  color: var(--accent-fg);
}

.ts-subtitle {
  font-size: 11px;
  color: var(--text-3);
  margin-top: 3px;
}

.ts-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 11px 0;
  border-bottom: 1px solid var(--s-row-border);
}

.ts-row-wrap {
  flex-wrap: wrap;
  row-gap: 10px;
}

.ts-text {
  min-width: 0;
  flex: 1;
}

.ts-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-1);
}

.ts-desc {
  font-size: 11px;
  color: var(--text-3);
  margin-top: 3px;
  line-height: 1.45;
}

.ts-controls {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  flex-shrink: 0;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.ts-select {
  font-family: var(--ui-font);
  background: var(--s-select-bg);
  color: var(--s-select-fg);
  border: 1px solid var(--s-select-border);
  border-radius: 7px;
  padding: 5px 9px;
  font-size: 12px;
  outline: none;
  cursor: pointer;
  min-width: 156px;
  max-width: 200px;
}

.ts-select:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}

.ts-btn {
  font-family: var(--ui-font);
  font-size: 12px;
  padding: 5px 11px;
  border-radius: 7px;
  background: var(--bg-btn);
  color: var(--text-1);
  border: 1px solid var(--border-strong);
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 0.12s ease,
    border-color 0.12s ease;
}

.ts-btn:hover {
  background: var(--bg-btn-hover);
  border-color: var(--accent-border);
}

.ts-btn:disabled {
  opacity: 0.6;
  cursor: default;
}

.ts-btn-sm {
  font-size: 11px;
  padding: 4px 9px;
}

.segmented {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  background: var(--bg-input);
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  flex-shrink: 0;
}

.seg-btn {
  font-family: var(--ui-font);
  font-size: 11.5px;
  padding: 4px 12px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--text-2);
  cursor: pointer;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}

.seg-btn:hover {
  color: var(--text-1);
}

.seg-btn.is-active {
  background: var(--accent-soft);
  color: var(--accent-fg);
  font-weight: 600;
  box-shadow: inset 0 0 0 1px var(--accent-border);
}

.swatch-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: nowrap;
  flex-shrink: 0;
}

.sw-default {
  font-family: var(--ui-font);
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  background: var(--bg-btn);
  color: var(--text-2);
  cursor: pointer;
}

.sw-default.is-active {
  background: var(--accent-soft);
  color: var(--accent-fg);
  border-color: var(--accent-border);
  font-weight: 600;
}

.sw-dot {
  width: 20px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid var(--bg-modal);
  box-shadow: 0 0 0 1px var(--border-strong);
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  transition: transform 0.12s ease;
}

.sw-dot:hover {
  transform: scale(1.12);
}

.sw-dot.is-active {
  box-shadow:
    0 0 0 2px var(--bg-modal),
    0 0 0 3.5px var(--accent);
}

.sw-custom {
  position: relative;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px dashed var(--accent-border);
  background: var(--accent-soft);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  overflow: hidden;
  flex-shrink: 0;
}

.sw-color-input {
  position: absolute;
  inset: -4px;
  width: 32px;
  height: 32px;
  opacity: 0;
  cursor: pointer;
}

.sw-custom-icon {
  font-size: 14px;
  line-height: 1;
  color: var(--accent-fg);
  pointer-events: none;
}

.snippet-card {
  margin-top: 12px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--bg-modal-nav);
  overflow: hidden;
}

.snippet-card.open {
  border-color: var(--border-strong);
}

.snippet-fold-head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border: none;
  background: transparent;
  font-family: var(--ui-font);
  cursor: pointer;
  text-align: left;
  color: var(--text-1);
}

.snippet-fold-head:hover {
  background: var(--bg-hover);
}

.sf-arrow {
  display: inline-block;
  font-size: 15px;
  color: var(--accent-fg);
  transition: transform 0.15s ease;
  transform: rotate(0deg);
}

.sf-arrow.open {
  transform: rotate(90deg);
}

.sf-title {
  font-size: 12.5px;
  font-weight: 600;
}

.sf-badge {
  margin-left: auto;
  font-size: 11px;
  color: var(--text-3);
  background: var(--bg-btn);
  border-radius: 999px;
  padding: 1px 8px;
}

.snippet-fold-body {
  padding: 4px 12px 10px;
  border-top: 1px solid var(--border);
}

.snippet-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 0 6px;
}

.snippet-hint {
  font-size: 11px;
  color: var(--text-3);
}

.snippet-empty {
  font-size: 11.5px;
  color: var(--text-3);
  padding: 10px 0 6px;
}

.snippet-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 0;
  border-top: 1px solid var(--s-row-border);
}

.snippet-name {
  font-size: 12px;
  color: var(--text-1);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ts-switch {
  position: relative;
  width: 34px;
  height: 19px;
  border-radius: 999px;
  background: var(--s-switch-bg);
  border: none;
  cursor: pointer;
  flex-shrink: 0;
  padding: 0;
  transition: background-color 0.15s ease;
}

.ts-switch::after {
  content: '';
  position: absolute;
  left: 3px;
  top: 3px;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--s-switch-knob);
  transition: transform 0.15s ease;
}

.ts-switch.on {
  background: var(--s-switch-on-bg);
}

.ts-switch.on::after {
  transform: translateX(15px);
}

.ts-divider {
  margin-top: 10px;
  border-top: 2px solid var(--border);
}
</style>
