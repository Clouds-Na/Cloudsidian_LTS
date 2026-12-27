// 界面层核心 · searchStore（全局正文搜索状态与动作，F-80-2）
import { reactive } from 'vue'
import type { SearchInVaultResult } from '../../../../shared/search'
import { createEmptySearchResult, mergeDraftOverridesIntoResult } from '../../../../shared/search'
import { computeAllCollapsedPaths, toggleCollapsedGroupPath } from '../../searchCollapseRules'
import { errMsg } from '../errors'
import { quickOpenState, focusEditor, dialogState, uiState } from './uiStore'
import { appPorts } from '../ports'

export const globalSearchState = reactive({
  /** 左栏当前视图：files 文件树 / search 全局搜索面板 */
  view: 'files' as 'files' | 'search',
  query: '',
  caseSensitive: false,
  result: createEmptySearchResult(),
  loading: false,
  /** 递增计数器：通知 SidebarSearchPanel 聚焦并全选输入框 */
  focusTick: 0,
  /** 最近一次点击跳转的匹配 key（列表中高亮标记） */
  lastJumpedKey: null as string | null,
  /** F-55：当前处于收起状态的搜索分组文件路径列表（默认空数组=全展开；仅内存态，改关键词/Aa 时清空） */
  collapsedGroupPaths: [] as string[]
})

let lastDiskSearchResult: SearchInVaultResult = createEmptySearchResult()

let globalSearchTimer: ReturnType<typeof setTimeout> | null = null

let draftMergeTimer: ReturnType<typeof setTimeout> | null = null

let globalSearchSeq = 0

function collectOpenTabOverrides(): Array<{ fullPath: string; content: string; name: string }> {
  if (!appPorts.getOpenTabDraftOverrides) return []
  return appPorts.getOpenTabDraftOverrides()
}

function applyMergedSearchResult(): void {
  const q = globalSearchState.query.trim()
  if (!q) {
    globalSearchState.result = createEmptySearchResult('', globalSearchState.caseSensitive)
    return
  }
  globalSearchState.result = mergeDraftOverridesIntoResult(
    lastDiskSearchResult,
    collectOpenTabOverrides(),
    q,
    globalSearchState.caseSensitive
  )
}

export function scheduleGlobalSearchAction(immediate = false, delayMs = 250): void {
  if (globalSearchTimer) {
    clearTimeout(globalSearchTimer)
    globalSearchTimer = null
  }
  const seq = ++globalSearchSeq
  const q = globalSearchState.query.trim()

  if (!q) {
    globalSearchState.loading = false
    lastDiskSearchResult = createEmptySearchResult('', globalSearchState.caseSensitive)
    globalSearchState.result = createEmptySearchResult('', globalSearchState.caseSensitive)
    globalSearchState.lastJumpedKey = null
    return
  }

  const cs = globalSearchState.caseSensitive
  const rootAtStart = appPorts.getRootPath ? appPorts.getRootPath() : null

  const run = async (): Promise<void> => {
    globalSearchTimer = null
    if (seq !== globalSearchSeq) return
    if (!rootAtStart || rootAtStart !== (appPorts.getRootPath ? appPorts.getRootPath() : null)) {
      lastDiskSearchResult = createEmptySearchResult(q, cs)
      applyMergedSearchResult()
      globalSearchState.loading = false
      return
    }
    globalSearchState.loading = true
    try {
      const diskRes = await window.api.searchInVault(q, cs)
      if (
        seq !== globalSearchSeq ||
        rootAtStart !== (appPorts.getRootPath ? appPorts.getRootPath() : null)
      )
        return
      lastDiskSearchResult = diskRes
      applyMergedSearchResult()
    } catch (e) {
      if (seq === globalSearchSeq) uiState.errorText = '全局搜索失败：' + errMsg(e)
    } finally {
      if (seq === globalSearchSeq) globalSearchState.loading = false
    }
  }

  if (immediate) {
    void run()
  } else {
    globalSearchTimer = setTimeout(() => {
      void run()
    }, delayMs)
  }
}

export function setGlobalSearchCaseSensitiveAction(value: boolean): void {
  if (globalSearchState.caseSensitive === value) return
  globalSearchState.caseSensitive = value
  globalSearchState.collapsedGroupPaths = [] // F-55：切换大小写开启新一轮搜索，恢复默认全部展开
  scheduleGlobalSearchAction(true)
}

export function toggleSearchGroupCollapsedAction(fullPath: string): void {
  globalSearchState.collapsedGroupPaths = toggleCollapsedGroupPath(
    globalSearchState.collapsedGroupPaths,
    fullPath
  )
}

export function setAllSearchGroupsCollapsedAction(collapsed: boolean): void {
  globalSearchState.collapsedGroupPaths = collapsed
    ? computeAllCollapsedPaths(globalSearchState.result.groups)
    : []
}

export function resetSearchGroupsCollapsedAction(): void {
  if (globalSearchState.collapsedGroupPaths.length > 0) {
    globalSearchState.collapsedGroupPaths = []
  }
}

export function openGlobalSearchAction(): void {
  globalSearchState.view = 'search'
  globalSearchState.focusTick++
  if (globalSearchState.query.trim()) scheduleGlobalSearchAction(true)
}

export function closeGlobalSearchViewAction(): void {
  globalSearchState.view = 'files'
  focusEditor()
}

export function openGlobalSearchShortcutAction(): void {
  if (uiState.settingsOpen || dialogState.visible || quickOpenState.visible) return
  openGlobalSearchAction()
}

export function notifyGlobalSearchDraftEdited(): void {
  if (globalSearchState.view !== 'search' || !globalSearchState.query.trim()) return
  if (draftMergeTimer) clearTimeout(draftMergeTimer)
  draftMergeTimer = setTimeout(() => {
    draftMergeTimer = null
    applyMergedSearchResult()
  }, 150)
}

export function notifyExternalChangeForGlobalSearch(): void {
  if (globalSearchState.view !== 'search' || !globalSearchState.query.trim()) return
  scheduleGlobalSearchAction(false, 450)
}

export function resetGlobalSearchForVaultSwitch(): void {
  globalSearchSeq++
  if (globalSearchTimer) {
    clearTimeout(globalSearchTimer)
    globalSearchTimer = null
  }
  if (draftMergeTimer) {
    clearTimeout(draftMergeTimer)
    draftMergeTimer = null
  }
  lastDiskSearchResult = createEmptySearchResult()
  globalSearchState.query = ''
  globalSearchState.result = createEmptySearchResult()
  globalSearchState.loading = false
  globalSearchState.lastJumpedKey = null
  globalSearchState.collapsedGroupPaths = []
  globalSearchState.view = 'files'
  appPorts.clearPendingEditorJump?.()
}

/** 设置左侧栏分段视图（files / search），纯视图切换不附带额外焦点副作用（收编直写 view） */
export function setSidebarView(view: 'files' | 'search'): void {
  globalSearchState.view = view
}

/** 设置搜索框关键词值（纯赋值，折叠重置与防抖调度仍由原调用处顺序执行，收编直写 query） */
export function setSearchQueryValue(value: string): void {
  globalSearchState.query = value
}
