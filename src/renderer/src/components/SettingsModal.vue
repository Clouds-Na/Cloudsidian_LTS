<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { closeSettings, resetSettingsAction, updateSettingAction, workspace } from '../workspace'
import type {
  AppSettings,
  DefaultExpandMode,
  QuoteRevealMode,
  SearchGroupClickBehavior
} from '../../../shared/settings'

type CategoryId = 'editor' | 'appear' | 'vault'

interface SelectChoice {
  value: string
  label: string
}

interface SettingItem {
  key: keyof AppSettings
  group: CategoryId
  name: string
  desc: string
  kind: 'switch' | 'select'
  choices?: SelectChoice[]
}

const categories: Array<{ id: CategoryId; title: string }> = [
  { id: 'editor', title: '编辑器' },
  { id: 'appear', title: '外观与侧栏' },
  { id: 'vault', title: '文件与仓库' }
]

const items: SettingItem[] = [
  {
    key: 'livePreviewEnabled',
    group: 'editor',
    kind: 'switch',
    name: '实时预览（Live Preview）',
    desc: '开启为光标离开隐藏标记的实时预览，关闭为纯源码模式；与副栏（或顶栏右侧）模式按钮保持同步。'
  },
  {
    key: 'lineWrapEnabled',
    group: 'editor',
    kind: 'switch',
    name: '自动软换行',
    desc: '长段落超宽时自动视觉折行（不在磁盘文件里插入换行符）；关闭后长行横向滚动。'
  },
  {
    key: 'autosaveDelayMs',
    group: 'editor',
    kind: 'select',
    name: '自动保存延迟',
    desc: '停止打字后多久自动写入磁盘（手动 Ctrl+S 任何时候都立即保存）。',
    choices: [
      { value: '500', label: '0.5 秒' },
      { value: '1000', label: '1 秒' },
      { value: '2000', label: '2 秒' },
      { value: '3000', label: '3 秒' }
    ]
  },
  {
    key: 'quoteRevealMode',
    group: 'editor',
    kind: 'select',
    name: '引用块 > 显示范围',
    desc: '光标进入引用块时符号的露出方式（行左侧紫色竖线与背景始终保留；默认为仅当前光标所在行显示）。',
    choices: [
      { value: 'line', label: '仅当前光标所在行显示' },
      { value: 'block', label: '整块引用一起显示' }
    ]
  },
  {
    key: 'searchGroupClickBehavior',
    group: 'editor',
    kind: 'select',
    name: '搜索分组标题点击',
    desc: '点全局搜索结果分组标题（整行）时的行为；Ctrl+点击组头始终在新标签打开并跳到第一处匹配、不改变折叠。片段列表本身的点击跳转不受此项影响。',
    choices: [
      { value: 'collapse', label: '只展开 / 收起该组' },
      { value: 'expandAndJump', label: '展开跳第一处匹配，收起不跳' },
      { value: 'openOnly', label: '仅打开笔记，不改变折叠' }
    ]
  },
  {
    key: 'showTreeGuides',
    group: 'appear',
    kind: 'switch',
    name: '显示缩进引导竖线',
    desc: '在展开的文件夹小箭头下方显示参考竖线，方便看清文件属于哪个文件夹。'
  },
  {
    key: 'showBreadcrumb',
    group: 'appear',
    kind: 'switch',
    name: '显示路径面包屑副栏',
    desc: '标签栏下方显示「仓库 › 目录 › 笔记.md」副栏；关闭后「实时预览/源码」按钮会自动挪到顶栏右侧窗口按钮左边，不会丢入口。'
  },
  {
    key: 'treeArrowAnim',
    group: 'appear',
    kind: 'switch',
    name: '文件树小箭头旋转动画',
    desc: '展开/收起文件夹时，小箭头是否播放 0.16 秒旋转过渡（关闭则立即切换方向）。'
  },
  {
    key: 'defaultExpandMode',
    group: 'vault',
    kind: 'select',
    name: '目录树默认展开层数',
    desc: '下次启动或切换仓库时默认展开的文件夹层数（不会改动你当前正看着的文件树展开状态）。',
    choices: [
      { value: 'level1', label: '仅展开第 1 层' },
      { value: 'level2', label: '展开前 2 层' },
      { value: 'all', label: '全部展开' },
      { value: 'none', label: '全部收起' }
    ]
  },
  {
    key: 'restoreLastNote',
    group: 'vault',
    kind: 'switch',
    name: '重启自动恢复上次笔记',
    desc: '完全关闭软件再打开时，自动打开上次最后正在看的那篇笔记；关闭则启动后停在空白工作台（记忆路径仍保留）。'
  },
  {
    key: 'quickOpenRecent',
    group: 'vault',
    kind: 'switch',
    name: 'Ctrl+P 优先显示最近打开',
    desc: '快速找文件浮层刚打开还没输入文字时，列表顶部优先列出最近打开的最多 8 篇笔记。'
  }
]

const activeCategory = ref<CategoryId>('editor')
const closeBtnRef = ref<HTMLButtonElement | null>(null)
const resetHintActive = ref(false)
let hintTimer: ReturnType<typeof setTimeout> | null = null

const visibleItems = computed<SettingItem[]>(() =>
  items.filter((i) => i.group === activeCategory.value)
)
const currentCategoryTitle = computed<string>(
  () => categories.find((c) => c.id === activeCategory.value)?.title ?? '设置'
)

function boolVal(key: keyof AppSettings): boolean {
  return Boolean(workspace[key])
}

function onSwitchClick(item: SettingItem): void {
  if (item.kind !== 'switch') return
  const nextVal = !boolVal(item.key)
  void updateSettingAction({ [item.key]: nextVal } as Partial<AppSettings>)
}

function onSelectChange(item: SettingItem, e: Event): void {
  const raw = (e.target as HTMLSelectElement | null)?.value
  if (raw === undefined) return
  const patch: Partial<AppSettings> =
    item.key === 'autosaveDelayMs'
      ? { autosaveDelayMs: Number(raw) }
      : item.key === 'quoteRevealMode'
        ? { quoteRevealMode: raw as QuoteRevealMode }
        : item.key === 'searchGroupClickBehavior'
          ? { searchGroupClickBehavior: raw as SearchGroupClickBehavior }
          : { defaultExpandMode: raw as DefaultExpandMode }
  void updateSettingAction(patch)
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
    closeSettings()
  }
}

watch(
  () => workspace.settingsOpen,
  (open, _old, onCleanup) => {
    if (!open) return
    window.addEventListener('keydown', onWindowKeydownCapture, true)
    onCleanup(() => window.removeEventListener('keydown', onWindowKeydownCapture, true))
    nextTick(() => closeBtnRef.value?.focus())
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWindowKeydownCapture, true)
  if (hintTimer) clearTimeout(hintTimer)
})
</script>

<template>
  <div v-if="workspace.settingsOpen" class="settings-overlay" @mousedown.self="closeSettings">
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
              :value="String(workspace[item.key])"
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
  </div>
</template>

<style scoped>
.settings-overlay {
  position: fixed;
  inset: 0;
  z-index: 90; /* 低于 PromptDialog(100)：外部冲突弹窗可盖在设置上方；高于普通界面 */
  background: rgba(0, 0, 0, 0.52);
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
  background: #232229;
  border: 1px solid #454159;
  border-radius: 12px;
  box-shadow: 0 22px 64px rgba(0, 0, 0, 0.55);
  display: flex;
  overflow: hidden;
  color: #e6e3f2;
}

.settings-nav {
  width: 178px;
  flex-shrink: 0;
  background: #1d1c24;
  border-right: 1px solid #33303f;
  padding: 16px 10px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.settings-nav-title {
  font-size: 15px;
  font-weight: 700;
  color: #f3f1fc;
  padding: 0 10px 14px;
}

.settings-nav-item {
  padding: 8px 11px;
  border-radius: 7px;
  font-size: 12.5px;
  color: #b7b3c8;
  cursor: pointer;
  margin-bottom: 3px;
  user-select: none;
  outline: none;
}

.settings-nav-item:hover {
  background: rgba(255, 255, 255, 0.04);
  color: #eae6ff;
}

.settings-nav-item.active {
  background: rgba(139, 124, 246, 0.2);
  color: #ffffff;
  font-weight: 600;
}

.settings-nav-foot {
  font-size: 10.5px;
  color: #6f6c80;
  padding: 10px 10px 0;
  border-top: 1px solid #2b2936;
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
  border-bottom: 1px solid #32303d;
  flex-shrink: 0;
}

.settings-header h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 700;
  color: #f3f1fc;
}

.s-close {
  width: 28px;
  height: 28px;
  border-radius: 6px;
  border: none;
  background: transparent;
  color: #a8a4bc;
  font-size: 20px;
  cursor: pointer;
  line-height: 1;
}

.s-close:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #ffffff;
}

.settings-body {
  flex: 1;
  overflow-y: auto;
  padding: 8px 20px 16px;
}

.settings-body::-webkit-scrollbar {
  width: 8px;
}

.settings-body::-webkit-scrollbar-thumb {
  background: #3d3b4e;
  border-radius: 4px;
}

.s-opt-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 14px 0;
  border-bottom: 1px solid #2e2c38;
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
  color: #ece9f8;
}

.s-opt-desc {
  font-size: 11.5px;
  color: #9490a6;
  margin-top: 3px;
  line-height: 1.5;
}

.s-switch {
  position: relative;
  width: 36px;
  height: 20px;
  border-radius: 999px;
  background: #3d3b4a;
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
  background: #ffffff;
  transition: transform 0.15s ease;
}

.s-switch.on {
  background: #7c68ee;
}

.s-switch.on::after {
  transform: translateX(16px);
}

.s-select {
  background: #19191e;
  color: #ece9f8;
  border: 1px solid #47435c;
  border-radius: 6px;
  padding: 5px 10px;
  font-size: 12px;
  outline: none;
  cursor: pointer;
  flex-shrink: 0;
  min-width: 138px;
}

.s-select:focus {
  border-color: #8b7cf6;
}

.settings-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 20px;
  border-top: 1px solid #32303d;
  flex-shrink: 0;
  background: #202027;
  gap: 10px;
}

.s-btn-reset {
  font-size: 12px;
  padding: 6px 12px;
  border-radius: 6px;
  background: #2c2938;
  color: #d5c9f5;
  border: 1px solid #47405f;
  cursor: pointer;
}

.s-btn-reset:hover {
  border-color: #8b7cf6;
  background: #363049;
}

.s-foot-r {
  display: flex;
  align-items: center;
  gap: 14px;
}

.s-saved-hint {
  font-size: 11px;
  color: #86d69d;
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
  background: #4ade80;
  display: inline-block;
}

.s-btn-done {
  font-size: 12px;
  padding: 6px 16px;
  border-radius: 6px;
  background: #7c68ee;
  color: #ffffff;
  border: none;
  cursor: pointer;
  font-weight: 600;
}

.s-btn-done:hover {
  background: #8d7cf5;
}
</style>
