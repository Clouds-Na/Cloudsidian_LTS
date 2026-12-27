// 界面层核心 · tabsStore（标签/草稿/自动保存/编辑器状态缓存领域 Store，F-80-2）
import { reactive } from 'vue'
import type { EditorState } from '@codemirror/state'
import { isSamePath, normalizePathKey, reorderByIds } from '../../tabRules'
import { errMsg } from '../errors'
import { uiState } from './uiStore'
import { appEvents } from '../events/appEvents'
import { appPorts } from '../ports'

export const tabsState = reactive({
  tabs: [] as NoteTab[],
  /** 当前激活标签的稳定 id（编辑器据此判断切标签；改名不变） */
  activeTabId: null as number | null,
  /** 当前激活标签路径镜像（供面包屑、侧栏高亮、状态栏等读取；内部切换请通过激活函数同步维护） */
  activeFilePath: null as string | null,
  /** 正在打开（读盘）请求计数，供兼容属性 loadingNote 使用 */
  openingCount: 0,
  /** 全局正文搜索跳转请求（F-09）：由 EditorPane 在目标标签文档就绪后消费选中并滚到屏幕中央 */
  pendingEditorJump: null as PendingEditorJump | null,
  get draft(): string {
    return getActiveTab()?.draft ?? ''
  },
  set draft(v: string) {
    const t = getActiveTab()
    if (t) t.draft = v
  },
  get savedContent(): string {
    return getActiveTab()?.savedContent ?? ''
  },
  set savedContent(v: string) {
    const t = getActiveTab()
    if (t) t.savedContent = v
  },
  get loadingNote(): boolean {
    return tabsState.openingCount > 0
  },
  set loadingNote(v: boolean) {
    const t = getActiveTab()
    if (t) {
      if (v) tabsState.openingCount++
      else tabsState.openingCount = Math.max(0, tabsState.openingCount - 1)
    } else {
      tabsState.openingCount = Math.max(0, tabsState.openingCount + (v ? 1 : -1))
    }
  },
  get saving(): boolean {
    return getActiveTab()?.saving ?? false
  },
  set saving(v: boolean) {
    const t = getActiveTab()
    if (t) t.saving = v
  }
})

export interface NoteTab {
  /** 稳定唯一 ID（重命名改 fullPath 时 id 不变，用于编辑器准确区分「改名」与「换标签」） */
  id: number
  fullPath: string
  draft: string
  savedContent: string
  saving: boolean
  /** 外部冲突暂缓标记：true 时该标签暂停自动保存直到用户处理或手动 Ctrl+S */
  conflictPaused: boolean
}

export interface PendingEditorJump {
  seq: number
  fullPath: string
  from: number
  to: number
  query: string
  caseSensitive: boolean
}

export const editorStateCache = new Map<number, EditorState>()

export function getCachedEditorState(tabId: number): EditorState | undefined {
  return editorStateCache.get(tabId)
}

export function setCachedEditorState(tabId: number, st: EditorState | null): void {
  if (st) editorStateCache.set(tabId, st)
  else editorStateCache.delete(tabId)
}

let nextTabIdSeq = 1

export function createNoteTab(fullPath: string, content: string): NoteTab {
  return {
    id: nextTabIdSeq++,
    fullPath,
    draft: content,
    savedContent: content,
    saving: false,
    conflictPaused: false
  }
}

export function getActiveTab(): NoteTab | undefined {
  if (tabsState.activeTabId === null) return undefined
  return tabsState.tabs.find((t) => t.id === tabsState.activeTabId)
}

export function findTabByPath(fullPath: string | null | undefined): NoteTab | undefined {
  if (!fullPath) return undefined
  return tabsState.tabs.find((t) => isSamePath(t.fullPath, fullPath))
}

export function findTabIndexById(id: number): number {
  return tabsState.tabs.findIndex((t) => t.id === id)
}

const tabAutosaveTimers = new Map<string, ReturnType<typeof setTimeout>>()

const inflightSaves = new Map<string, Promise<boolean>>()

function timerKey(fullPath: string): string {
  return normalizePathKey(fullPath)
}

export function clearTabAutosave(fullPath: string): void {
  const key = timerKey(fullPath)
  const timer = tabAutosaveTimers.get(key)
  if (timer) {
    clearTimeout(timer)
    tabAutosaveTimers.delete(key)
  }
}

export function clearAllTabAutosaves(): void {
  for (const timer of tabAutosaveTimers.values()) clearTimeout(timer)
  tabAutosaveTimers.clear()
}

export function scheduleTabAutosave(
  tab: NoteTab,
  delayMs: number = appPorts.getAutosaveDelayMs ? appPorts.getAutosaveDelayMs() : 1000
): void {
  clearTabAutosave(tab.fullPath)
  if (!tabsState.tabs.includes(tab) || tab.conflictPaused || tab.draft === tab.savedContent) return
  const pathSnapshot = tab.fullPath
  const timer = setTimeout(() => {
    tabAutosaveTimers.delete(timerKey(pathSnapshot))
    void saveTab(tab, false)
  }, delayMs)
  tabAutosaveTimers.set(timerKey(tab.fullPath), timer)
}

export function notifyTabEdited(tab: NoteTab): void {
  if (!tabsState.tabs.includes(tab)) return
  scheduleTabAutosave(tab)
  appEvents.emit('tab:draft-edited', { fullPath: tab.fullPath })
}

export async function saveTab(tab: NoteTab, force = false): Promise<boolean> {
  clearTabAutosave(tab.fullPath)
  const live = tabsState.tabs.find((t) => t.id === tab.id)
  if (!live) return false
  if (!force && live.draft === live.savedContent && !live.saving) return true

  const key = timerKey(live.fullPath)
  const running = inflightSaves.get(key)
  if (running) {
    const prevOk = await running
    const again = tabsState.tabs.find((t) => t.id === live.id)
    if (!again) return false
    if (again.draft !== again.savedContent) return saveTab(again, false)
    return prevOk
  }

  const targetPath = live.fullPath
  const snapshot = live.draft
  live.saving = true
  if (getActiveTab()?.id === live.id) uiState.errorText = ''

  const task = (async (): Promise<boolean> => {
    try {
      await window.api.saveNote(targetPath, snapshot)
      // 只更新「同一路径仍然存活的那个标签」基准，绝不碰其他标签
      const still = findTabByPath(targetPath)
      if (still) {
        still.savedContent = snapshot
        if (still.draft !== snapshot && !still.conflictPaused) scheduleTabAutosave(still)
      }
      return true
    } catch (e) {
      const baseName = targetPath.split(/[\\/]/).pop() ?? ''
      uiState.errorText = `保存失败（${baseName}）：${errMsg(e)}`
      return false
    } finally {
      const still = findTabByPath(targetPath)
      if (still) still.saving = false
    }
  })()

  inflightSaves.set(key, task)
  try {
    return await task
  } finally {
    if (inflightSaves.get(key) === task) inflightSaves.delete(key)
  }
}

export async function saveActiveNote(): Promise<void> {
  const t = getActiveTab()
  if (!t) return
  t.conflictPaused = false
  await saveTab(t, true)
}

export function setActiveTabInternal(tab: NoteTab | null): void {
  tabsState.activeTabId = tab ? tab.id : null
  tabsState.activeFilePath = tab ? tab.fullPath : null
  // 同步事件通知 vault 处理选中/展开/最近记录（保持原执行顺序）
  appEvents.emit('tab:activated', { fullPath: tab ? tab.fullPath : null })
  if (tab) {
    void window.api.rememberLastNote(tab.fullPath).catch(() => undefined)
    if (tab.draft !== tab.savedContent) scheduleTabAutosave(tab)
  } else {
    void window.api.rememberLastNote(null).catch(() => undefined)
  }
}

export function reorderTabsAction(orderedIds: number[]): boolean {
  const next = reorderByIds(tabsState.tabs, orderedIds)
  if (!next) return false
  tabsState.tabs.splice(0, tabsState.tabs.length, ...next)
  return true
}

export function spliceTabAtIndex(idx: number): NoteTab | undefined {
  const removed = tabsState.tabs[idx]
  if (!removed) return undefined
  clearTabAutosave(removed.fullPath)
  editorStateCache.delete(removed.id)
  tabsState.tabs.splice(idx, 1)
  return removed
}

export function rescheduleDirtyAutosaves(): void {
  for (const t of tabsState.tabs) {
    if (t.draft !== t.savedContent) scheduleTabAutosave(t)
  }
}
