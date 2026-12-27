// 界面层核心 · externalSyncFlow（外部文件变动同步与三态冲突编排流程，F-80-2）
import type { ExternalVaultEvent } from '../../../../shared/vault'
import { isSameOrInside, isSamePath } from '../../tabRules'
import { removeTabsWithoutSaving } from './tabFlow'
import { notifyExternalChangeForGlobalSearch } from '../stores/searchStore'
import {
  editorStateCache,
  getActiveTab,
  findTabByPath,
  clearTabAutosave,
  saveTab
} from '../stores/tabsStore'
import type { NoteTab } from '../stores/tabsStore'
import { showToast, dialogState, uiState } from '../stores/uiStore'
import { applyVaultState, vaultState, treePullGuard } from '../stores/vaultStore'

let externalUnsubscribe: (() => void) | null = null

let conflictChain: Promise<void> = Promise.resolve()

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
      if (ok && getActiveTab()?.id === live.id) uiState.errorText = ''
    } else if (choice === 'keep-mine') {
      live.conflictPaused = false
      await saveTab(live, true)
    } else {
      live.conflictPaused = true
      clearTabAutosave(live.fullPath)
      uiState.errorText = `「${live.fullPath.split(/[\\/]/).pop()}」外部冲突暂未处理：已保留草稿并暂停该标签自动保存（切到该标签按 Ctrl+S 可覆盖保存）`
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
  if (!vaultState.rootPath) return

  if (ev.type === 'tree-changed') {
    const seq = ++treePullGuard.seq
    try {
      const state = await window.api.getCurrentVault()
      if (seq === treePullGuard.seq && state.rootPath) {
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
