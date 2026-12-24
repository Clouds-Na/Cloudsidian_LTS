// 界面层共享状态模块：用 Vue 自带 reactive 实现轻量共享（V1.0.0 不装 Pinia）
// 只负责界面状态与调 window.api，不 import 任何 Node / fs
import { reactive, watch } from 'vue'
import type { ExternalVaultEvent, VaultNode, VaultState } from '../../shared/vault'
import { dailyNoteFileName } from './dailyNote'

export const workspace = reactive({
  rootPath: null as string | null,
  nodes: [] as VaultNode[],
  selectedItemPath: null as string | null,
  activeFilePath: null as string | null,
  draft: '',
  savedContent: '',
  loadingNote: false,
  saving: false,
  errorText: '',
  expandedPaths: [] as string[],
  recentPaths: [] as string[]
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
    // 复用现有 openNoteAction（内部已含未保存先保存、保存失败中止切换、防竞态覆盖）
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

// 外部冲突暂停标记：冲突未解决前暂停自动保存，防止后台偷写覆盖外部修改或本地草稿
let externalConflictPending = false
let externalConflictOpen = false
let externalUnsubscribe: (() => void) | null = null
let treePullSeq = 0

let autosaveTimer: ReturnType<typeof setTimeout> | null = null
let openRequestSeq = 0

function errMsg(error: unknown): string {
  // Electron IPC 抛错前缀通常是 "Error invoking remote method '...': Error: xxx"，截取干净提示
  const raw = error instanceof Error ? error.message : String(error)
  const idx = raw.lastIndexOf('Error: ')
  return idx >= 0 ? raw.slice(idx + 7) : raw
}

function clearAutosave(): void {
  if (autosaveTimer) {
    clearTimeout(autosaveTimer)
    autosaveTimer = null
  }
}

function scheduleAutosave(): void {
  clearAutosave()
  autosaveTimer = setTimeout(() => {
    void saveActiveNote()
  }, 1000)
}

watch(
  () => workspace.draft,
  () => {
    if (externalConflictPending) return // 外部冲突未决期间保持暂停，不自动写盘
    if (!workspace.activeFilePath || workspace.draft === workspace.savedContent) {
      clearAutosave()
      return
    }
    scheduleAutosave()
  }
)

function findNodeByPath(nodes: VaultNode[], fullPath: string): VaultNode | null {
  for (const n of nodes) {
    if (n.fullPath === fullPath) return n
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
    // 默认只展开第一层文件夹，避免大仓库全部铺开太长
    workspace.expandedPaths = state.nodes.filter((n) => n.isDirectory).map((n) => n.fullPath)
  } else {
    // 保留仍然存在的展开目录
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
  if (!root || !targetPath.startsWith(root)) return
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

export async function loadWorkspace(): Promise<void> {
  try {
    const state = await window.api.getCurrentVault()
    applyVaultState(state, true)
    // 仅软件启动加载时恢复上次打开的笔记（手动切仓库走 chooseVaultAction 不触发此分支）
    if (state.lastNotePath) {
      await openNoteAction(state.lastNotePath)
    }
  } catch (e) {
    workspace.errorText = errMsg(e)
  }
}

export async function chooseVaultAction(): Promise<void> {
  clearAutosave()
  workspace.errorText = ''
  try {
    if (workspace.draft !== workspace.savedContent && workspace.activeFilePath) {
      await saveActiveNote()
    }
    const res = await window.api.selectVault()
    if (!res.canceled) {
      clearActiveNoteState()
      selectedReset()
      applyVaultState(res.state, true)
    }
  } catch (e) {
    workspace.errorText = '打开仓库失败：' + errMsg(e)
  }
}

function selectedReset(): void {
  workspace.selectedItemPath = null
}

function recordRecentPath(fullPath: string): void {
  const list = workspace.recentPaths.filter((p) => p !== fullPath)
  list.unshift(fullPath)
  workspace.recentPaths = list.slice(0, 8)
}

function clearActiveNoteState(): void {
  clearAutosave()
  workspace.activeFilePath = null
  workspace.draft = ''
  workspace.savedContent = ''
  // 清空当前笔记时异步清除持久化记忆（切仓库/删笔记均不残留旧路径）
  void window.api.rememberLastNote(null).catch(() => undefined)
}

export async function openNoteAction(fullPath: string): Promise<void> {
  if (fullPath === workspace.activeFilePath) return
  clearAutosave()

  // 切换前若有未保存内容先保存；保存失败则中止切换，防止丢失用户输入
  if (workspace.activeFilePath && workspace.draft !== workspace.savedContent) {
    await saveActiveNote()
    if (workspace.draft !== workspace.savedContent) return
  }

  const reqId = ++openRequestSeq
  workspace.loadingNote = true
  workspace.errorText = ''
  try {
    const res = await window.api.readNote(fullPath)
    if (reqId !== openRequestSeq) return // 过期响应丢弃，防慢响应覆盖快响应
    workspace.activeFilePath = res.fullPath
    workspace.selectedItemPath = res.fullPath
    workspace.draft = res.content
    workspace.savedContent = res.content
    clearAutosave()
    expandParentsOf(res.fullPath)
    recordRecentPath(res.fullPath)
    // 异步记忆上次打开的笔记（不阻塞界面打开；写入失败不影响正常编辑）
    void window.api.rememberLastNote(res.fullPath).catch(() => undefined)
  } catch (e) {
    if (reqId === openRequestSeq) workspace.errorText = '读取笔记失败：' + errMsg(e)
  } finally {
    if (reqId === openRequestSeq) workspace.loadingNote = false
  }
}

export async function saveActiveNote(): Promise<void> {
  if (!workspace.activeFilePath) return
  clearAutosave()
  // 用户主动保存视为明确选择用当前草稿落盘，解除外部冲突暂停标记
  externalConflictPending = false

  // 发起瞬间固定「路径 + 内容快照」，不用异步过程中的可变值，防 A 内容写进 B
  const targetPath = workspace.activeFilePath
  const snapshot = workspace.draft

  workspace.saving = true
  workspace.errorText = ''
  try {
    await window.api.saveNote(targetPath, snapshot)
    // 仅在用户当前仍打开同一文件时更新基准；若保存途中又敲了字，draft !== savedContent 仍为真
    if (workspace.activeFilePath === targetPath && snapshot === workspace.draft) {
      workspace.savedContent = snapshot
    } else if (workspace.activeFilePath === targetPath) {
      workspace.savedContent = snapshot
      scheduleAutosave() // 保存过程中又产生了新输入，再排一次自动保存
    }
  } catch (e) {
    workspace.errorText = '保存失败：' + errMsg(e)
  } finally {
    workspace.saving = false
  }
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
  // 选中的是文件则建在该文件同级目录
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

/** 外部修改冲突专用三态询问：'use-external'（用外部）/ 'keep-mine'（用我的草稿覆盖）/ 'dismiss'（Esc暂不决定） */
function askExternalConflict(): Promise<'use-external' | 'keep-mine' | 'dismiss'> {
  return new Promise((resolve) => {
    const fileName = workspace.activeFilePath ? workspace.activeFilePath.split(/[\\/]/).pop() : ''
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

// ---------- 外部文件自动刷新与防覆盖（F-11） ----------
async function reloadCurrentNoteFromDisk(fullPath: string): Promise<boolean> {
  try {
    const res = await window.api.readNote(fullPath)
    if (
      workspace.activeFilePath &&
      res.fullPath.toLowerCase() === workspace.activeFilePath.toLowerCase()
    ) {
      clearAutosave()
      workspace.draft = res.content
      workspace.savedContent = res.content
      clearAutosave() // 赋值后再清一次，确保 watch 不会遗留任何待执行自动保存
      return true
    }
    return false
  } catch {
    return false
  }
}

async function promptExternalConflict(): Promise<void> {
  if (externalConflictOpen) return
  clearAutosave()
  externalConflictOpen = true
  try {
    const choice = await askExternalConflict()
    if (!workspace.activeFilePath) {
      externalConflictPending = false
      return
    }
    if (choice === 'use-external') {
      externalConflictPending = false
      const ok = await reloadCurrentNoteFromDisk(workspace.activeFilePath)
      if (ok) workspace.errorText = ''
    } else if (choice === 'keep-mine') {
      externalConflictPending = false
      await saveActiveNote()
    } else {
      // dismiss（Esc/点遮罩）：保留草稿但不自动写盘，等用户手动 Ctrl+S 明确决定
      externalConflictPending = true
      clearAutosave()
      workspace.errorText =
        '外部修改冲突暂未处理：已保留你的草稿并暂停自动保存（可按 Ctrl+S 用草稿覆盖保存）'
    }
  } finally {
    externalConflictOpen = false
  }
}

async function handleExternalVaultEvent(ev: ExternalVaultEvent): Promise<void> {
  if (!workspace.rootPath) return

  if (ev.type === 'tree-changed') {
    const seq = ++treePullSeq
    try {
      const state = await window.api.getCurrentVault()
      if (seq === treePullSeq && state.rootPath) {
        applyVaultState(state, false) // 保留用户当前的展开/收起状态
      }
    } catch {
      // 目录暂时不可读时静默忽略，下次事件再重试
    }
    return
  }

  if (!workspace.activeFilePath) return
  const isCurrentNote = ev.fullPath.toLowerCase() === workspace.activeFilePath.toLowerCase()
  if (!isCurrentNote) return

  if (ev.type === 'note-removed') {
    // 外部删除/移走了当前打开笔记：停自动保存、清编辑器（若冲突弹窗开着也关掉），防写回复活
    clearAutosave()
    externalConflictPending = false
    if (externalConflictOpen) resolveDialog(null)
    workspace.activeFilePath = null
    workspace.draft = ''
    workspace.savedContent = ''
    workspace.selectedItemPath = null
    workspace.errorText = '当前打开的笔记已在外部被删除或移动（已停止自动保存保护）'
    return
  }

  // note-changed：若正在弹冲突窗，用户做选择时会读最新磁盘内容，无需叠弹窗
  if (externalConflictOpen) return

  const isDirty = workspace.draft !== workspace.savedContent
  if (!externalConflictPending && !isDirty) {
    // 草稿干净：静默同步磁盘最新正文（写回后 draft===savedContent 不触发自动保存）
    const ok = await reloadCurrentNoteFromDisk(ev.fullPath)
    if (ok) return
    // 若读取途中文件又被删了，交给下一次 note-removed；若用户刚好敲了字导致没同步，则转入冲突询问
    if (workspace.activeFilePath && workspace.draft !== workspace.savedContent) {
      await promptExternalConflict()
    }
    return
  }

  // 本地有未保存草稿（或已有待决冲突又发生外部变动）→ 弹冲突询问，绝不静默覆盖
  await promptExternalConflict()
}

export function initExternalFileSync(): void {
  if (externalUnsubscribe) return
  externalUnsubscribe = window.api.onVaultExternalEvent((ev) => {
    void handleExternalVaultEvent(ev)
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

/**
 * 一键打开或新建「今日日记」（YYYY-MM-DD.md，默认建在仓库根目录）。
 * 已存在则直接打开绝不覆盖；未保存草稿先保存（失败则恢复自动保存并中止）。
 */
export async function openTodayNoteAction(): Promise<void> {
  if (!workspace.rootPath) {
    workspace.errorText = '请先打开一个仓库再打开今日日记'
    return
  }
  clearAutosave()
  if (workspace.activeFilePath && workspace.draft !== workspace.savedContent) {
    await saveActiveNote()
    if (workspace.draft !== workspace.savedContent) {
      workspace.errorText = '当前笔记尚未保存成功，已取消打开今日日记'
      scheduleAutosave()
      return
    }
  }

  const root = workspace.rootPath
  // 每次点击实时取本地日期（不能用 UTC toISOString，防早上 0~8 点算成昨天）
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
      // 已存在（后端 wx 独占保证未覆盖）：用 '/' 拼接路径调 openNoteAction，后端 resolve 规范化后存盘与高亮均一致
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

export async function pasteClipboardAction(targetItemPath: string | null): Promise<void> {
  workspace.errorText = ''
  try {
    const res = await window.api.pasteClipboardFiles(targetItemPath)
    applyVaultState(res.state, false) // 保留当前展开折叠状态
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

/** 判断 fullPath 是否等于 basePath 或位于 basePath 目录内部（用分隔符防误匹配兄弟目录前缀） */
function isSameOrInside(basePath: string, fullPath: string | null): boolean {
  if (!fullPath) return false
  const b = basePath.toLowerCase().replace(/[\\/]+$/, '')
  const f = fullPath.toLowerCase().replace(/[\\/]+$/, '')
  return f === b || f.startsWith(b + '\\') || f.startsWith(b + '/')
}

function replacePathPrefix(oldPrefix: string, newPrefix: string, fullPath: string): string {
  const normOld = oldPrefix.toLowerCase().replace(/[\\/]+$/, '')
  const normFull = fullPath.toLowerCase()
  if (normFull === normOld) return newPrefix
  return newPrefix + fullPath.slice(oldPrefix.replace(/[\\/]+$/, '').length)
}

export async function renameSelectedAction(): Promise<void> {
  const target = workspace.selectedItemPath
  if (!target || target === workspace.rootPath) return
  const baseName = target.split(/[\\/]/).pop() ?? ''
  const name = await askInput('重命名', baseName, '输入新名称')
  if (name === null || name === baseName) return

  workspace.errorText = ''
  try {
    const affectsActive = isSameOrInside(target, workspace.activeFilePath)
    if (affectsActive) {
      clearAutosave()
      await saveActiveNote()
      if (workspace.activeFilePath && workspace.draft !== workspace.savedContent) {
        workspace.errorText = '当前笔记尚未保存成功，已取消重命名'
        return
      }
    }
    const res = await window.api.renameEntry(target, name)
    const newPath = res.targetPath
    applyVaultState(res.state)

    if (newPath) {
      if (workspace.activeFilePath && isSameOrInside(target, workspace.activeFilePath)) {
        workspace.activeFilePath = replacePathPrefix(target, newPath, workspace.activeFilePath)
      }
      if (workspace.selectedItemPath && isSameOrInside(target, workspace.selectedItemPath)) {
        workspace.selectedItemPath = replacePathPrefix(target, newPath, workspace.selectedItemPath)
      }
      workspace.recentPaths = workspace.recentPaths.map((p) =>
        isSameOrInside(target, p) ? replacePathPrefix(target, newPath, p) : p
      )
      workspace.expandedPaths = workspace.expandedPaths.map((p) =>
        isSameOrInside(target, p) ? replacePathPrefix(target, newPath, p) : p
      )
    }
  } catch (e) {
    workspace.errorText = '重命名失败：' + errMsg(e)
  }
}

export async function deleteSelectedAction(): Promise<void> {
  const target = workspace.selectedItemPath
  if (!target || target === workspace.rootPath) return
  const baseName = target.split(/[\\/]/).pop() ?? ''
  const ok = await askConfirm(
    '移入回收站',
    `确定把「${baseName}」移入 Windows 系统回收站吗？\n（可在电脑回收站中还原）`
  )
  if (!ok) return

  const deletesActive = isSameOrInside(target, workspace.activeFilePath)

  // 关键：删除前先停掉自动保存定时器，防删完自动保存把文件写回来
  if (deletesActive) clearAutosave()
  workspace.errorText = ''

  try {
    const state = await window.api.deleteEntry(target)
    if (deletesActive) clearActiveNoteState()
    workspace.recentPaths = workspace.recentPaths.filter((p) => !isSameOrInside(target, p))
    applyVaultState(state)
    if (workspace.selectedItemPath && isSameOrInside(target, workspace.selectedItemPath)) {
      workspace.selectedItemPath = null
    }
  } catch (e) {
    workspace.errorText = '删除失败：' + errMsg(e)
    // 如果删除失败但用户笔记还在编辑器里，恢复自动保存保护
    if (deletesActive && workspace.activeFilePath && workspace.draft !== workspace.savedContent) {
      scheduleAutosave()
    }
  }
}
