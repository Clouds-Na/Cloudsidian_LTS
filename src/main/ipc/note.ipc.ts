// 控制层：IPC 入参类型检查、调用业务层；删除所需的系统回收站 shell.trashItem 也在这里调用
import { ipcMain, shell, clipboard } from 'electron'
import { NOTE_IPC } from '../../shared/vault'
import type { VaultMutationResult, VaultState } from '../../shared/vault'
import { getCurrentVaultState } from '../services/vaultService'
import { searchInCurrentVault } from '../services/searchService'
import { markSelfWrittenInWatcher } from '../services/watchService'
import {
  copyFileToSystemClipboardInVault,
  createFolderInVault,
  createNoteInVault,
  getCopyablePathInVault,
  hasFilesInSystemClipboard,
  pasteFilesFromSystemClipboard,
  readNoteInVault,
  renameEntryInVault,
  saveNoteInVault,
  validateDeleteTarget,
  validateRevealTargetInVault
} from '../services/noteService'

function assertString(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string') throw new Error(`${label} 参数必须是字符串`)
}

export function registerNoteIpc(): void {
  ipcMain.handle(NOTE_IPC.read, async (_event, fullPath: unknown) => {
    assertString(fullPath, 'fullPath')
    return readNoteInVault(fullPath)
  })

  ipcMain.handle(NOTE_IPC.save, async (_event, fullPath: unknown, content: unknown) => {
    assertString(fullPath, 'fullPath')
    assertString(content, 'content')
    return saveNoteInVault(fullPath, content)
  })

  ipcMain.handle(NOTE_IPC.createNote, async (_event, dirPath: unknown, name: unknown) => {
    assertString(dirPath, 'dirPath')
    assertString(name, 'name')
    const targetPath = await createNoteInVault(dirPath, name)
    const state = await getCurrentVaultState()
    const result: VaultMutationResult = { state, targetPath }
    return result
  })

  ipcMain.handle(NOTE_IPC.createFolder, async (_event, dirPath: unknown, name: unknown) => {
    assertString(dirPath, 'dirPath')
    assertString(name, 'name')
    const targetPath = await createFolderInVault(dirPath, name)
    const state = await getCurrentVaultState()
    const result: VaultMutationResult = { state, targetPath }
    return result
  })

  ipcMain.handle(NOTE_IPC.rename, async (_event, targetPath: unknown, newName: unknown) => {
    assertString(targetPath, 'targetPath')
    assertString(newName, 'newName')
    const newPath = await renameEntryInVault(targetPath, newName)
    const state = await getCurrentVaultState()
    const result: VaultMutationResult = { state, targetPath: newPath }
    return result
  })

  ipcMain.handle(NOTE_IPC.delete, async (_event, targetPath: unknown): Promise<VaultState> => {
    assertString(targetPath, 'targetPath')
    const validPath = await validateDeleteTarget(targetPath)
    // 登记本软件主动删除，防监听器把回收站操作当成外部删除重复处理
    markSelfWrittenInWatcher(validPath)
    // 移入 Windows 系统回收站（可还原），绝不使用 fs.unlink 永久删除
    await shell.trashItem(validPath)
    return getCurrentVaultState()
  })

  ipcMain.handle(NOTE_IPC.copyFile, async (_event, fullPath: unknown): Promise<string> => {
    assertString(fullPath, 'fullPath')
    return copyFileToSystemClipboardInVault(fullPath)
  })

  ipcMain.handle(NOTE_IPC.pasteFiles, async (_event, targetPath: unknown) => {
    if (targetPath !== null && typeof targetPath !== 'string') {
      throw new Error('targetPath 参数必须是字符串或 null')
    }
    return pasteFilesFromSystemClipboard(targetPath)
  })

  ipcMain.handle(NOTE_IPC.hasClipboardFiles, async (): Promise<boolean> => {
    return hasFilesInSystemClipboard()
  })

  // 系统 shell 能力统一放控制层调用：先由业务层校验路径在仓库内且存在
  ipcMain.handle(NOTE_IPC.revealInExplorer, async (_event, fullPath: unknown): Promise<void> => {
    assertString(fullPath, 'fullPath')
    const { fullPath: target, isDirectory: targetIsDir } =
      await validateRevealTargetInVault(fullPath)
    if (targetIsDir) {
      const errText = await shell.openPath(target)
      if (errText) throw new Error('打开文件夹失败：' + errText)
    } else {
      shell.showItemInFolder(target)
    }
  })

  // F-31：复制完整绝对路径到系统剪贴板纯文本（业务层先校验在仓库内且存在）
  // 注意：Electron 44 起 clipboard.writeText 返回 Promise，必须 await 成功后再让前端弹 toast
  ipcMain.handle(NOTE_IPC.copyPath, async (_event, fullPath: unknown): Promise<string> => {
    assertString(fullPath, 'fullPath')
    const target = await getCopyablePathInVault(fullPath)
    await clipboard.writeText(target)
    return target
  })

  // F-42：复制代码块纯代码正文到系统剪贴板（纯文本非文件路径，不走仓库路径校验；仅做类型与长度上限保护）
  const maxCopyCodeTextLength = 2 * 1024 * 1024
  ipcMain.handle(NOTE_IPC.copyCodeText, async (_event, codeText: unknown): Promise<void> => {
    assertString(codeText, 'codeText')
    if (codeText.length > maxCopyCodeTextLength) {
      throw new Error('代码文本超过单次复制上限（2MB）')
    }
    await clipboard.writeText(codeText)
  })

  // F-09：全局正文与文件名搜索（纯读盘，不写任何文件）
  ipcMain.handle(
    NOTE_IPC.searchInVault,
    async (_event, query: unknown, caseSensitive?: unknown) => {
      return searchInCurrentVault(query, caseSensitive)
    }
  )
}
