// 界面层核心 · vaultFlow（两段式切仓库与文件管理跨域编排流程，F-80-2）
import { dailyNoteFileName } from '../../dailyNote'
import { isSameOrInside, isSamePath, replacePathPrefixSafe } from '../../tabRules'
import { errMsg } from '../errors'
import { openNoteAction, removeTabsWithoutSaving, openRequestGuard } from './tabFlow'
import { resetGlobalSearchForVaultSwitch } from '../stores/searchStore'
import {
  editorStateCache,
  getActiveTab,
  clearTabAutosave,
  clearAllTabAutosaves,
  scheduleTabAutosave,
  saveTab,
  setActiveTabInternal,
  tabsState
} from '../stores/tabsStore'
import { showToast, askInput, askConfirm, uiState } from '../stores/uiStore'
import {
  applyVaultState,
  expandParentsOf,
  resolveCreateDir,
  vaultState,
  treePullGuard
} from '../stores/vaultStore'

export async function chooseVaultAction(): Promise<void> {
  if (vaultState.switchingVault) return
  vaultState.switchingVault = true
  uiState.errorText = ''
  try {
    // 前置拦截：有按 Esc 暂缓的外部冲突标签时，在弹系统选目录框之前就拦住，不让用户白选一次路径
    const conflictedTab = tabsState.tabs.find((t) => t.conflictPaused)
    if (conflictedTab) {
      const fileName = conflictedTab.fullPath.split(/[\\/]/).pop() ?? conflictedTab.fullPath
      uiState.errorText = `「${fileName}」存在未处理的外部修改冲突（自动保存已暂缓），请先切到该标签处理冲突（按 Ctrl+S 保留草稿，或重新触发冲突选择版本）后再切换仓库`
      return
    }

    const pickedDir = await window.api.pickVaultDirectory()
    if (!pickedDir) return // 用户在系统选目录框点取消：前后端都完全不动

    if (vaultState.rootPath && isSamePath(pickedDir, vaultState.rootPath)) {
      showToast('当前已经打开该仓库，无需切换')
      return
    }

    // 保存所有打开标签的未保存草稿（此刻后端 currentRootPath 仍是旧仓库，写入 A 的文件完全合法）
    const allTabs = [...tabsState.tabs]
    for (const t of allTabs) {
      if (!tabsState.tabs.includes(t)) continue
      if (t.draft !== t.savedContent || t.saving) await saveTab(t, true)
    }
    // 统一复查：含保存失败、或保存途中用户又敲了新字导致 draft 仍不等于 savedContent 的情况
    const failed = tabsState.tabs.find((t) => t.draft !== t.savedContent)
    if (failed) {
      uiState.errorText = `有打开的标签（${failed.fullPath.split(/[\\/]/).pop()}）尚未保存成功，已取消切换仓库（仍在当前仓库）`
      for (const t of tabsState.tabs) scheduleTabAutosave(t)
      return
    }

    // 旧仓库已全部干净，正式通知后端切换仓库并重启文件监听
    const nextState = await window.api.switchVault(pickedDir)

    // 丢弃切换途中旧仓库尚未返回的读笔记 / 拉文件树异步响应，防旧数据串入新仓库
    openRequestGuard.seq++
    treePullGuard.seq++
    clearAllTabAutosaves()
    editorStateCache.clear()
    tabsState.tabs.splice(0, tabsState.tabs.length)
    setActiveTabInternal(null)
    applyVaultState(nextState, true)
    resetGlobalSearchForVaultSwitch()
  } catch (e) {
    uiState.errorText = '切换仓库失败：' + errMsg(e)
  } finally {
    vaultState.switchingVault = false
  }
}

export async function createNoteAction(): Promise<void> {
  const dir = resolveCreateDir()
  if (!dir) {
    uiState.errorText = '请先打开一个仓库再新建笔记'
    return
  }
  const name = await askInput(
    '新建笔记',
    '未命名',
    '将在所选目录下创建 .md 笔记（可省略 .md 后缀）'
  )
  if (name === null) return
  uiState.errorText = ''
  try {
    const res = await window.api.createNote(dir, name)
    applyVaultState(res.state)
    if (res.targetPath) {
      expandParentsOf(res.targetPath)
      await openNoteAction(res.targetPath)
    }
  } catch (e) {
    uiState.errorText = errMsg(e)
  }
}

export async function createFolderAction(): Promise<void> {
  const dir = resolveCreateDir()
  if (!dir) {
    uiState.errorText = '请先打开一个仓库再新建文件夹'
    return
  }
  const name = await askInput('新建文件夹', '新文件夹')
  if (name === null) return
  uiState.errorText = ''
  try {
    const res = await window.api.createFolder(dir, name)
    applyVaultState(res.state)
    if (res.targetPath) {
      const next = new Set(vaultState.expandedPaths)
      next.add(res.targetPath)
      vaultState.expandedPaths = Array.from(next)
    }
  } catch (e) {
    uiState.errorText = errMsg(e)
  }
}

export async function openTodayNoteAction(): Promise<void> {
  if (!vaultState.rootPath) {
    uiState.errorText = '请先打开一个仓库再打开今日日记'
    return
  }
  const root = vaultState.rootPath
  const fileName = dailyNoteFileName(new Date())
  const baseName = fileName.replace(/\.md$/i, '')
  uiState.errorText = ''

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
      uiState.errorText = '打开今日日记失败：' + msg
    }
  }
}

export async function copyFileAction(fullPath: string): Promise<void> {
  uiState.errorText = ''
  try {
    const name = await window.api.copyNoteFile(fullPath)
    showToast(`已复制文件「${name}」到系统剪贴板（可在本软件其他目录粘贴，或在资源管理器 Ctrl+V）`)
  } catch (e) {
    uiState.errorText = '复制文件失败：' + errMsg(e)
  }
}

export async function copyPathAction(fullPath: string): Promise<void> {
  uiState.errorText = ''
  try {
    const copiedPath = await window.api.copyPath(fullPath)
    showToast('已复制路径：' + copiedPath)
  } catch (e) {
    uiState.errorText = '复制路径失败：' + errMsg(e)
  }
}

export async function pasteClipboardAction(targetItemPath: string | null): Promise<void> {
  uiState.errorText = ''
  try {
    const res = await window.api.pasteClipboardFiles(targetItemPath)
    applyVaultState(res.state, false)
    showToast(res.message)
  } catch (e) {
    const msg = errMsg(e)
    if (msg.includes('剪贴板里没有')) showToast(msg)
    else uiState.errorText = '粘贴失败：' + msg
  }
}

export async function revealInExplorerAction(fullPath: string): Promise<void> {
  uiState.errorText = ''
  try {
    await window.api.revealInExplorer(fullPath)
  } catch (e) {
    uiState.errorText = '在文件资源管理器中显示失败：' + errMsg(e)
  }
}

export async function renameSelectedAction(): Promise<void> {
  const target = vaultState.selectedItemPath
  if (!target || isSamePath(target, vaultState.rootPath)) return
  const baseName = target.split(/[\\/]/).pop() ?? ''
  const name = await askInput('重命名', baseName, '输入新名称')
  if (name === null || name === baseName) return

  uiState.errorText = ''
  try {
    // 重命名会影响的所有已打开标签（含该文件夹下所有子笔记标签）：先保存各自未保存草稿
    const affectedTabs = tabsState.tabs.filter((t) => isSameOrInside(target, t.fullPath))
    for (const t of affectedTabs) {
      if (t.draft !== t.savedContent || t.saving) await saveTab(t, true)
    }
    const dirtyOne = affectedTabs.find(
      (t) => tabsState.tabs.includes(t) && t.draft !== t.savedContent
    )
    if (dirtyOne) {
      uiState.errorText = '相关标签笔记尚未保存成功，已取消重命名'
      return
    }

    const res = await window.api.renameEntry(target, name)
    const newPath = res.targetPath
    applyVaultState(res.state)

    if (newPath) {
      // 逐标签改 fullPath：NoteTab 对象引用与 id 不变，编辑器撤销栈、光标、草稿原样保留
      for (const t of tabsState.tabs) {
        if (isSameOrInside(target, t.fullPath)) {
          const oldFull = t.fullPath
          clearTabAutosave(oldFull)
          t.fullPath = replacePathPrefixSafe(target, newPath, t.fullPath)
          if (t.draft !== t.savedContent) scheduleTabAutosave(t)
        }
      }
      const activeNow = getActiveTab()
      tabsState.activeFilePath = activeNow ? activeNow.fullPath : null
      if (vaultState.selectedItemPath && isSameOrInside(target, vaultState.selectedItemPath)) {
        vaultState.selectedItemPath = replacePathPrefixSafe(
          target,
          newPath,
          vaultState.selectedItemPath
        )
      }
      vaultState.recentPaths = vaultState.recentPaths.map((p) =>
        isSameOrInside(target, p) ? replacePathPrefixSafe(target, newPath, p) : p
      )
      vaultState.expandedPaths = vaultState.expandedPaths.map((p) =>
        isSameOrInside(target, p) ? replacePathPrefixSafe(target, newPath, p) : p
      )
      void window.api.rememberLastNote(activeNow ? activeNow.fullPath : null).catch(() => undefined)
    }
  } catch (e) {
    uiState.errorText = '重命名失败：' + errMsg(e)
  }
}

export async function deleteSelectedAction(): Promise<void> {
  const target = vaultState.selectedItemPath
  if (!target || isSamePath(target, vaultState.rootPath)) return
  const baseName = target.split(/[\\/]/).pop() ?? ''
  const ok = await askConfirm(
    '移入回收站',
    `确定把「${baseName}」移入 Windows 系统回收站吗？\n（可在电脑回收站中还原）`
  )
  if (!ok) return

  // 关键：先停掉所有受影响标签的自动保存定时器，防删完后写回复活
  for (const t of tabsState.tabs) {
    if (isSameOrInside(target, t.fullPath)) clearTabAutosave(t.fullPath)
  }
  uiState.errorText = ''

  try {
    const state = await window.api.deleteEntry(target)
    removeTabsWithoutSaving((t) => isSameOrInside(target, t.fullPath))
    vaultState.recentPaths = vaultState.recentPaths.filter((p) => !isSameOrInside(target, p))
    applyVaultState(state)
    if (vaultState.selectedItemPath && isSameOrInside(target, vaultState.selectedItemPath)) {
      vaultState.selectedItemPath = tabsState.activeFilePath
    }
  } catch (e) {
    uiState.errorText = '删除失败：' + errMsg(e)
    // 删除失败但标签还在：恢复自动保存定时器
    for (const t of tabsState.tabs) {
      if (isSameOrInside(target, t.fullPath)) scheduleTabAutosave(t)
    }
  }
}
