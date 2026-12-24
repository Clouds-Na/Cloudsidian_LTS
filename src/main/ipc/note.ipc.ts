// 控制层：IPC 入参类型检查、调用业务层；删除所需的系统回收站 shell.trashItem 也在这里调用
import { ipcMain, shell } from 'electron'
import { NOTE_IPC } from '../../shared/vault'
import type { VaultMutationResult, VaultState } from '../../shared/vault'
import { getCurrentVaultState } from '../services/vaultService'
import {
  createFolderInVault,
  createNoteInVault,
  readNoteInVault,
  renameEntryInVault,
  saveNoteInVault,
  validateDeleteTarget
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
    // 移入 Windows 系统回收站（可还原），绝不使用 fs.unlink 永久删除
    await shell.trashItem(validPath)
    return getCurrentVaultState()
  })
}
