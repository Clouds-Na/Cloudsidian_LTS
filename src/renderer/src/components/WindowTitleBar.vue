<script setup lang="ts">
import { activateTabAction, closeTabAction } from '../core/flows/tabFlow'
import { updateSettingAction, settingsState } from '../core/stores/settingsStore'
import { reorderTabsAction, tabsState } from '../core/stores/tabsStore'
import type { NoteTab } from '../core/stores/tabsStore'
import { focusEditor } from '../core/stores/uiStore'
import { toggleSidebarCollapsedAction, vaultState } from '../core/stores/vaultStore'
// 界面层 · 无边框窗口自绘顶栏（F-57 方案 ③ B1 融合标签栏通栏）
// 结构：左侧 Logo+Cloudsidian → 标签列表（可横向收缩滚动） → 弹性拖拽空白区 →（副栏隐藏时的模式胶囊） → 样式 1 三窗口按钮
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { TabDragEngine } from '../tabDragEngine'

const tabsListRef = ref<HTMLDivElement | null>(null)
const isMaximized = ref<boolean>(false)
let unsubscribeMaximize: (() => void) | null = null

// F-73 / F-74 标签拖拽排序：规则 A（拖非激活标签只整理位置，不改当前激活阅读）；
// 流内原标签仅作半透明占位，跟手卡片由顶层独立浮层渲染（不被标签栏 overflow 裁剪）；普通单击仍走下方原生 @click 激活
const draggingTabId = ref<number | null>(null)
const dragEngine = new TabDragEngine({
  getListEl: () => tabsListRef.value,
  getTabIds: () => tabsState.tabs.map((t) => t.id),
  applyOrder: (orderedIds) => reorderTabsAction(orderedIds),
  onPlaceholderChange: (placeholderId) => {
    draggingTabId.value = placeholderId
  }
})

function onTabPointerDown(tabId: number, e: PointerEvent): void {
  dragEngine.onPointerDown(tabId, e)
}

function onCloseTabClick(fullPath: string): void {
  // 若正拖着其它标签时点击了 × 关闭按钮，先安全结束拖拽再执行正常关闭保护逻辑
  dragEngine.cancelActiveDrag()
  void closeTabAction(fullPath)
}

function tabDisplayName(tab: NoteTab): string {
  return tab.fullPath.split(/[\\/]/).pop() ?? tab.fullPath
}

function isTabDirty(tab: NoteTab): boolean {
  return tab.draft !== tab.savedContent
}

function isTabActive(tab: NoteTab): boolean {
  return tabsState.activeTabId === tab.id
}

// 切换/新增标签后让当前激活标签在横向标签栏中自动滚到可见位置（原 EditorPane 逻辑平移）
watch(
  () => [tabsState.tabs.length, tabsState.activeTabId],
  async () => {
    await nextTick()
    const el = tabsListRef.value?.querySelector('.tab.active') as HTMLElement | null
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
)

function toggleColorModeFromBar(): void {
  void updateSettingAction({ baseMode: settingsState.baseMode === 'light' ? 'dark' : 'light' })
}

function toggleLivePreviewFromBar(): void {
  void updateSettingAction({ livePreviewEnabled: !settingsState.livePreviewEnabled })
  focusEditor()
}

function onMinimizeClick(): void {
  void window.api.minimizeWindow()
}

function onToggleMaximizeClick(): void {
  void window.api.toggleMaximizeWindow()
}

function onCloseWindowClick(): void {
  void window.api.closeWindow()
}

onMounted(() => {
  void window.api
    .isWindowMaximized()
    .then((v) => {
      isMaximized.value = Boolean(v)
    })
    .catch(() => undefined)
  unsubscribeMaximize = window.api.onWindowMaximizeChanged((v) => {
    isMaximized.value = Boolean(v)
  })
})

onBeforeUnmount(() => {
  dragEngine.destroy()
  if (unsubscribeMaximize) {
    unsubscribeMaximize()
    unsubscribeMaximize = null
  }
})
</script>

<template>
  <header class="window-titlebar" data-window-titlebar="1">
    <!-- 左侧固定品牌标识（紫霄星环简化矢量 + Cloudsidian，固定不随标签变） -->
    <button
      class="sidebar-toggle-btn"
      :class="{ 'is-collapsed': vaultState.sidebarCollapsed }"
      type="button"
      :title="vaultState.sidebarCollapsed ? '展开左侧栏 (Ctrl+B)' : '收起左侧栏 (Ctrl+B)'"
      aria-label="切换左侧栏显示"
      :aria-expanded="!vaultState.sidebarCollapsed"
      data-action="toggle-sidebar"
      @click="toggleSidebarCollapsedAction"
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <g class="sidebar-toggle-icon-inner">
          <rect
            x="3.5"
            y="4.5"
            width="17"
            height="15"
            rx="2.6"
            stroke="currentColor"
            stroke-width="1.7"
          />
          <rect x="5.7" y="6.7" width="4.3" height="10.6" rx="1.2" fill="currentColor" />
        </g>
      </svg>
    </button>

    <div class="titlebar-brand" title="Cloudsidian">
      <svg class="brand-logo" viewBox="0 0 1024 1024" width="18" height="18" aria-hidden="true">
        <defs>
          <linearGradient id="wtb-ring-grad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" style="stop-color: var(--brand-ring-1)" />
            <stop offset="50%" style="stop-color: var(--brand-ring-2)" />
            <stop offset="100%" style="stop-color: var(--brand-ring-3)" />
          </linearGradient>
          <linearGradient id="wtb-cloud-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style="stop-color: var(--brand-cloud-top)" />
            <stop offset="100%" style="stop-color: var(--brand-cloud-bottom)" />
          </linearGradient>
        </defs>
        <ellipse
          cx="512"
          cy="520"
          rx="420"
          ry="150"
          transform="rotate(-18 512 520)"
          fill="none"
          stroke="url(#wtb-ring-grad)"
          stroke-width="26"
          opacity="0.5"
        />
        <path
          d="M 276 736 C 166 736 96 664 96 582 C 96 502 156 442 234 434 C 250 340 328 272 422 272 C 468 210 548 184 624 202 C 714 224 770 302 770 396 C 860 406 928 476 928 566 C 928 668 846 736 736 736 Z"
          transform="translate(20, 95) scale(0.9)"
          fill="url(#wtb-cloud-grad)"
        />
        <path
          d="M 115 670 C 210 780 690 700 925 405"
          fill="none"
          stroke="url(#wtb-ring-grad)"
          stroke-width="30"
          stroke-linecap="round"
        />
      </svg>
      <span class="brand-name">Cloudsidian</span>
    </div>

    <!-- 多标签列表（自 EditorPane 平移；允许收缩横向滚动，不挤压右侧窗口按钮） -->
    <div ref="tabsListRef" class="tabs-list" role="tablist" aria-label="已打开的笔记标签">
      <div
        v-for="tab in tabsState.tabs"
        :key="tab.id"
        class="tab"
        :class="{
          active: isTabActive(tab),
          'drag-placeholder': draggingTabId === tab.id
        }"
        :data-tab-id="tab.id"
        :title="tab.fullPath"
        role="tab"
        :aria-selected="isTabActive(tab)"
        @pointerdown="onTabPointerDown(tab.id, $event)"
        @click="activateTabAction(tab.fullPath)"
      >
        <span class="tab-name">{{ tabDisplayName(tab) }}</span>
        <span v-if="isTabDirty(tab)" class="dirty-dot" title="有未保存更改">●</span>
        <button
          class="tab-close"
          type="button"
          title="关闭标签（Ctrl+W）"
          aria-label="关闭标签"
          @pointerdown.stop
          @click.stop="onCloseTabClick(tab.fullPath)"
        >
          ×
        </button>
      </div>
    </div>

    <!-- 弹性拖拽空白区（标签少时占据中间大空白；支持按住拖动窗口与双击最大化切换） -->
    <div
      class="titlebar-drag-space"
      data-window-drag="1"
      title="按住拖动窗口 · 双击切换最大化"
    ></div>

    <!-- F-40 铁律迁移：当面包屑副栏被设置隐藏时，模式切换胶囊挪到窗口按钮左侧固定显示，绝不丢入口 -->
    <div v-if="!settingsState.showBreadcrumb" class="tabs-bar-actions">
      <button
        class="mode-btn"
        :class="{ active: settingsState.livePreviewEnabled }"
        type="button"
        :title="
          settingsState.livePreviewEnabled
            ? '当前为实时预览，点击切换为纯源码模式'
            : '当前为纯源码模式，点击开启实时预览'
        "
        @click="toggleLivePreviewFromBar"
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
        data-action="toggle-color-mode-bar"
        @click="toggleColorModeFromBar"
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

    <!-- 右侧自绘窗口三按钮（样式 1：经典直角贴边，关闭悬停红） -->
    <div class="window-controls" data-window-controls="1">
      <button
        class="win-btn minimize-btn"
        type="button"
        title="最小化"
        aria-label="最小化窗口"
        data-win-action="minimize"
        @click="onMinimizeClick"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0 5h10" stroke="currentColor" stroke-width="1.1" />
        </svg>
      </button>
      <button
        class="win-btn maximize-btn"
        type="button"
        :title="isMaximized ? '还原' : '最大化'"
        :aria-label="isMaximized ? '还原窗口' : '最大化窗口'"
        :data-maximized="isMaximized ? 'true' : 'false'"
        data-win-action="maximize"
        @click="onToggleMaximizeClick"
      >
        <svg v-if="!isMaximized" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <rect
            x="0.6"
            y="0.6"
            width="8.8"
            height="8.8"
            fill="none"
            stroke="currentColor"
            stroke-width="1.1"
          />
        </svg>
        <svg v-else width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
          <rect
            x="3.1"
            y="0.6"
            width="7.3"
            height="7.3"
            fill="none"
            stroke="currentColor"
            stroke-width="1.05"
          />
          <path d="M0.6 2.8v7.6h7.6" fill="none" stroke="currentColor" stroke-width="1.05" />
        </svg>
      </button>
      <button
        class="win-btn close-btn"
        type="button"
        title="关闭软件窗口（关闭标签请按 Ctrl+W）"
        aria-label="关闭软件窗口"
        data-win-action="close"
        @click="onCloseWindowClick"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1 1l8 8M9 1l-8 8" stroke="currentColor" stroke-width="1.1" />
        </svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
/* 通栏本身默认 no-drag，只让指定拖拽空白区 drag，其余子控件全部显式 no-drag */
.window-titlebar {
  height: 38px;
  flex-shrink: 0;
  display: flex;
  align-items: stretch;
  font-family: var(--ui-font);
  background-color: var(--bg-titlebar);
  border-bottom: 1px solid var(--border);
  -webkit-app-region: no-drag;
  user-select: none;
}

.titlebar-brand {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 12px;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
  border-right: 1px solid var(--border);
}

.brand-logo {
  display: block;
  flex-shrink: 0;
}

.brand-name {
  font-size: 12px;
  font-weight: 600;
  color: var(--brand-name-fg);
  letter-spacing: 0.2px;
  white-space: nowrap;
}

.tabs-list {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 4px;
  flex: 0 1 auto;
  min-width: 0;
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
  -webkit-app-region: no-drag;
}

.tabs-list::-webkit-scrollbar {
  display: none;
}

/* F-75 定稿：悬浮圆点胶囊标签（pill）。圆点槽位常驻占位，激活只换色，文字零位移跳动 */
.tab {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-shrink: 0;
  min-width: 0;
  max-width: 210px;
  height: 26px;
  margin: 0;
  padding: 0 8px 0 12px;
  color: var(--tab-fg);
  background-color: transparent;
  border: 1px solid transparent;
  border-radius: 999px;
  box-sizing: border-box;
  font-size: 12px;
  cursor: pointer;
  user-select: none;
  -webkit-app-region: no-drag;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}

.tab::before {
  content: '';
  width: 5px;
  height: 5px;
  border-radius: 50%;
  flex-shrink: 0;
  background-color: transparent;
  transition:
    background-color 0.12s ease,
    box-shadow 0.12s ease;
}

.tab:hover {
  background-color: var(--tab-hover-bg);
  color: var(--tab-hover-fg);
}

.tab.active {
  color: var(--tab-active-fg);
  background-color: var(--tab-active-bg);
  border-color: transparent;
  font-weight: 600;
}

.tab.active::before {
  background-color: var(--tab-dot);
  box-shadow: 0 0 0 3px var(--tab-dot-halo);
}

/* F-74 流内半透明占位槽（圆角随胶囊取 999px，真正的跟手卡片由 body 下顶层浮层绘制） */
.tab.drag-placeholder {
  background-color: var(--tab-placeholder-bg);
  border-color: var(--tab-placeholder-border);
  border-style: dashed;
  opacity: 0.7;
}

.tab-name {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.tab-close {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: transparent;
  color: var(--tab-close-fg);
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  -webkit-app-region: no-drag;
}

.tab-close:hover {
  background-color: var(--tab-close-hover-bg);
  color: var(--tab-close-hover-fg);
}

.dirty-dot {
  font-size: 9px;
  color: var(--tab-dirty-fg);
}

.titlebar-drag-space {
  flex: 1 1 auto;
  min-width: 24px;
  align-self: stretch;
  -webkit-app-region: drag;
}

.tabs-bar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  padding: 0 10px;
  -webkit-app-region: no-drag;
}

.mode-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 11px;
  font-family: var(--ui-font);
  font-size: 11px;
  color: var(--mode-btn-fg);
  background-color: var(--mode-btn-bg);
  border: 1px solid var(--mode-btn-border);
  border-radius: 999px;
  cursor: pointer;
  -webkit-app-region: no-drag;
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

/* 经典直角贴边窗口按钮 */
.window-controls {
  display: flex;
  align-items: stretch;
  height: 100%;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
}

.win-btn {
  width: 45px;
  height: 100%;
  padding: 0;
  border: none;
  border-radius: 0;
  background: transparent;
  color: var(--win-btn-fg);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  -webkit-app-region: no-drag;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}

.win-btn:hover {
  background-color: var(--win-btn-hover-bg);
  color: var(--win-btn-hover-fg);
}

.win-btn.close-btn:hover {
  background-color: var(--win-close-hover-bg);
  color: var(--text-on-accent);
}

/* F-79 左栏整体收缩开关（顶栏最左常驻，no-drag 防误拖窗口，镜像翻转图标） */
.sidebar-toggle-btn {
  flex-shrink: 0;
  align-self: center;
  width: 28px;
  height: 28px;
  margin: 0 4px 0 8px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--icon-primary);
  background-color: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  cursor: pointer;
  -webkit-app-region: no-drag;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}

.sidebar-toggle-btn:hover {
  background-color: var(--bg-hover);
  color: var(--text-1);
}

.sidebar-toggle-icon-inner {
  transform-box: view-box;
  transform-origin: 12px 12px;
  transition: transform 0.18s ease;
}

.sidebar-toggle-btn.is-collapsed .sidebar-toggle-icon-inner {
  transform: scaleX(-1);
}
</style>
