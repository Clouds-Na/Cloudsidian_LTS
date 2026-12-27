// 界面层核心 · tabFlow（打开/切换/关闭标签与搜索跳转跨域编排流程，F-80-2）
import type { ContentMatchItem } from '../../../../shared/search'
import {
  decideOpenMode,
  isSamePath,
  nextActiveIndexAfterClose,
  nextCycleIndex
} from '../../tabRules'
import { errMsg } from '../errors'
import { globalSearchState } from '../stores/searchStore'
import { applySettingsToWorkspace, settingsState } from '../stores/settingsStore'
import {
  editorStateCache,
  createNoteTab,
  getActiveTab,
  findTabByPath,
  findTabIndexById,
  clearTabAutosave,
  scheduleTabAutosave,
  saveTab,
  setActiveTabInternal,
  spliceTabAtIndex,
  tabsState
} from '../stores/tabsStore'
import type { NoteTab } from '../stores/tabsStore'
import { quickOpenState, focusEditor, uiState } from '../stores/uiStore'
import { applyVaultState, vaultState } from '../stores/vaultStore'

export const openRequestGuard = { seq: 0 }

let pendingJumpSeq = 0

export async function openNoteAction(
  fullPath: string,
  options?: { newTab?: boolean }
): Promise<void> {
  const existingIdx = tabsState.tabs.findIndex((t) => isSamePath(t.fullPath, fullPath))
  const mode = decideOpenMode(existingIdx, Boolean(options?.newTab), Boolean(getActiveTab()))
  uiState.errorText = ''

  if (mode === 'activate-existing') {
    const existing = tabsState.tabs[existingIdx]
    if (existing) activateTabAction(existing.fullPath)
    return
  }

  const currentToReplace = mode === 'replace-current' ? getActiveTab() : undefined
  const reqId = ++openRequestGuard.seq
  tabsState.openingCount++

  try {
    // 普通点击要替换当前标签：若当前标签有未保存草稿先保存成功再替换，失败中止
    if (
      currentToReplace &&
      (currentToReplace.draft !== currentToReplace.savedContent || currentToReplace.saving)
    ) {
      await saveTab(currentToReplace, true)
      if (!tabsState.tabs.includes(currentToReplace)) return // 保存途中被关闭了则不替换
      if (currentToReplace.draft !== currentToReplace.savedContent) {
        uiState.errorText = '当前笔记尚未保存成功，已取消切换'
        scheduleTabAutosave(currentToReplace)
        return
      }
    }

    const res = await window.api.readNote(fullPath)
    if (reqId !== openRequestGuard.seq) return // 快速连点丢弃过期响应

    // 读盘期间若该文件已经被另一入口打开了，去重激活已有标签，绝不重复开两个标签
    const alreadyOpened = findTabByPath(res.fullPath)
    if (alreadyOpened) {
      activateTabAction(alreadyOpened.fullPath)
      return
    }

    const freshTab = createNoteTab(res.fullPath, res.content)
    if (mode === 'replace-current' && currentToReplace) {
      const curIdx = findTabIndexById(currentToReplace.id)
      if (curIdx >= 0) {
        clearTabAutosave(currentToReplace.fullPath)
        editorStateCache.delete(currentToReplace.id)
        // 用全新 NoteTab 实例替换当前槽位：EditorPane 通过对象引用变化识别并重建干净状态
        tabsState.tabs.splice(curIdx, 1, freshTab)
      } else {
        tabsState.tabs.push(freshTab)
      }
    } else {
      tabsState.tabs.push(freshTab)
    }
    setActiveTabInternal(freshTab)
  } catch (e) {
    if (reqId === openRequestGuard.seq) uiState.errorText = '读取笔记失败：' + errMsg(e)
  } finally {
    tabsState.openingCount = Math.max(0, tabsState.openingCount - 1)
  }
}

export function activateTabAction(fullPath: string): void {
  const tab = findTabByPath(fullPath)
  if (!tab) return
  const current = getActiveTab()
  if (current?.id === tab.id) {
    vaultState.selectedItemPath = tab.fullPath
    return
  }
  setActiveTabInternal(tab)
  uiState.errorText = ''
}

export function cycleTabAction(direction: 1 | -1 = 1): void {
  if (tabsState.tabs.length <= 1) return
  const cur = getActiveTab()
  const curIdx = cur ? findTabIndexById(cur.id) : -1
  const nextIdx = nextCycleIndex(curIdx, tabsState.tabs.length, direction)
  if (nextIdx >= 0) activateTabAction(tabsState.tabs[nextIdx].fullPath)
}

export async function closeTabAction(targetPath: string | null | undefined): Promise<void> {
  if (!targetPath) return
  const idx = tabsState.tabs.findIndex((t) => isSamePath(t.fullPath, targetPath))
  if (idx < 0) return
  const tab = tabsState.tabs[idx]
  const activeBefore = getActiveTab()
  const wasActive = activeBefore?.id === tab.id
  const lengthBefore = tabsState.tabs.length

  if (tab.draft !== tab.savedContent || tab.saving) {
    await saveTab(tab, true)
    const nowIdx = findTabIndexById(tab.id)
    if (nowIdx < 0) return // 保存期间已被删除等移除
    const live = tabsState.tabs[nowIdx]
    if (live.draft !== live.savedContent) {
      uiState.errorText = '笔记尚未保存成功，已保留标签未关闭'
      scheduleTabAutosave(live)
      return
    }
  }

  const idxNow = findTabIndexById(tab.id)
  if (idxNow < 0) return
  spliceTabAtIndex(idxNow)

  if (wasActive) {
    const nextIdx = nextActiveIndexAfterClose(lengthBefore, idxNow)
    const nextTab = nextIdx >= 0 ? (tabsState.tabs[nextIdx] ?? null) : null
    setActiveTabInternal(nextTab)
  } else if (isSamePath(vaultState.selectedItemPath, tab.fullPath)) {
    vaultState.selectedItemPath = tabsState.activeFilePath
  }
}

export function removeTabsWithoutSaving(predicate: (t: NoteTab) => boolean): number {
  const oldTabs = [...tabsState.tabs]
  const prevActive = getActiveTab()
  const removedPaths = oldTabs.filter(predicate).map((t) => t.fullPath)
  if (removedPaths.length === 0) return 0
  for (const t of oldTabs) {
    if (predicate(t)) {
      clearTabAutosave(t.fullPath)
      editorStateCache.delete(t.id)
    }
  }
  const remaining = oldTabs.filter((t) => !predicate(t))
  tabsState.tabs.splice(0, tabsState.tabs.length, ...remaining)

  if (prevActive && remaining.includes(prevActive)) {
    tabsState.activeFilePath = prevActive.fullPath
  } else {
    const oldPos = prevActive ? oldTabs.indexOf(prevActive) : 0
    const nextTab =
      remaining.length > 0 ? remaining[Math.min(Math.max(0, oldPos), remaining.length - 1)] : null
    setActiveTabInternal(nextTab)
  }
  if (removedPaths.some((p) => isSamePath(vaultState.selectedItemPath, p))) {
    vaultState.selectedItemPath = tabsState.activeFilePath
  }
  return removedPaths.length
}

export async function openFromQuickOpen(fullPath: string): Promise<void> {
  quickOpenState.visible = false
  try {
    // Ctrl+P 默认在当前标签打开（若已打开则跳到已有标签），复用统一保存保护
    await openNoteAction(fullPath)
  } finally {
    focusEditor()
  }
}

export async function loadWorkspace(): Promise<void> {
  try {
    const state = await window.api.getCurrentVault()
    // 先恢复持久化设置（影响默认展开层数、重启恢复开关等启动行为），再按设置初始化界面树
    if (state.settings) applySettingsToWorkspace(state.settings)
    applyVaultState(state, true)
    if (typeof state.sidebarWidth === 'number' && Number.isFinite(state.sidebarWidth)) {
      vaultState.sidebarWidth = Math.max(160, Math.min(600, Math.round(state.sidebarWidth)))
    }
    if (typeof state.sidebarCollapsed === 'boolean') {
      vaultState.sidebarCollapsed = state.sidebarCollapsed
    }
    // 第一阶段重启恢复：只恢复最后激活的 1 篇笔记作为首个标签（受 restoreLastNote 开关控制）
    if (state.lastNotePath && settingsState.restoreLastNote) {
      await openNoteAction(state.lastNotePath)
    }
  } catch (e) {
    uiState.errorText = errMsg(e)
  }
}

export async function openSearchMatchAction(
  fullPath: string,
  match: ContentMatchItem | null,
  options?: { newTab?: boolean }
): Promise<void> {
  await openNoteAction(fullPath, { newTab: Boolean(options?.newTab) })
  const active = getActiveTab()
  if (!active || !isSamePath(active.fullPath, fullPath)) return // 打开失败或被取消则不动光标

  if (!match) {
    globalSearchState.lastJumpedKey = null
    focusEditor()
    return
  }
  globalSearchState.lastJumpedKey = match.key
  tabsState.pendingEditorJump = {
    seq: ++pendingJumpSeq,
    fullPath: active.fullPath,
    from: match.absFrom,
    to: match.absTo,
    query: globalSearchState.query.trim(),
    caseSensitive: globalSearchState.caseSensitive
  }
}
