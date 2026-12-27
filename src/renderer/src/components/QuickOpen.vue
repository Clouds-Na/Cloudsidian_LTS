<script setup lang="ts">
import { openFromQuickOpen } from '../core/flows/tabFlow'
import { settingsState } from '../core/stores/settingsStore'
import { closeQuickOpen, quickOpenState } from '../core/stores/uiStore'
import { vaultState } from '../core/stores/vaultStore'
import { computed, nextTick, ref, watch } from 'vue'
import { collectMarkdownFiles, rankMarkdownFiles } from '../fileSearch'
import type { FlatNoteItem } from '../fileSearch'

interface DisplayItem extends FlatNoteItem {
  isRecent: boolean
}

const MAX_DISPLAY = 50
const query = ref('')
const activeIndex = ref(0)
const inputRef = ref<HTMLInputElement | null>(null)
const listRef = ref<HTMLUListElement | null>(null)

const allFiles = computed<FlatNoteItem[]>(() =>
  collectMarkdownFiles(vaultState.nodes, vaultState.rootPath)
)

const displayItems = computed<DisplayItem[]>(() => {
  if (!vaultState.rootPath) return []

  if (query.value.trim()) {
    return rankMarkdownFiles(allFiles.value, query.value)
      .slice(0, MAX_DISPLAY)
      .map((f) => ({ ...f, isRecent: false }))
  }

  // 设置开关关闭「优先显示最近打开」时：直接按常规文件名排序展示，不插最近列表
  if (!settingsState.quickOpenRecent) {
    return allFiles.value.slice(0, MAX_DISPLAY).map((f) => ({ ...f, isRecent: false }))
  }

  // 空查询：最近打开过的排前面，其余文件按名称排在后
  const fileMap = new Map(allFiles.value.map((f) => [f.fullPath, f]))
  const used = new Set<string>()
  const recentItems: DisplayItem[] = []
  for (const path of vaultState.recentPaths) {
    const found = fileMap.get(path)
    if (found && !used.has(path)) {
      used.add(path)
      recentItems.push({ ...found, isRecent: true })
    }
  }

  const rest: DisplayItem[] = []
  for (const f of allFiles.value) {
    if (!used.has(f.fullPath)) rest.push({ ...f, isRecent: false })
  }
  return [...recentItems, ...rest].slice(0, MAX_DISPLAY)
})

const totalMatchedCount = computed<number>(() => {
  if (!vaultState.rootPath) return 0
  if (query.value.trim()) return rankMarkdownFiles(allFiles.value, query.value).length
  return allFiles.value.length
})

function dirHint(item: DisplayItem): string {
  const idx = item.relativePath.lastIndexOf('/')
  return idx > 0 ? item.relativePath.slice(0, idx) : '根目录'
}

function scrollActiveIntoView(): void {
  nextTick(() => {
    const activeEl = listRef.value?.querySelector('.quick-open-item.is-active')
    activeEl?.scrollIntoView({ block: 'nearest' })
  })
}

watch(query, () => {
  activeIndex.value = 0
})

watch(
  () => displayItems.value.length,
  (len) => {
    if (activeIndex.value >= len) activeIndex.value = Math.max(0, len - 1)
  }
)

watch(
  () => quickOpenState.visible,
  (visible) => {
    if (visible) {
      query.value = ''
      activeIndex.value = 0
      nextTick(() => inputRef.value?.focus())
    }
  },
  { immediate: true }
)

async function openSelected(): Promise<void> {
  const target = displayItems.value[activeIndex.value]
  if (!target) return
  await openFromQuickOpen(target.fullPath)
}

function onInputKeydown(e: KeyboardEvent): void {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    e.stopPropagation()
    if (displayItems.value.length > 0) {
      activeIndex.value = Math.min(activeIndex.value + 1, displayItems.value.length - 1)
      scrollActiveIntoView()
    }
    return
  }
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    e.stopPropagation()
    activeIndex.value = Math.max(activeIndex.value - 1, 0)
    scrollActiveIntoView()
    return
  }
  if (e.key === 'Enter') {
    e.preventDefault()
    e.stopPropagation()
    void openSelected()
    return
  }
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    closeQuickOpen()
  }
}
</script>

<template>
  <div v-if="quickOpenState.visible" class="quick-open-overlay" @mousedown.self="closeQuickOpen">
    <div class="quick-open-panel" role="dialog" aria-label="快速找文件">
      <input
        ref="inputRef"
        v-model="query"
        class="quick-open-input"
        type="text"
        spellcheck="false"
        placeholder="输入笔记名称或目录关键词（空格可分隔多个词）…"
        aria-label="快速找文件输入框"
        @keydown="onInputKeydown"
      />

      <div v-if="!vaultState.rootPath" class="quick-open-empty">
        请先点击左下角「打开仓库」打开一个本地文件夹
      </div>
      <div v-else-if="displayItems.length === 0" class="quick-open-empty">没有找到匹配的笔记</div>

      <ul v-else ref="listRef" class="quick-open-list">
        <li
          v-for="(item, idx) in displayItems"
          :key="item.fullPath"
          class="quick-open-item"
          :class="{ 'is-active': idx === activeIndex }"
          :title="item.fullPath"
          @mouseenter="activeIndex = idx"
          @click="openFromQuickOpen(item.fullPath)"
        >
          <span class="item-name">
            <span v-if="item.isRecent" class="recent-tag">最近</span>
            {{ item.name }}
          </span>
          <span class="item-dir">{{ dirHint(item) }}</span>
        </li>
      </ul>

      <div class="quick-open-footer">
        <span>匹配 {{ totalMatchedCount }} 篇 · 显示 {{ displayItems.length }} 篇</span>
        <span>↑↓ 选择 · Enter 打开 · Esc 关闭</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.quick-open-overlay {
  position: fixed;
  inset: 0;
  z-index: 200;
  background-color: var(--overlay-bg);
}

.quick-open-panel {
  position: absolute;
  top: 14vh;
  left: 50%;
  transform: translateX(-50%);
  width: 540px;
  max-width: 88vw;
  font-family: var(--ui-font);
  background-color: var(--bg-modal);
  border: 1px solid var(--border-strong);
  border-radius: 14px;
  box-shadow: var(--shadow-modal);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.quick-open-input {
  width: 100%;
  box-sizing: border-box;
  font-family: var(--ui-font);
  border: none;
  outline: none;
  background-color: var(--bg-input);
  color: var(--text-1);
  font-size: 14px;
  padding: 14px 16px;
  border-bottom: 1px solid var(--border);
}

.quick-open-input:focus {
  box-shadow: inset 0 -2px 0 var(--accent);
}

.quick-open-input::placeholder {
  color: var(--text-3);
}

.quick-open-list {
  list-style: none;
  margin: 0;
  padding: 6px;
  max-height: 340px;
  overflow-y: auto;
  scrollbar-color: var(--scrollbar) transparent;
}

.quick-open-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  border-radius: 8px;
  cursor: pointer;
  color: var(--text-2);
  font-size: 13px;
}

.quick-open-item.is-active {
  background-color: var(--qo-active-bg);
  color: var(--qo-active-fg);
}

.item-name {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recent-tag {
  font-size: 10px;
  color: var(--qo-recent-fg);
  background-color: var(--qo-recent-bg);
  padding: 1px 5px;
  border-radius: 4px;
  flex-shrink: 0;
}

.item-dir {
  font-size: 11px;
  color: var(--text-3);
  flex-shrink: 0;
  max-width: 45%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.quick-open-empty {
  padding: 22px 16px;
  text-align: center;
  color: var(--text-3);
  font-size: 13px;
}

.quick-open-footer {
  display: flex;
  justify-content: space-between;
  padding: 7px 14px;
  font-size: 11px;
  color: var(--text-3);
  background-color: var(--bg-modal-footer);
  border-top: 1px solid var(--border);
}
</style>
