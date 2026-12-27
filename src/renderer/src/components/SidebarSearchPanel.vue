<script setup lang="ts">
import { openSearchMatchAction } from '../core/flows/tabFlow'
import {
  closeGlobalSearchViewAction,
  globalSearchState,
  resetSearchGroupsCollapsedAction,
  scheduleGlobalSearchAction,
  setAllSearchGroupsCollapsedAction,
  setGlobalSearchCaseSensitiveAction,
  toggleSearchGroupCollapsedAction,
  setSearchQueryValue
} from '../core/stores/searchStore'
import { settingsState } from '../core/stores/settingsStore'
import { vaultState } from '../core/stores/vaultStore'
// 界面层 · 全局正文搜索面板（F-09 形态甲：左栏「文件 | 搜索」双视图的搜索半区）
// 纯文本 segments 插值渲染高亮（不用 v-html 防 XSS）；搜索视图常驻保活，切回文件树再切回关键词不丢
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { areAllGroupsCollapsed, buildVisibleSearchBlocks } from '../searchCollapseRules'
import { decideSearchGroupClick } from '../searchGroupClickRules'
import type { FlatSearchRow, VisibleSearchBlock } from '../searchCollapseRules'

const inputRef = ref<HTMLInputElement | null>(null)
const rootRef = ref<HTMLDivElement | null>(null)
const kbKey = ref<string | null>(null)

// F-55：渲染块与键盘导航共用同一个纯规则派生结果（折叠块的 rows 为空），保证 DOM 与键盘可选集严格一致
const blocks = computed<VisibleSearchBlock[]>(() =>
  buildVisibleSearchBlocks(globalSearchState.result.groups, globalSearchState.collapsedGroupPaths)
)

const flatRows = computed<FlatSearchRow[]>(() => blocks.value.flatMap((b) => b.rows))

const allGroupsCollapsed = computed<boolean>(() =>
  areAllGroupsCollapsed(globalSearchState.result.groups, globalSearchState.collapsedGroupPaths)
)

watch(flatRows, (rows) => {
  if (kbKey.value && !rows.some((r) => r.key === kbKey.value)) kbKey.value = null
})

watch(
  () => globalSearchState.focusTick,
  () => {
    void nextTick(() => {
      inputRef.value?.focus()
      inputRef.value?.select()
    })
  }
)

onMounted(() => {
  if (globalSearchState.view === 'search') {
    inputRef.value?.focus()
    inputRef.value?.select()
  }
})

function onInput(e: Event): void {
  setSearchQueryValue((e.target as HTMLInputElement).value)
  kbKey.value = null
  resetSearchGroupsCollapsedAction() // F-55：手动输入新关键词开启新一轮检索，恢复全展开防漏看
  scheduleGlobalSearchAction(false)
}

function onCaseSensitiveClick(): void {
  setGlobalSearchCaseSensitiveAction(!globalSearchState.caseSensitive) // 内部已重置折叠为全展开
}

function clearQuery(): void {
  setSearchQueryValue('')
  kbKey.value = null
  resetSearchGroupsCollapsedAction()
  scheduleGlobalSearchAction(true)
}

function switchToFiles(): void {
  closeGlobalSearchViewAction()
}

function onToggleAllGroupsCollapse(): void {
  // 若尚未全部收起则一键收起全部；若已全部收起则一键全部展开
  setAllSearchGroupsCollapsedAction(!allGroupsCollapsed.value)
}

// F-56：组头整行点击统一走纯规则分发（小箭头与文件名一致；默认只折叠不碰编辑器，跳转传具体 match 保证有选中定位反馈）
function onGroupHeadClick(block: VisibleSearchBlock, e: MouseEvent): void {
  const firstMatch = block.group.matches[0] ?? null
  const decision = decideSearchGroupClick({
    behavior: settingsState.searchGroupClickBehavior,
    currentlyCollapsed: block.collapsed,
    firstMatch,
    ctrlOrMetaKey: e.ctrlKey || e.metaKey
  })
  if (decision.toggleCollapse) {
    toggleSearchGroupCollapsedAction(block.group.fullPath)
  }
  if (decision.shouldOpenNote) {
    void openSearchMatchAction(block.group.fullPath, decision.match, { newTab: decision.newTab })
  }
}

function groupHeadTitle(block: VisibleSearchBlock): string {
  const path = block.group.fullPath
  if (settingsState.searchGroupClickBehavior === 'openOnly') {
    return `${path}\n点击：打开笔记并跳到第一处匹配（不改变折叠；Ctrl+点击新标签打开）`
  }
  if (settingsState.searchGroupClickBehavior === 'expandAndJump') {
    return block.collapsed
      ? `${path}\n点击：展开该组并跳到第一处匹配（Ctrl+点击新标签打开）`
      : `${path}\n点击：收起该组（Ctrl+点击新标签打开）`
  }
  return `${path}\n点击：${block.collapsed ? '展开' : '收起'}该组（Ctrl+点击新标签打开并定位）`
}

async function openRow(row: FlatSearchRow, newTab: boolean): Promise<void> {
  kbKey.value = row.key
  await openSearchMatchAction(row.group.fullPath, row.match, { newTab })
}

function scrollKeyIntoView(key: string): void {
  void nextTick(() => {
    const el = rootRef.value?.querySelector<HTMLElement>(`[data-sel-key="${CSS.escape(key)}"]`)
    el?.scrollIntoView({ block: 'nearest' })
  })
}

function onInputKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    switchToFiles()
    return
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const rows = flatRows.value
    if (rows.length === 0) return
    const curIdx = rows.findIndex((r) => r.key === kbKey.value)
    const delta = e.key === 'ArrowDown' ? 1 : -1
    const nextIdx =
      curIdx === -1
        ? delta > 0
          ? 0
          : rows.length - 1
        : (curIdx + delta + rows.length) % rows.length
    kbKey.value = rows[nextIdx].key
    scrollKeyIntoView(kbKey.value)
    return
  }
  if (e.key === 'Enter') {
    const rows = flatRows.value
    if (rows.length === 0) return
    e.preventDefault()
    const target = rows.find((r) => r.key === kbKey.value) ?? rows[0]
    void openRow(target, e.ctrlKey || e.metaKey)
  }
}
</script>

<template>
  <div ref="rootRef" class="search-panel">
    <div class="sp-head">
      <div class="sp-input-row">
        <input
          ref="inputRef"
          class="sp-input"
          type="text"
          :value="globalSearchState.query"
          :disabled="!vaultState.rootPath"
          placeholder="搜索所有笔记的正文…"
          aria-label="全局正文搜索关键词"
          data-search-input="global"
          @input="onInput"
          @keydown="onInputKeydown"
        />
        <button
          class="sp-aa"
          type="button"
          :class="{ on: globalSearchState.caseSensitive }"
          :aria-pressed="globalSearchState.caseSensitive"
          title="区分大小写（Aa）"
          @click="onCaseSensitiveClick"
        >
          Aa
        </button>
      </div>
      <div class="sp-meta" data-search-meta="status">
        <template v-if="!vaultState.rootPath">请先打开一个本地仓库再搜索</template>
        <template v-else-if="!globalSearchState.query.trim()">
          搜正文与文件名 · 输入即搜（也可按 Enter 打开首个结果）
        </template>
        <template v-else>
          在 <b>{{ globalSearchState.result.totalFiles }}</b> 篇笔记中找到
          <b>{{ globalSearchState.result.totalMatches }}</b> 处正文匹配
          <span v-if="globalSearchState.loading" class="sp-loading">（搜索中…）</span>
        </template>
      </div>
      <div v-if="vaultState.rootPath" class="sp-subactions">
        <button type="button" class="sp-back-link" @click="switchToFiles">
          ← 返回文件树 (Esc)
        </button>
        <div class="sp-subactions-right">
          <button
            v-if="blocks.length > 0"
            type="button"
            class="sp-back-link sp-collapse-all-btn"
            :data-action="'collapse-all-groups'"
            :title="allGroupsCollapsed ? '展开全部搜索结果分组' : '收起全部搜索结果分组'"
            @click="onToggleAllGroupsCollapse"
          >
            {{ allGroupsCollapsed ? '展开全部' : '收起全部' }}
          </button>
          <button
            v-if="globalSearchState.query"
            type="button"
            class="sp-back-link"
            @click="clearQuery"
          >
            清空
          </button>
        </div>
      </div>
    </div>

    <div class="sp-results">
      <div v-if="globalSearchState.result.truncated" class="sp-banner">
        匹配结果较多，仅显示前
        {{ globalSearchState.result.totalMatches }} 条，建议输入更完整的关键词
      </div>
      <div
        v-if="
          vaultState.rootPath &&
          globalSearchState.query.trim() &&
          globalSearchState.result.skippedLargeFiles > 0
        "
        class="sp-skip-note"
      >
        已跳过 {{ globalSearchState.result.skippedLargeFiles }} 个超过 2MB 的超大文件
      </div>

      <div v-if="!vaultState.rootPath" class="sp-empty">
        尚未打开仓库。<br />点击下方「打开仓库」选择本地文件夹后即可全局搜索。
      </div>
      <div v-else-if="!globalSearchState.query.trim()" class="sp-empty">
        输入关键词立即搜索全部 .md 笔记正文<br />
        <span class="sp-empty-sub">Ctrl+Shift+F 打开搜索 · Ctrl+P 按文件名快速找</span>
      </div>
      <div
        v-else-if="blocks.length === 0 && !globalSearchState.loading"
        class="sp-empty"
        data-search-empty="1"
      >
        未找到包含「{{ globalSearchState.query.trim() }}」的笔记
      </div>

      <div v-for="block in blocks" :key="block.group.fullPath" class="sp-group">
        <div
          class="sp-group-head"
          :class="{ 'is-collapsed': block.collapsed }"
          :title="groupHeadTitle(block)"
          @click="onGroupHeadClick(block, $event)"
        >
          <button
            type="button"
            tabindex="-1"
            class="sp-arrow-btn"
            :class="{ open: !block.collapsed }"
            :aria-expanded="!block.collapsed"
            data-action="toggle-group-collapse"
            :data-group-path="block.group.fullPath"
          >
            <svg viewBox="0 0 14 14" width="13" height="13" aria-hidden="true">
              <path
                d="M5.1 3.4 L8.7 7 L5.1 10.6"
                fill="none"
                stroke="currentColor"
                stroke-width="2.3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
          <svg
            class="sp-doc-ico"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linejoin="round"
          >
            <path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z" />
            <path d="M14 2.5V8h5.5" />
          </svg>
          <span class="sp-name">{{ block.group.name }}</span>
          <span v-if="block.group.nameMatched" class="sp-name-badge">文件名</span>
          <span class="sp-count">{{
            block.group.matches.length > 0
              ? block.group.matches.length + (block.group.truncatedInFile ? '+' : '')
              : '仅文件名'
          }}</span>
          <div v-if="block.group.relativeDir" class="sp-dir">{{ block.group.relativeDir }}</div>
        </div>

        <template v-if="block.group.matches.length > 0">
          <div
            v-for="(row, i) in block.rows"
            :key="row.key"
            class="sp-match"
            :class="{
              picked: globalSearchState.lastJumpedKey === row.key,
              kb: kbKey === row.key
            }"
            :data-sel-key="row.key"
            :data-line-no="row.match ? row.match.lineNumber : 0"
            :data-idx="i"
            @click="openRow(row, $event.ctrlKey || $event.metaKey)"
          >
            <span class="sp-ln">L{{ row.match?.lineNumber }}</span>
            <span class="sp-snip"
              ><span v-if="row.match?.ellipsisBefore" class="sp-ellipsis">…</span
              ><template v-for="(seg, si) in row.match?.segments || []" :key="si"
                ><mark v-if="seg.hit" class="sp-hit">{{ seg.text }}</mark
                ><span v-else>{{ seg.text }}</span></template
              ><span v-if="row.match?.ellipsisAfter" class="sp-ellipsis">…</span></span
            >
          </div>
        </template>
        <div
          v-else-if="!block.collapsed && block.rows[0]"
          class="sp-match sp-name-only"
          :class="{ kb: kbKey === block.rows[0].key }"
          :data-sel-key="block.rows[0].key"
          @click="openRow(block.rows[0], $event.ctrlKey || $event.metaKey)"
        >
          <span>文件名包含关键词（正文未出现），点击打开 ›</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.search-panel {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  font-family: var(--ui-font);
  background: var(--bg-sidebar);
}
.sp-head {
  flex-shrink: 0;
  padding: 8px 10px 8px;
  border-bottom: 1px solid var(--border);
  background: var(--sp-head-bg);
}
.sp-input-row {
  display: flex;
  align-items: center;
  gap: 5px;
}
.sp-input {
  flex: 1;
  min-width: 0;
  font-family: var(--ui-font);
  background: var(--bg-input);
  border: 1px solid var(--border-input);
  color: var(--text-1);
  border-radius: 7px;
  padding: 6px 9px;
  font-size: 12px;
  outline: none;
}
.sp-input:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft);
}
.sp-input:disabled {
  opacity: 0.5;
}
.sp-aa {
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  border-radius: 6px;
  border: 1px solid var(--border-input);
  background: var(--sp-aa-bg);
  color: var(--sp-aa-fg);
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}
.sp-aa.on {
  background: var(--sp-aa-on-bg);
  border-color: var(--accent-border);
  color: var(--sp-aa-on-fg);
}
.sp-meta {
  font-size: 10.5px;
  color: var(--text-muted);
  margin-top: 6px;
  line-height: 1.4;
}
.sp-meta b {
  color: var(--text-1);
}
.sp-loading {
  color: var(--accent-fg);
}
.sp-subactions {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 5px;
}
.sp-subactions-right {
  display: flex;
  align-items: center;
  gap: 12px;
}
.sp-back-link {
  background: none;
  border: none;
  padding: 0;
  font-family: var(--ui-font);
  font-size: 10.5px;
  color: var(--accent-fg);
  cursor: pointer;
  opacity: 0.85;
}
.sp-back-link:hover {
  color: var(--accent-fg);
  opacity: 1;
  text-decoration: underline;
}
.sp-results {
  flex: 1;
  overflow-y: auto;
  padding: 6px 6px 12px;
  scrollbar-color: var(--scrollbar) transparent;
}
.sp-results::-webkit-scrollbar {
  width: 6px;
}
.sp-results::-webkit-scrollbar-thumb {
  background: var(--scrollbar);
  border-radius: 3px;
}
.sp-banner {
  font-size: 10.5px;
  color: var(--warn-fg);
  background: var(--warn-bg);
  border: 1px solid var(--warn-border);
  border-radius: 6px;
  padding: 5px 8px;
  margin-bottom: 7px;
  line-height: 1.45;
}
.sp-skip-note {
  font-size: 10px;
  color: var(--text-3);
  padding: 0 4px 6px;
}
.sp-empty {
  font-size: 12px;
  color: var(--text-3);
  text-align: center;
  padding: 26px 10px;
  line-height: 1.8;
}
.sp-empty-sub {
  font-size: 10.5px;
  color: var(--text-muted);
}
.sp-group {
  margin-bottom: 6px;
}
.sp-group-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  padding: 5px 6px 4px;
  border-radius: 7px;
  cursor: pointer;
  font-size: 12px;
  color: var(--text-1);
  font-weight: 600;
  background: var(--sp-group-head-bg);
}
.sp-group-head:hover {
  background: var(--accent-soft);
}
.sp-arrow-btn {
  width: 14px;
  height: 18px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: 4px;
  color: var(--tree-arrow);
  cursor: pointer;
  flex-shrink: 0;
}
.sp-arrow-btn:hover {
  background: var(--bg-hover);
  color: var(--text-1);
}
.sp-arrow-btn svg {
  display: block;
  transition: transform 0.15s ease;
}
.sp-arrow-btn.open svg {
  transform: rotate(90deg);
}
.sp-doc-ico {
  width: 13px;
  height: 13px;
  flex-shrink: 0;
  color: var(--icon-path);
}
.sp-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
  flex-shrink: 1;
}
.sp-name-badge {
  font-size: 9.5px;
  font-weight: 400;
  color: var(--sp-badge-fg);
  background: var(--sp-badge-bg);
  border-radius: 4px;
  padding: 1px 4px;
  flex-shrink: 0;
}
.sp-count {
  margin-left: auto;
  font-size: 10px;
  background: var(--sp-count-bg);
  color: var(--sp-count-fg);
  border-radius: 999px;
  padding: 0 6px;
  line-height: 1.6;
  flex-shrink: 0;
}
.sp-dir {
  flex-basis: 100%;
  padding-left: 19px;
  box-sizing: border-box;
  font-size: 10px;
  font-weight: 400;
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sp-match {
  display: flex;
  align-items: baseline;
  gap: 6px;
  padding: 4px 6px 4px 18px;
  margin-left: 3px;
  border-left: 2px solid transparent;
  font-size: 11.5px;
  color: var(--text-2);
  line-height: 1.55;
  cursor: pointer;
  border-radius: 0 5px 5px 0;
}
.sp-match:hover {
  background: var(--sp-match-hover-bg);
}
.sp-match.kb {
  background: var(--sp-match-kb-bg);
  outline: 1px solid var(--accent-border);
}
.sp-match.picked {
  background: var(--sp-match-picked-bg);
  border-left-color: var(--accent);
  color: var(--sp-match-picked-fg);
}
.sp-ln {
  font-family: var(--mono-font);
  font-size: 10px;
  color: var(--text-3);
  flex-shrink: 0;
}
.sp-snip {
  min-width: 0;
  word-break: break-all;
}
.sp-hit {
  background: var(--sp-hit-bg);
  color: var(--sp-hit-fg);
  border-radius: 3px;
  padding: 0 2px;
}
.sp-ellipsis {
  color: var(--text-faint);
}
.sp-name-only {
  font-size: 11px;
  color: var(--accent-fg);
}
</style>
