// 界面层共享状态模块：Vue 自带 reactive 轻量共享（多标签模型 F-46）
// 只负责界面状态与调 window.api，不 import 任何 Node / fs
import { reactive } from 'vue'
import type { EditorState } from '@codemirror/state'
import type { ExternalVaultEvent, VaultNode, VaultState } from '../../shared/vault'
import { DEFAULT_SETTINGS } from '../../shared/settings'
import type {
  AppSettings,
  ColorMode,
  DefaultExpandMode,
  QuoteRevealMode,
  SearchGroupClickBehavior
} from '../../shared/settings'
import type { ContentMatchItem, SearchInVaultResult } from '../../shared/search'
import { createEmptySearchResult, mergeDraftOverridesIntoResult } from '../../shared/search'
import { dailyNoteFileName } from './dailyNote'
import { collectDefaultExpandedPaths } from './treeExpandRules'
import { computeAllCollapsedPaths, toggleCollapsedGroupPath } from './searchCollapseRules'
import {
  decideOpenMode,
  isSameOrInside,
  isSamePath,
  nextActiveIndexAfterClose,
  nextCycleIndex,
  normalizePathKey,
  reorderByIds,
  replacePathPrefixSafe
} from './tabRules'

/** 一个打开的标签：纯数据（草稿/保存基准/冲突状态），可被 Vue reactive 安全代理 */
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

/**
 * CodeMirror EditorState 快照缓存放在【非响应式 Map】中（键为标签稳定 id）：
 * 严禁放入 Vue reactive，否则深度 Proxy 会改变对象引用身份导致 CM6 内部 facet 匹配失效。
 */
const editorStateCache = new Map<number, EditorState>()

export function getCachedEditorState(tabId: number): EditorState | undefined {
  return editorStateCache.get(tabId)
}

export function setCachedEditorState(tabId: number, st: EditorState | null): void {
  if (st) editorStateCache.set(tabId, st)
  else editorStateCache.delete(tabId)
}

let nextTabIdSeq = 1

function createNoteTab(fullPath: string, content: string): NoteTab {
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
  if (workspace.activeTabId === null) return undefined
  return workspace.tabs.find((t) => t.id === workspace.activeTabId)
}

function findTabByPath(fullPath: string | null | undefined): NoteTab | undefined {
  if (!fullPath) return undefined
  return workspace.tabs.find((t) => isSamePath(t.fullPath, fullPath))
}

function findTabIndexById(id: number): number {
  return workspace.tabs.findIndex((t) => t.id === id)
}

export const workspace = reactive({
  rootPath: null as string | null,
  nodes: [] as VaultNode[],
  selectedItemPath: null as string | null,
  /** 当前激活标签的稳定 id（编辑器据此判断切标签；改名不变） */
  activeTabId: null as number | null,
  /** 当前激活标签路径镜像（供面包屑、侧栏高亮、状态栏等读取；内部切换请通过激活函数同步维护） */
  activeFilePath: null as string | null,
  /** 正在打开（读盘）请求计数，供兼容属性 loadingNote 使用 */
  openingCount: 0,
  /** 切换仓库两段式流程进行中标记（防连点重入，并用于禁用左下角仓库入口） */
  switchingVault: false,
  tabs: [] as NoteTab[],
  errorText: '',
  expandedPaths: [] as string[],
  recentPaths: [] as string[],
  /** 左侧文件栏宽度（像素）：启动时从全局配置恢复，拖拽中仅改内存，松手才持久化 */
  sidebarWidth: 232,
  sidebarCollapsed: false,
  // —— 设置面板 12 项状态（F-40 起，含 F-75 colorMode 明暗外观；启动从全局配置恢复并持久化）——
  livePreviewEnabled: DEFAULT_SETTINGS.livePreviewEnabled,
  lineWrapEnabled: DEFAULT_SETTINGS.lineWrapEnabled,
  autosaveDelayMs: DEFAULT_SETTINGS.autosaveDelayMs,
  showTreeGuides: DEFAULT_SETTINGS.showTreeGuides,
  showBreadcrumb: DEFAULT_SETTINGS.showBreadcrumb,
  treeArrowAnim: DEFAULT_SETTINGS.treeArrowAnim,
  defaultExpandMode: DEFAULT_SETTINGS.defaultExpandMode as DefaultExpandMode,
  restoreLastNote: DEFAULT_SETTINGS.restoreLastNote,
  quickOpenRecent: DEFAULT_SETTINGS.quickOpenRecent,
  /** 引用块 > 显示范围（F-52，用户定稿默认 'line' 仅当前光标所在行显示） */
  quoteRevealMode: DEFAULT_SETTINGS.quoteRevealMode as QuoteRevealMode,
  searchGroupClickBehavior: DEFAULT_SETTINGS.searchGroupClickBehavior as SearchGroupClickBehavior,
  /** 界面明暗外观（F-75）：默认浅色，同步驱动 <html data-theme> */
  colorMode: DEFAULT_SETTINGS.colorMode as ColorMode,
  /** 全局正文搜索跳转请求（F-09）：由 EditorPane 在目标标签文档就绪后消费选中并滚到屏幕中央 */
  pendingEditorJump: null as PendingEditorJump | null,
  /** 设置面板弹窗是否打开（供全局快捷键隔离守卫使用） */
  settingsOpen: false,

  // —— 以下兼容属性自动映射到「当前激活标签」的对应字段，老界面组件与状态栏无需改动 ——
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
    return workspace.openingCount > 0
  },
  set loadingNote(v: boolean) {
    const t = getActiveTab()
    if (t) {
      if (v) workspace.openingCount++
      else workspace.openingCount = Math.max(0, workspace.openingCount - 1)
    } else {
      workspace.openingCount = Math.max(0, workspace.openingCount + (v ? 1 : -1))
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

// 快速找文件（Ctrl+P）浮层状态与编辑器焦点桥接（界面层轻量状态，V1 沿用 reactive）
export const quickOpenState = reactive({
  visible: false
})

// 全局轻量操作提示（toast）：复制成功/粘贴结果等即时反馈
export const toastState = reactive({
  text: '',
  visible: false
})
let toastTimer: ReturnType<typeof setTimeout> | null = null

export function showToast(text: string): void {
  toastState.text = text
  toastState.visible = true
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastState.visible = false
    toastTimer = null
  }, 2600)
}

let editorFocusHandler: (() => void) | null = null

export function registerEditorFocusHandler(fn: (() => void) | null): void {
  editorFocusHandler = fn
}

export function focusEditor(): void {
  editorFocusHandler?.()
}

export function toggleQuickOpen(): void {
  quickOpenState.visible = !quickOpenState.visible
  if (!quickOpenState.visible) focusEditor()
}

export function closeQuickOpen(): void {
  quickOpenState.visible = false
  focusEditor()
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

// 自建的输入 / 确认弹窗状态（Electron 不支持 window.prompt，不能用原生 prompt）
export const dialogState = reactive({
  visible: false,
  mode: 'input' as 'input' | 'confirm',
  title: '',
  message: '',
  defaultValue: '',
  confirmText: '确定',
  cancelText: '取消',
  cancelButtonValue: null as string | null,
  dismissValue: null as string | null,
  resolver: null as ((value: string | null) => void) | null
})

// ---------- 定时器与并发保护（全部按标签路径隔离，绝不用全局共享单计时器） ----------
const tabAutosaveTimers = new Map<string, ReturnType<typeof setTimeout>>()
const inflightSaves = new Map<string, Promise<boolean>>()
let openRequestSeq = 0
let treePullSeq = 0
let externalUnsubscribe: (() => void) | null = null
let conflictChain: Promise<void> = Promise.resolve()

function errMsg(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  const idx = raw.lastIndexOf('Error: ')
  return idx >= 0 ? raw.slice(idx + 7) : raw
}

function timerKey(fullPath: string): string {
  return normalizePathKey(fullPath)
}

function clearTabAutosave(fullPath: string): void {
  const key = timerKey(fullPath)
  const timer = tabAutosaveTimers.get(key)
  if (timer) {
    clearTimeout(timer)
    tabAutosaveTimers.delete(key)
  }
}

function clearAllTabAutosaves(): void {
  for (const timer of tabAutosaveTimers.values()) clearTimeout(timer)
  tabAutosaveTimers.clear()
}

function scheduleTabAutosave(tab: NoteTab, delayMs: number = workspace.autosaveDelayMs): void {
  clearTabAutosave(tab.fullPath)
  if (!workspace.tabs.includes(tab) || tab.conflictPaused || tab.draft === tab.savedContent) return
  const pathSnapshot = tab.fullPath
  const timer = setTimeout(() => {
    tabAutosaveTimers.delete(timerKey(pathSnapshot))
    void saveTab(tab, false)
  }, delayMs)
  tabAutosaveTimers.set(timerKey(tab.fullPath), timer)
}

/** 编辑器用户真实输入（含勾选任务框、智能回车等文档变更）时调用：写入所属标签草稿并排自动保存 */
export function notifyTabEdited(tab: NoteTab): void {
  if (!workspace.tabs.includes(tab)) return
  scheduleTabAutosave(tab)
  notifyGlobalSearchDraftEdited()
}

/** 保存指定标签（快照固定目标路径与内容）：返回是否已确保磁盘包含当前草稿 */
async function saveTab(tab: NoteTab, force = false): Promise<boolean> {
  clearTabAutosave(tab.fullPath)
  const live = workspace.tabs.find((t) => t.id === tab.id)
  if (!live) return false
  if (!force && live.draft === live.savedContent && !live.saving) return true

  const key = timerKey(live.fullPath)
  const running = inflightSaves.get(key)
  if (running) {
    const prevOk = await running
    const again = workspace.tabs.find((t) => t.id === live.id)
    if (!again) return false
    if (again.draft !== again.savedContent) return saveTab(again, false)
    return prevOk
  }

  const targetPath = live.fullPath
  const snapshot = live.draft
  live.saving = true
  if (getActiveTab()?.id === live.id) workspace.errorText = ''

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
      workspace.errorText = `保存失败（${baseName}）：${errMsg(e)}`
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

/** 保存当前激活标签（供 Ctrl+S 等调用）：清除该标签的外部冲突暂停标记并强制落盘当前草稿 */
export async function saveActiveNote(): Promise<void> {
  const t = getActiveTab()
  if (!t) return
  t.conflictPaused = false
  await saveTab(t, true)
}

function findNodeByPath(nodes: VaultNode[], fullPath: string): VaultNode | null {
  for (const n of nodes) {
    if (isSamePath(n.fullPath, fullPath)) return n
    if (n.isDirectory && n.children) {
      const found = findNodeByPath(n.children, fullPath)
      if (found) return found
    }
  }
  return null
}

function applyVaultState(state: VaultState, resetExpansion = false): void {
  const prevRoot = workspace.rootPath
  workspace.rootPath = state.rootPath
  workspace.nodes = state.nodes

  if (resetExpansion || prevRoot !== state.rootPath) {
    // 默认展开层数按 F-40 设置项（level1 默认只展开第 1 层），只在启动/切仓库/树结构重置时生效
    workspace.expandedPaths = collectDefaultExpandedPaths(state.nodes, workspace.defaultExpandMode)
  } else {
    const allDirPaths = new Set<string>()
    const collect = (list: VaultNode[]): void => {
      for (const n of list) {
        if (n.isDirectory) {
          allDirPaths.add(n.fullPath)
          if (n.children) collect(n.children)
        }
      }
    }
    collect(state.nodes)
    workspace.expandedPaths = workspace.expandedPaths.filter((p) => allDirPaths.has(p))
  }
}

function expandParentsOf(targetPath: string): void {
  const root = workspace.rootPath
  if (!root || !isSameOrInside(root, targetPath)) return
  const rel = targetPath.slice(root.length)
  const parts = rel.split(/[\\/]/).filter(Boolean)
  parts.pop() // 去掉文件名本身
  const next = new Set(workspace.expandedPaths)
  let cur = root
  for (const part of parts) {
    cur = cur + '\\' + part
    next.add(cur)
  }
  workspace.expandedPaths = Array.from(next)
}

function recordRecentPath(fullPath: string): void {
  const list = workspace.recentPaths.filter((p) => !isSamePath(p, fullPath))
  list.unshift(fullPath)
  workspace.recentPaths = list.slice(0, 8)
}

/** 内部唯一切换激活标签入口：同步维护 activeTabId、activeFilePath、左侧选中、最近记录与上次笔记持久化 */
function setActiveTabInternal(tab: NoteTab | null): void {
  workspace.activeTabId = tab ? tab.id : null
  workspace.activeFilePath = tab ? tab.fullPath : null
  if (tab) {
    workspace.selectedItemPath = tab.fullPath
    expandParentsOf(tab.fullPath)
    recordRecentPath(tab.fullPath)
    void window.api.rememberLastNote(tab.fullPath).catch(() => undefined)
    // 后台标签若还有未保存草稿，确保它的自动保存定时器在跑
    if (tab.draft !== tab.savedContent) scheduleTabAutosave(tab)
  } else {
    workspace.selectedItemPath = null
    void window.api.rememberLastNote(null).catch(() => undefined)
  }
}

export async function loadWorkspace(): Promise<void> {
  try {
    const state = await window.api.getCurrentVault()
    // 先恢复持久化设置（影响默认展开层数、重启恢复开关等启动行为），再按设置初始化界面树
    if (state.settings) applySettingsToWorkspace(state.settings)
    applyVaultState(state, true)
    if (typeof state.sidebarWidth === 'number' && Number.isFinite(state.sidebarWidth)) {
      workspace.sidebarWidth = Math.max(160, Math.min(600, Math.round(state.sidebarWidth)))
    }
    if (typeof state.sidebarCollapsed === 'boolean') {
      workspace.sidebarCollapsed = state.sidebarCollapsed
    }
    // 第一阶段重启恢复：只恢复最后激活的 1 篇笔记作为首个标签（受 restoreLastNote 开关控制）
    if (state.lastNotePath && workspace.restoreLastNote) {
      await openNoteAction(state.lastNotePath)
    }
  } catch (e) {
    workspace.errorText = errMsg(e)
  }
}

/** 切换左侧栏收起/展开（F-79）：只切显示宽度，不动编辑器与侧栏宽度值，异步持久化顶层 sidebarCollapsed */
export function toggleSidebarCollapsedAction(): void {
  workspace.sidebarCollapsed = !workspace.sidebarCollapsed
  const next = workspace.sidebarCollapsed
  void window.api.saveSidebarCollapsed(next).catch((e: unknown) => {
    console.warn('[sidebar] 保存侧栏收起状态失败:', e)
  })
}

// ---------- F-40 设置面板：状态读写、即时生效、乐观更新失败回滚与持久化 ----------

function snapshotSettings(): AppSettings {
  return {
    livePreviewEnabled: workspace.livePreviewEnabled,
    lineWrapEnabled: workspace.lineWrapEnabled,
    autosaveDelayMs: workspace.autosaveDelayMs,
    showTreeGuides: workspace.showTreeGuides,
    showBreadcrumb: workspace.showBreadcrumb,
    treeArrowAnim: workspace.treeArrowAnim,
    defaultExpandMode: workspace.defaultExpandMode,
    restoreLastNote: workspace.restoreLastNote,
    quickOpenRecent: workspace.quickOpenRecent,
    quoteRevealMode: workspace.quoteRevealMode,
    searchGroupClickBehavior: workspace.searchGroupClickBehavior,
    colorMode: workspace.colorMode
  }
}

function applySettingsToWorkspace(s: AppSettings): void {
  workspace.livePreviewEnabled = s.livePreviewEnabled
  workspace.lineWrapEnabled = s.lineWrapEnabled
  workspace.autosaveDelayMs = s.autosaveDelayMs
  workspace.showTreeGuides = s.showTreeGuides
  workspace.showBreadcrumb = s.showBreadcrumb
  workspace.treeArrowAnim = s.treeArrowAnim
  workspace.defaultExpandMode = s.defaultExpandMode
  workspace.restoreLastNote = s.restoreLastNote
  workspace.quickOpenRecent = s.quickOpenRecent
  workspace.quoteRevealMode = s.quoteRevealMode
  workspace.searchGroupClickBehavior = s.searchGroupClickBehavior
  workspace.colorMode = s.colorMode
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = s.colorMode === 'dark' ? 'claude-dark' : 'claude-light'
  }
}

/** 延迟变更时立即按新延迟重排所有脏标签的自动保存定时器（conflictPaused 仍会被 schedule 自动跳过） */
function rescheduleDirtyAutosaves(): void {
  for (const t of workspace.tabs) {
    if (t.draft !== t.savedContent) scheduleTabAutosave(t)
  }
}

/**
 * 更新一项或多项设置（即改即生效 + 自动持久化）：
 * 先同步应用到本地界面立即生效，再异步落盘；落盘失败时仅回滚「未被用户随后继续改动」的键。
 */
export async function updateSettingAction(patch: Partial<AppSettings>): Promise<boolean> {
  const prev = snapshotSettings()
  const delayChanged =
    patch.autosaveDelayMs !== undefined && patch.autosaveDelayMs !== prev.autosaveDelayMs
  applySettingsToWorkspace({ ...prev, ...patch })
  if (delayChanged) rescheduleDirtyAutosaves()

  try {
    await window.api.saveSettings(patch)
    return true
  } catch (e) {
    const cur = snapshotSettings()
    const rollback: Partial<AppSettings> = {}
    for (const k of Object.keys(patch) as Array<keyof AppSettings>) {
      if (cur[k] === patch[k]) {
        ;(rollback as Record<string, unknown>)[k] = prev[k]
      }
    }
    applySettingsToWorkspace({ ...cur, ...rollback })
    if (rollback.autosaveDelayMs !== undefined) rescheduleDirtyAutosaves()
    workspace.errorText = '设置保存失败：' + errMsg(e)
    return false
  }
}

/** 恢复全部 12 项默认设置（只重置这 12 项，绝不触碰侧栏宽度、上次仓库、上次笔记与最近打开列表） */
export async function resetSettingsAction(): Promise<boolean> {
  const ok = await updateSettingAction({ ...DEFAULT_SETTINGS })
  if (ok) showToast('已恢复默认设置（不影响侧栏宽度与最近打开记录）')
  return ok
}

export function openSettings(): void {
  quickOpenState.visible = false // 不与快速找浮层叠罗汉
  workspace.settingsOpen = true
}

export function closeSettings(): void {
  if (!workspace.settingsOpen) return
  workspace.settingsOpen = false
  focusEditor()
}

export function toggleSettings(): void {
  if (workspace.settingsOpen) closeSettings()
  else openSettings()
}

/**
 * 切换仓库（F-48 两段式保护）：
 * 1. 第一段只弹系统选目录框拿路径（后端不改 currentRootPath、不写配置、不切监听）；
 * 2. 中间在前端检查冲突暂缓/同仓库/防重入，并把当前仓库的未保存草稿存回【旧仓库原文件】；
 * 3. 确认所有标签都无脏草稿后，第二段才调 switchVault 正式切换后端仓库。
 * 中间任何一步失败或取消都直接返回——后端尚未做任何切换，天然零副作用、无需回滚。
 */
export async function chooseVaultAction(): Promise<void> {
  if (workspace.switchingVault) return
  workspace.switchingVault = true
  workspace.errorText = ''
  try {
    // 前置拦截：有按 Esc 暂缓的外部冲突标签时，在弹系统选目录框之前就拦住，不让用户白选一次路径
    const conflictedTab = workspace.tabs.find((t) => t.conflictPaused)
    if (conflictedTab) {
      const fileName = conflictedTab.fullPath.split(/[\\/]/).pop() ?? conflictedTab.fullPath
      workspace.errorText = `「${fileName}」存在未处理的外部修改冲突（自动保存已暂缓），请先切到该标签处理冲突（按 Ctrl+S 保留草稿，或重新触发冲突选择版本）后再切换仓库`
      return
    }

    const pickedDir = await window.api.pickVaultDirectory()
    if (!pickedDir) return // 用户在系统选目录框点取消：前后端都完全不动

    if (workspace.rootPath && isSamePath(pickedDir, workspace.rootPath)) {
      showToast('当前已经打开该仓库，无需切换')
      return
    }

    // 保存所有打开标签的未保存草稿（此刻后端 currentRootPath 仍是旧仓库，写入 A 的文件完全合法）
    const allTabs = [...workspace.tabs]
    for (const t of allTabs) {
      if (!workspace.tabs.includes(t)) continue
      if (t.draft !== t.savedContent || t.saving) await saveTab(t, true)
    }
    // 统一复查：含保存失败、或保存途中用户又敲了新字导致 draft 仍不等于 savedContent 的情况
    const failed = workspace.tabs.find((t) => t.draft !== t.savedContent)
    if (failed) {
      workspace.errorText = `有打开的标签（${failed.fullPath.split(/[\\/]/).pop()}）尚未保存成功，已取消切换仓库（仍在当前仓库）`
      for (const t of workspace.tabs) scheduleTabAutosave(t)
      return
    }

    // 旧仓库已全部干净，正式通知后端切换仓库并重启文件监听
    const nextState = await window.api.switchVault(pickedDir)

    // 丢弃切换途中旧仓库尚未返回的读笔记 / 拉文件树异步响应，防旧数据串入新仓库
    openRequestSeq++
    treePullSeq++
    clearAllTabAutosaves()
    editorStateCache.clear()
    workspace.tabs.splice(0, workspace.tabs.length)
    setActiveTabInternal(null)
    applyVaultState(nextState, true)
    resetGlobalSearchForVaultSwitch()
  } catch (e) {
    workspace.errorText = '切换仓库失败：' + errMsg(e)
  } finally {
    workspace.switchingVault = false
  }
}

/**
 * 打开笔记（多标签统一入口）：
 * - options.newTab = true（Ctrl+左键）：未开过则新开标签；已开过则跳到已有标签
 * - 默认（普通左键）：在当前激活标签原地替换；若该文件已在其他标签打开则直接跳过去
 */
export async function openNoteAction(
  fullPath: string,
  options?: { newTab?: boolean }
): Promise<void> {
  const existingIdx = workspace.tabs.findIndex((t) => isSamePath(t.fullPath, fullPath))
  const mode = decideOpenMode(existingIdx, Boolean(options?.newTab), Boolean(getActiveTab()))
  workspace.errorText = ''

  if (mode === 'activate-existing') {
    const existing = workspace.tabs[existingIdx]
    if (existing) activateTabAction(existing.fullPath)
    return
  }

  const currentToReplace = mode === 'replace-current' ? getActiveTab() : undefined
  const reqId = ++openRequestSeq
  workspace.openingCount++

  try {
    // 普通点击要替换当前标签：若当前标签有未保存草稿先保存成功再替换，失败中止
    if (
      currentToReplace &&
      (currentToReplace.draft !== currentToReplace.savedContent || currentToReplace.saving)
    ) {
      await saveTab(currentToReplace, true)
      if (!workspace.tabs.includes(currentToReplace)) return // 保存途中被关闭了则不替换
      if (currentToReplace.draft !== currentToReplace.savedContent) {
        workspace.errorText = '当前笔记尚未保存成功，已取消切换'
        scheduleTabAutosave(currentToReplace)
        return
      }
    }

    const res = await window.api.readNote(fullPath)
    if (reqId !== openRequestSeq) return // 快速连点丢弃过期响应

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
        workspace.tabs.splice(curIdx, 1, freshTab)
      } else {
        workspace.tabs.push(freshTab)
      }
    } else {
      workspace.tabs.push(freshTab)
    }
    setActiveTabInternal(freshTab)
  } catch (e) {
    if (reqId === openRequestSeq) workspace.errorText = '读取笔记失败：' + errMsg(e)
  } finally {
    workspace.openingCount = Math.max(0, workspace.openingCount - 1)
  }
}

/** 激活指定已打开标签（点击标签栏标签） */
export function activateTabAction(fullPath: string): void {
  const tab = findTabByPath(fullPath)
  if (!tab) return
  const current = getActiveTab()
  if (current?.id === tab.id) {
    workspace.selectedItemPath = tab.fullPath
    return
  }
  setActiveTabInternal(tab)
  workspace.errorText = ''
}

/** Ctrl+Tab / Ctrl+Shift+Tab 循环切换已打开标签 */
export function cycleTabAction(direction: 1 | -1 = 1): void {
  if (workspace.tabs.length <= 1) return
  const cur = getActiveTab()
  const curIdx = cur ? findTabIndexById(cur.id) : -1
  const nextIdx = nextCycleIndex(curIdx, workspace.tabs.length, direction)
  if (nextIdx >= 0) activateTabAction(workspace.tabs[nextIdx].fullPath)
}

/**
 * F-73：按给定标签 id 顺序调整内存中已打开标签的排列顺序（拖拽排序用）。
 * 只改 workspace.tabs 数组顺序：不碰 activeTabId/activeFilePath/recentPaths、不调 setActiveTabInternal、不读盘不写盘、不持久化重启顺序。
 * id 集合必须与当前已打开标签完全一致（防拖拽途中关闭标签导致数据错乱），否则拒绝并返回 false。
 */
export function reorderTabsAction(orderedIds: number[]): boolean {
  const next = reorderByIds(workspace.tabs, orderedIds)
  if (!next) return false
  workspace.tabs.splice(0, workspace.tabs.length, ...next)
  return true
}

/** 从状态数组与定时器中移除指定下标标签（不负责保存），返回被移除对象 */
function spliceTabAtIndex(idx: number): NoteTab | undefined {
  const removed = workspace.tabs[idx]
  if (!removed) return undefined
  clearTabAutosave(removed.fullPath)
  editorStateCache.delete(removed.id)
  workspace.tabs.splice(idx, 1)
  return removed
}

/** 关闭单个标签：若有未保存修改先保存成功再关（保存失败保留标签不关） */
export async function closeTabAction(targetPath: string | null | undefined): Promise<void> {
  if (!targetPath) return
  const idx = workspace.tabs.findIndex((t) => isSamePath(t.fullPath, targetPath))
  if (idx < 0) return
  const tab = workspace.tabs[idx]
  const activeBefore = getActiveTab()
  const wasActive = activeBefore?.id === tab.id
  const lengthBefore = workspace.tabs.length

  if (tab.draft !== tab.savedContent || tab.saving) {
    await saveTab(tab, true)
    const nowIdx = findTabIndexById(tab.id)
    if (nowIdx < 0) return // 保存期间已被删除等移除
    const live = workspace.tabs[nowIdx]
    if (live.draft !== live.savedContent) {
      workspace.errorText = '笔记尚未保存成功，已保留标签未关闭'
      scheduleTabAutosave(live)
      return
    }
  }

  const idxNow = findTabIndexById(tab.id)
  if (idxNow < 0) return
  spliceTabAtIndex(idxNow)

  if (wasActive) {
    const nextIdx = nextActiveIndexAfterClose(lengthBefore, idxNow)
    const nextTab = nextIdx >= 0 ? (workspace.tabs[nextIdx] ?? null) : null
    setActiveTabInternal(nextTab)
  } else if (isSamePath(workspace.selectedItemPath, tab.fullPath)) {
    workspace.selectedItemPath = workspace.activeFilePath
  }
}

/** 不保存直接移除一批标签（用于删除进回收站或外部删除，防写回复活） */
function removeTabsWithoutSaving(predicate: (t: NoteTab) => boolean): number {
  const oldTabs = [...workspace.tabs]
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
  workspace.tabs.splice(0, workspace.tabs.length, ...remaining)

  if (prevActive && remaining.includes(prevActive)) {
    workspace.activeFilePath = prevActive.fullPath
  } else {
    const oldPos = prevActive ? oldTabs.indexOf(prevActive) : 0
    const nextTab =
      remaining.length > 0 ? remaining[Math.min(Math.max(0, oldPos), remaining.length - 1)] : null
    setActiveTabInternal(nextTab)
  }
  if (removedPaths.some((p) => isSamePath(workspace.selectedItemPath, p))) {
    workspace.selectedItemPath = workspace.activeFilePath
  }
  return removedPaths.length
}

export function toggleExpandAction(fullPath: string): void {
  const next = new Set(workspace.expandedPaths)
  if (next.has(fullPath)) next.delete(fullPath)
  else next.add(fullPath)
  workspace.expandedPaths = Array.from(next)
}

function resolveCreateDir(): string | null {
  if (!workspace.rootPath) return null
  if (!workspace.selectedItemPath) return workspace.rootPath
  const selectedNode = findNodeByPath(workspace.nodes, workspace.selectedItemPath)
  if (selectedNode?.isDirectory) return selectedNode.fullPath
  const m = workspace.selectedItemPath.match(/^(.*)[\\/][^\\/]+$/)
  return m ? m[1] : workspace.rootPath
}

// ---------- 自建弹窗 Promise 接口 ----------
export function askInput(title: string, defaultValue = '', message = ''): Promise<string | null> {
  return new Promise((resolve) => {
    dialogState.mode = 'input'
    dialogState.title = title
    dialogState.message = message
    dialogState.defaultValue = defaultValue
    dialogState.confirmText = '确定'
    dialogState.cancelText = '取消'
    dialogState.cancelButtonValue = null
    dialogState.dismissValue = null
    dialogState.visible = true
    dialogState.resolver = resolve
  })
}

export function askConfirm(title: string, message: string): Promise<boolean> {
  return new Promise((resolve) => {
    dialogState.mode = 'confirm'
    dialogState.title = title
    dialogState.message = message
    dialogState.defaultValue = ''
    dialogState.confirmText = '移入回收站'
    dialogState.cancelText = '取消'
    dialogState.cancelButtonValue = null
    dialogState.dismissValue = null
    dialogState.visible = true
    dialogState.resolver = (v) => resolve(v !== null)
  })
}

function askExternalConflict(fullPath: string): Promise<'use-external' | 'keep-mine' | 'dismiss'> {
  return new Promise((resolve) => {
    const fileName = fullPath.split(/[\\/]/).pop() ?? ''
    dialogState.mode = 'confirm'
    dialogState.title = '笔记在外部被修改'
    dialogState.message = `笔记「${fileName}」刚刚在外部程序（如 VS Code）中被修改，而这里也有未保存的更改。请选择保留哪一份：「使用外部版本」放弃这里未保存的草稿；「保留我的草稿」用这里的草稿覆盖磁盘外部内容。`
    dialogState.defaultValue = ''
    dialogState.confirmText = '使用外部版本'
    dialogState.cancelText = '保留我的草稿'
    dialogState.cancelButtonValue = 'keep-mine'
    dialogState.dismissValue = 'dismiss'
    dialogState.visible = true
    dialogState.resolver = (v) => {
      if (v === 'ok') resolve('use-external')
      else if (v === 'keep-mine') resolve('keep-mine')
      else resolve('dismiss')
    }
  })
}

// ---------- 外部文件自动刷新与防覆盖（F-11 多标签版：作用于任何已打开标签，含后台标签） ----------
async function reloadTabFromDisk(fullPath: string): Promise<boolean> {
  const before = findTabByPath(fullPath)
  if (!before) return false
  const draftBeforeRead = before.draft
  try {
    const res = await window.api.readNote(fullPath)
    const live = findTabByPath(fullPath)
    if (!live) return false
    // 读盘期间用户在该标签又敲了字：不覆盖用户新输入，交给冲突询问处理
    if (live.draft !== draftBeforeRead) return false
    clearTabAutosave(live.fullPath)
    live.draft = res.content
    live.savedContent = res.content
    // 后台非激活标签的缓存 EditorState 置空，下次切到它时按最新 draft 重新建干净 state
    if (getActiveTab()?.id !== live.id) editorStateCache.delete(live.id)
    clearTabAutosave(live.fullPath)
    return true
  } catch {
    return false
  }
}

async function runExternalConflictForTab(fullPath: string): Promise<void> {
  let live = findTabByPath(fullPath)
  if (!live) return
  clearTabAutosave(live.fullPath)
  live.conflictPaused = true

  try {
    const choice = await askExternalConflict(live.fullPath)
    live = findTabByPath(fullPath)
    if (!live) return // 弹窗期间标签已被关闭/删除

    if (choice === 'use-external') {
      live.conflictPaused = false
      const ok = await reloadTabFromDisk(live.fullPath)
      if (ok && getActiveTab()?.id === live.id) workspace.errorText = ''
    } else if (choice === 'keep-mine') {
      live.conflictPaused = false
      await saveTab(live, true)
    } else {
      live.conflictPaused = true
      clearTabAutosave(live.fullPath)
      workspace.errorText = `「${live.fullPath.split(/[\\/]/).pop()}」外部冲突暂未处理：已保留草稿并暂停该标签自动保存（切到该标签按 Ctrl+S 可覆盖保存）`
    }
  } finally {
    // 弹窗状态由 dialogState 自行维护，队列进入下一个冲突
  }
}

function enqueueExternalConflict(tab: NoteTab): void {
  const targetPath = tab.fullPath
  // 链式排队：多个标签同时发生冲突时逐个弹窗，绝不叠窗也绝不漏弹
  conflictChain = conflictChain
    .then(() => runExternalConflictForTab(targetPath))
    .catch(() => undefined)
}

async function handleExternalVaultEvent(ev: ExternalVaultEvent): Promise<void> {
  if (!workspace.rootPath) return

  if (ev.type === 'tree-changed') {
    const seq = ++treePullSeq
    try {
      const state = await window.api.getCurrentVault()
      if (seq === treePullSeq && state.rootPath) {
        applyVaultState(state, false)
      }
    } catch {
      // 目录暂时不可读时静默忽略
    }
    return
  }

  if (ev.type === 'note-removed') {
    const removed = removeTabsWithoutSaving(
      (t) => isSamePath(t.fullPath, ev.fullPath) || isSameOrInside(ev.fullPath, t.fullPath)
    )
    if (removed > 0) {
      showToast('外部文件变动：已关闭被外部删除或移走的笔记标签（已停止自动保存）')
    }
    return
  }

  // note-changed：仅当该文件在已打开标签中时才需要同步编辑器内容（未打开的文件下次打开自然读最新）
  const tab = findTabByPath(ev.fullPath)
  if (!tab) return

  if (!tab.conflictPaused && tab.draft === tab.savedContent && !tab.saving) {
    const ok = await reloadTabFromDisk(ev.fullPath)
    if (ok) return
    const after = findTabByPath(ev.fullPath)
    if (after && after.draft !== after.savedContent) enqueueExternalConflict(after)
    return
  }

  // 本地有未保存草稿（或已有待决冲突又发生外部变动）→ 排队弹冲突询问，绝不静默覆盖
  enqueueExternalConflict(tab)
}

export function initExternalFileSync(): void {
  if (externalUnsubscribe) return
  externalUnsubscribe = window.api.onVaultExternalEvent((ev) => {
    void handleExternalVaultEvent(ev)
    notifyExternalChangeForGlobalSearch()
  })
}

export function disposeExternalFileSync(): void {
  if (externalUnsubscribe) {
    externalUnsubscribe()
    externalUnsubscribe = null
  }
}

export function resolveDialog(value: string | null): void {
  const resolver = dialogState.resolver
  dialogState.visible = false
  dialogState.resolver = null
  if (resolver) resolver(value)
}

// ---------- 文件管理操作 ----------
export async function createNoteAction(): Promise<void> {
  const dir = resolveCreateDir()
  if (!dir) {
    workspace.errorText = '请先打开一个仓库再新建笔记'
    return
  }
  const name = await askInput(
    '新建笔记',
    '未命名',
    '将在所选目录下创建 .md 笔记（可省略 .md 后缀）'
  )
  if (name === null) return
  workspace.errorText = ''
  try {
    const res = await window.api.createNote(dir, name)
    applyVaultState(res.state)
    if (res.targetPath) {
      expandParentsOf(res.targetPath)
      await openNoteAction(res.targetPath)
    }
  } catch (e) {
    workspace.errorText = errMsg(e)
  }
}

export async function createFolderAction(): Promise<void> {
  const dir = resolveCreateDir()
  if (!dir) {
    workspace.errorText = '请先打开一个仓库再新建文件夹'
    return
  }
  const name = await askInput('新建文件夹', '新文件夹')
  if (name === null) return
  workspace.errorText = ''
  try {
    const res = await window.api.createFolder(dir, name)
    applyVaultState(res.state)
    if (res.targetPath) {
      const next = new Set(workspace.expandedPaths)
      next.add(res.targetPath)
      workspace.expandedPaths = Array.from(next)
    }
  } catch (e) {
    workspace.errorText = errMsg(e)
  }
}

export async function openTodayNoteAction(): Promise<void> {
  if (!workspace.rootPath) {
    workspace.errorText = '请先打开一个仓库再打开今日日记'
    return
  }
  const root = workspace.rootPath
  const fileName = dailyNoteFileName(new Date())
  const baseName = fileName.replace(/\.md$/i, '')
  workspace.errorText = ''

  try {
    const res = await window.api.createNote(root, baseName)
    applyVaultState(res.state)
    if (res.targetPath) {
      expandParentsOf(res.targetPath)
      await openNoteAction(res.targetPath)
    }
  } catch (error) {
    const msg = errMsg(error)
    if (msg.includes('已存在')) {
      await openNoteAction(`${root}/${fileName}`)
    } else {
      workspace.errorText = '打开今日日记失败：' + msg
    }
  }
}

// ---------- 右键扩展：复制文件、粘贴、在资源管理器显示 ----------

export async function copyFileAction(fullPath: string): Promise<void> {
  workspace.errorText = ''
  try {
    const name = await window.api.copyNoteFile(fullPath)
    showToast(`已复制文件「${name}」到系统剪贴板（可在本软件其他目录粘贴，或在资源管理器 Ctrl+V）`)
  } catch (e) {
    workspace.errorText = '复制文件失败：' + errMsg(e)
  }
}

/** F-31：复制文件或文件夹完整绝对路径到系统剪贴板纯文本并 toast 提示 */
export async function copyPathAction(fullPath: string): Promise<void> {
  workspace.errorText = ''
  try {
    const copiedPath = await window.api.copyPath(fullPath)
    showToast('已复制路径：' + copiedPath)
  } catch (e) {
    workspace.errorText = '复制路径失败：' + errMsg(e)
  }
}

export async function pasteClipboardAction(targetItemPath: string | null): Promise<void> {
  workspace.errorText = ''
  try {
    const res = await window.api.pasteClipboardFiles(targetItemPath)
    applyVaultState(res.state, false)
    showToast(res.message)
  } catch (e) {
    const msg = errMsg(e)
    if (msg.includes('剪贴板里没有')) showToast(msg)
    else workspace.errorText = '粘贴失败：' + msg
  }
}

export async function revealInExplorerAction(fullPath: string): Promise<void> {
  workspace.errorText = ''
  try {
    await window.api.revealInExplorer(fullPath)
  } catch (e) {
    workspace.errorText = '在文件资源管理器中显示失败：' + errMsg(e)
  }
}

export async function renameSelectedAction(): Promise<void> {
  const target = workspace.selectedItemPath
  if (!target || isSamePath(target, workspace.rootPath)) return
  const baseName = target.split(/[\\/]/).pop() ?? ''
  const name = await askInput('重命名', baseName, '输入新名称')
  if (name === null || name === baseName) return

  workspace.errorText = ''
  try {
    // 重命名会影响的所有已打开标签（含该文件夹下所有子笔记标签）：先保存各自未保存草稿
    const affectedTabs = workspace.tabs.filter((t) => isSameOrInside(target, t.fullPath))
    for (const t of affectedTabs) {
      if (t.draft !== t.savedContent || t.saving) await saveTab(t, true)
    }
    const dirtyOne = affectedTabs.find(
      (t) => workspace.tabs.includes(t) && t.draft !== t.savedContent
    )
    if (dirtyOne) {
      workspace.errorText = '相关标签笔记尚未保存成功，已取消重命名'
      return
    }

    const res = await window.api.renameEntry(target, name)
    const newPath = res.targetPath
    applyVaultState(res.state)

    if (newPath) {
      // 逐标签改 fullPath：NoteTab 对象引用与 id 不变，编辑器撤销栈、光标、草稿原样保留
      for (const t of workspace.tabs) {
        if (isSameOrInside(target, t.fullPath)) {
          const oldFull = t.fullPath
          clearTabAutosave(oldFull)
          t.fullPath = replacePathPrefixSafe(target, newPath, t.fullPath)
          if (t.draft !== t.savedContent) scheduleTabAutosave(t)
        }
      }
      const activeNow = getActiveTab()
      workspace.activeFilePath = activeNow ? activeNow.fullPath : null
      if (workspace.selectedItemPath && isSameOrInside(target, workspace.selectedItemPath)) {
        workspace.selectedItemPath = replacePathPrefixSafe(
          target,
          newPath,
          workspace.selectedItemPath
        )
      }
      workspace.recentPaths = workspace.recentPaths.map((p) =>
        isSameOrInside(target, p) ? replacePathPrefixSafe(target, newPath, p) : p
      )
      workspace.expandedPaths = workspace.expandedPaths.map((p) =>
        isSameOrInside(target, p) ? replacePathPrefixSafe(target, newPath, p) : p
      )
      void window.api.rememberLastNote(activeNow ? activeNow.fullPath : null).catch(() => undefined)
    }
  } catch (e) {
    workspace.errorText = '重命名失败：' + errMsg(e)
  }
}

export async function deleteSelectedAction(): Promise<void> {
  const target = workspace.selectedItemPath
  if (!target || isSamePath(target, workspace.rootPath)) return
  const baseName = target.split(/[\\/]/).pop() ?? ''
  const ok = await askConfirm(
    '移入回收站',
    `确定把「${baseName}」移入 Windows 系统回收站吗？\n（可在电脑回收站中还原）`
  )
  if (!ok) return

  // 关键：先停掉所有受影响标签的自动保存定时器，防删完后写回复活
  for (const t of workspace.tabs) {
    if (isSameOrInside(target, t.fullPath)) clearTabAutosave(t.fullPath)
  }
  workspace.errorText = ''

  try {
    const state = await window.api.deleteEntry(target)
    removeTabsWithoutSaving((t) => isSameOrInside(target, t.fullPath))
    workspace.recentPaths = workspace.recentPaths.filter((p) => !isSameOrInside(target, p))
    applyVaultState(state)
    if (workspace.selectedItemPath && isSameOrInside(target, workspace.selectedItemPath)) {
      workspace.selectedItemPath = workspace.activeFilePath
    }
  } catch (e) {
    workspace.errorText = '删除失败：' + errMsg(e)
    // 删除失败但标签还在：恢复自动保存定时器
    for (const t of workspace.tabs) {
      if (isSameOrInside(target, t.fullPath)) scheduleTabAutosave(t)
    }
  }
}

// ---------- F-09 全局正文搜索（形态甲：左栏常驻搜索面板 + 跨组件精确跳转） ----------

export interface PendingEditorJump {
  seq: number
  fullPath: string
  from: number
  to: number
  query: string
  caseSensitive: boolean
}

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
let pendingJumpSeq = 0

/** 收集全部已打开标签的内存 draft 作为覆盖项（而非只收脏草稿）：
 * 防止刚搜到的草稿词在 1 秒后自动保存落盘、标签变干净时，又被「旧的磁盘搜索结果快照」覆盖回去导致结果消失。 */
function collectOpenTabOverrides(): Array<{ fullPath: string; content: string; name: string }> {
  return workspace.tabs.map((t) => ({
    fullPath: t.fullPath,
    content: t.draft,
    name: t.fullPath.split(/[\\/]/).pop() ?? t.fullPath
  }))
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

/** 输入防抖触发磁盘搜索；immediate=true 立即执行；seq 与 rootPath 双重校验防慢响应覆盖或切仓库串台 */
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
  const rootAtStart = workspace.rootPath

  const run = async (): Promise<void> => {
    globalSearchTimer = null
    if (seq !== globalSearchSeq) return
    if (!rootAtStart || rootAtStart !== workspace.rootPath) {
      lastDiskSearchResult = createEmptySearchResult(q, cs)
      applyMergedSearchResult()
      globalSearchState.loading = false
      return
    }
    globalSearchState.loading = true
    try {
      const diskRes = await window.api.searchInVault(q, cs)
      if (seq !== globalSearchSeq || rootAtStart !== workspace.rootPath) return
      lastDiskSearchResult = diskRes
      applyMergedSearchResult()
    } catch (e) {
      if (seq === globalSearchSeq) workspace.errorText = '全局搜索失败：' + errMsg(e)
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

/** F-55：切换单个搜索结果分组的展开/收起（不打开笔记、不影响编辑器） */
export function toggleSearchGroupCollapsedAction(fullPath: string): void {
  globalSearchState.collapsedGroupPaths = toggleCollapsedGroupPath(
    globalSearchState.collapsedGroupPaths,
    fullPath
  )
}

/** F-55：一键收起全部结果组（collapsed=true）或全部展开（collapsed=false） */
export function setAllSearchGroupsCollapsedAction(collapsed: boolean): void {
  globalSearchState.collapsedGroupPaths = collapsed
    ? computeAllCollapsedPaths(globalSearchState.result.groups)
    : []
}

/** F-55：清空折叠状态恢复默认全部展开（用于用户手动改搜索词/清空搜索框/切换 Aa/切仓库） */
export function resetSearchGroupsCollapsedAction(): void {
  if (globalSearchState.collapsedGroupPaths.length > 0) {
    globalSearchState.collapsedGroupPaths = []
  }
}

/** 打开左栏搜索视图并聚焦全选输入框（点放大镜、点「搜索」分段标签、Ctrl+Shift+F 共用） */
export function openGlobalSearchAction(): void {
  globalSearchState.view = 'search'
  globalSearchState.focusTick++
  if (globalSearchState.query.trim()) scheduleGlobalSearchAction(true)
}

/** 切回文件树视图并把键盘焦点还给编辑器 */
export function closeGlobalSearchViewAction(): void {
  globalSearchState.view = 'files'
  focusEditor()
}

/** Ctrl+Shift+F 快捷键入口：弹窗或快速找浮层打开时不叠层触发 */
export function openGlobalSearchShortcutAction(): void {
  if (workspace.settingsOpen || dialogState.visible || quickOpenState.visible) return
  openGlobalSearchAction()
}

/** 编辑器打字时（150ms 防抖）纯前端重算已打开标签覆盖项，不重新读盘，实时反映未保存草稿 */
function notifyGlobalSearchDraftEdited(): void {
  if (globalSearchState.view !== 'search' || !globalSearchState.query.trim()) return
  if (draftMergeTimer) clearTimeout(draftMergeTimer)
  draftMergeTimer = setTimeout(() => {
    draftMergeTimer = null
    applyMergedSearchResult()
  }, 150)
}

/** 外部文件树/笔记变动时（450ms 防抖）重搜磁盘并合并内存草稿，保持结果列表新鲜 */
function notifyExternalChangeForGlobalSearch(): void {
  if (globalSearchState.view !== 'search' || !globalSearchState.query.trim()) return
  scheduleGlobalSearchAction(false, 450)
}

/** 点击搜索结果打开笔记并精确跳转选中关键词（Ctrl/ Cmd + 点击新标签打开） */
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
  workspace.pendingEditorJump = {
    seq: ++pendingJumpSeq,
    fullPath: active.fullPath,
    from: match.absFrom,
    to: match.absTo,
    query: globalSearchState.query.trim(),
    caseSensitive: globalSearchState.caseSensitive
  }
}

function resetGlobalSearchForVaultSwitch(): void {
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
  workspace.pendingEditorJump = null
}
