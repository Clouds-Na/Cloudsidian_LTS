// 界面层共享状态模块：用 Vue 自带 reactive 实现轻量共享（V1.0.0 不装 Pinia）
// 只负责界面状态与调 window.api，不 import 任何 Node / fs
import { reactive, watch } from 'vue'
import type { VaultNode, VaultState } from '../../shared/vault'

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
  expandedPaths: [] as string[]
})

// 自建的输入 / 确认弹窗状态（Electron 不支持 window.prompt，不能用原生 prompt）
export const dialogState = reactive({
  visible: false,
  mode: 'input' as 'input' | 'confirm',
  title: '',
  message: '',
  defaultValue: '',
  confirmText: '确定',
  resolver: null as ((value: string | null) => void) | null
})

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
    applyVaultState(await window.api.getCurrentVault(), true)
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

function clearActiveNoteState(): void {
  clearAutosave()
  workspace.activeFilePath = null
  workspace.draft = ''
  workspace.savedContent = ''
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
  } catch (e) {
    if (reqId === openRequestSeq) workspace.errorText = '读取笔记失败：' + errMsg(e)
  } finally {
    if (reqId === openRequestSeq) workspace.loadingNote = false
  }
}

export async function saveActiveNote(): Promise<void> {
  if (!workspace.activeFilePath) return
  clearAutosave()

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
    dialogState.visible = true
    dialogState.resolver = (v) => resolve(v !== null)
  })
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
