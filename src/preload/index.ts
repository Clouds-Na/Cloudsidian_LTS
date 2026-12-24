import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { NOTE_IPC, VAULT_IPC } from '../shared/vault'
import type {
  NoteContentResult,
  SaveNoteResult,
  VaultApi,
  VaultMutationResult,
  VaultSelectResult,
  VaultState
} from '../shared/vault'

// 白名单方法：只转发固定 IPC 频道，不把原始 ipcRenderer 暴露给网页
const api: VaultApi = {
  selectVault: (): Promise<VaultSelectResult> => ipcRenderer.invoke(VAULT_IPC.select),
  getCurrentVault: (): Promise<VaultState> => ipcRenderer.invoke(VAULT_IPC.getCurrent),
  readNote: (fullPath: string): Promise<NoteContentResult> =>
    ipcRenderer.invoke(NOTE_IPC.read, fullPath),
  saveNote: (fullPath: string, content: string): Promise<SaveNoteResult> =>
    ipcRenderer.invoke(NOTE_IPC.save, fullPath, content),
  createNote: (dirPath: string, name: string): Promise<VaultMutationResult> =>
    ipcRenderer.invoke(NOTE_IPC.createNote, dirPath, name),
  createFolder: (dirPath: string, name: string): Promise<VaultMutationResult> =>
    ipcRenderer.invoke(NOTE_IPC.createFolder, dirPath, name),
  renameEntry: (targetPath: string, newName: string): Promise<VaultMutationResult> =>
    ipcRenderer.invoke(NOTE_IPC.rename, targetPath, newName),
  deleteEntry: (targetPath: string): Promise<VaultState> =>
    ipcRenderer.invoke(NOTE_IPC.delete, targetPath)
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
