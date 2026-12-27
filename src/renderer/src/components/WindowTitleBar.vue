<script setup lang="ts">
// 界面层 · 无边框窗口自绘顶栏（F-57 方案 ③ B1 融合标签栏通栏）
// 结构：左侧 Logo+Cloudsidian → 标签列表（可横向收缩滚动） → 弹性拖拽空白区 →（副栏隐藏时的模式胶囊） → 样式 1 三窗口按钮
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  activateTabAction,
  closeTabAction,
  focusEditor,
  reorderTabsAction,
  updateSettingAction,
  workspace
} from '../workspace'
import type { NoteTab } from '../workspace'
import { TabDragEngine } from '../tabDragEngine'

const tabsListRef = ref<HTMLDivElement | null>(null)
const isMaximized = ref<boolean>(false)
let unsubscribeMaximize: (() => void) | null = null

// F-73 / F-74 标签拖拽排序：规则 A（拖非激活标签只整理位置，不改当前激活阅读）；
// 流内原标签仅作半透明占位，跟手卡片由顶层独立浮层渲染（不被标签栏 overflow 裁剪）；普通单击仍走下方原生 @click 激活
const draggingTabId = ref<number | null>(null)
const dragEngine = new TabDragEngine({
  getListEl: () => tabsListRef.value,
  getTabIds: () => workspace.tabs.map((t) => t.id),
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
  return workspace.activeTabId === tab.id
}

// 切换/新增标签后让当前激活标签在横向标签栏中自动滚到可见位置（原 EditorPane 逻辑平移）
watch(
  () => [workspace.tabs.length, workspace.activeTabId],
  async () => {
    await nextTick()
    const el = tabsListRef.value?.querySelector('.tab.active') as HTMLElement | null
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
)

function toggleLivePreviewFromBar(): void {
  void updateSettingAction({ livePreviewEnabled: !workspace.livePreviewEnabled })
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
    <div
      class="titlebar-brand"
      :style="{ width: workspace.sidebarWidth + 'px' }"
      title="Cloudsidian"
    >
      <svg class="brand-logo" viewBox="0 0 1024 1024" width="27" height="27" aria-hidden="true">
        <defs>
          <linearGradient id="wtb-ring-grad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#9e4320" />
            <stop offset="50%" stop-color="#c37143" />
            <stop offset="100%" stop-color="#a44524" />
          </linearGradient>
          <linearGradient id="wtb-cloud-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#edd6c9" />
            <stop offset="100%" stop-color="#bd7558" />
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
        v-for="tab in workspace.tabs"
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
        <span class="tab-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none">
            <path
              d="M14 2.8H6.5c-.8 0-1.5.7-1.5 1.5v15.4c0 .8.7 1.5 1.5 1.5h11c.8 0 1.5-.7 1.5-1.5V8.3z"
              fill="currentColor"
              fill-opacity="0.12"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linejoin="round"
            />
            <path
              d="M14 2.8v5.5h5.5M8.2 12.8h7.6"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
            />
          </svg>
        </span>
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
    <div v-if="!workspace.showBreadcrumb" class="tabs-bar-actions">
      <button
        class="mode-btn"
        :class="{ active: workspace.livePreviewEnabled }"
        type="button"
        :title="
          workspace.livePreviewEnabled
            ? '当前为实时预览，点击切换为纯源码模式'
            : '当前为纯源码模式，点击开启实时预览'
        "
        @click="toggleLivePreviewFromBar"
      >
        <span class="mode-dot"></span>{{ workspace.livePreviewEnabled ? '实时预览' : '源码模式' }}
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
  height: 46px;
  flex-shrink: 0;
  display: flex;
  align-items: stretch;
  background-color: #ebe6dc;
  border-bottom: 1px solid #e1dbd1;
  -webkit-app-region: no-drag;
  user-select: none;
}

.titlebar-brand {
  max-width: 45vw;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 17px;
  flex-shrink: 0;
  -webkit-app-region: no-drag;
  border-right: 1px solid #f4f0e8;
}

.brand-logo {
  display: block;
  flex-shrink: 0;
}

.brand-name {
  font-size: 17px;
  font-weight: 600;
  color: #50473f;
  letter-spacing: 0.2px;
  white-space: nowrap;
}

.tabs-list {
  position: relative;
  display: flex;
  align-items: stretch;
  gap: 3px;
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

/* 固定边框占位，激活时只变颜色，避免拖动时宽度跳变。 */
.tab {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  min-width: 120px;
  max-width: 210px;
  margin: 6px 0 0;
  padding: 0 8px 0 11px;
  color: #695e54;
  border: 1px solid transparent;
  border-radius: 9px 9px 0 0;
  box-sizing: border-box;
  font-size: 13px;
  cursor: pointer;
  user-select: none;
  -webkit-app-region: no-drag;
}

.tab:hover {
  background-color: rgba(95, 68, 40, 0.04);
}

.tab.active {
  color: #923d18;
  background-color: #fffdf8;
  border-color: #e1dbd1;
  border-bottom-color: transparent;
  box-shadow: inset 0 2px #ad5025;
}

/* F-74 流内半透明占位槽（真正的跟手卡片由 body 下顶层浮层绘制，不被本容器 overflow 裁剪） */
.tab.drag-placeholder {
  background-color: rgba(183, 86, 39, 0.1);
  border-color: rgba(183, 86, 39, 0.28);
  opacity: 0.55;
}

.tab-icon {
  display: inline-flex;
  flex-shrink: 0;
}

.tab-name {
  flex: 1;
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
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: #807366;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  -webkit-app-region: no-drag;
}

.tab-close:hover {
  background-color: rgba(95, 68, 40, 0.12);
  color: #813716;
}

.dirty-dot {
  font-size: 10px;
  color: #a74c24;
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
  flex-shrink: 0;
  padding: 0 8px;
  -webkit-app-region: no-drag;
}

.mode-btn {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 10px;
  font-size: 11px;
  color: #695e54;
  background-color: #f4f0e8;
  border: 1px solid #e1dbd1;
  border-radius: 12px;
  cursor: pointer;
  -webkit-app-region: no-drag;
}

.mode-btn:hover {
  background-color: #f4f0e8;
  color: #50473f;
}

.mode-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background-color: #807366;
}

.mode-btn.active {
  color: #a74c24;
  border-color: #dec0a8;
  background-color: #f8ebe0;
}

.mode-btn.active .mode-dot {
  background-color: #a74c24;
}

/* 样式 1：经典直角贴边按钮 */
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
  color: #50473f;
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
  background-color: rgba(95, 68, 40, 0.1);
  color: #813716;
}

.win-btn.close-btn:hover {
  background-color: #e81123;
  color: #fff;
}
</style>
