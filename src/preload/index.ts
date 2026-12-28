import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { NOTE_IPC, VAULT_IPC, VAULT_WATCH_CHANNEL } from '../shared/vault'
import { WINDOW_IPC } from '../shared/window'
import { APPEARANCE_IPC } from '../shared/appearance'
import type { AppearanceFolderKind } from '../shared/appearance'
import type { AppSettings } from '../shared/settings'
import type { SearchInVaultResult } from '../shared/search'
import type {
  ExternalVaultEvent,
  NoteContentResult,
  PasteClipboardResult,
  SaveNoteResult,
  VaultApi,
  VaultMutationResult,
  VaultState
} from '../shared/vault'

// 白名单方法：只转发固定 IPC 频道，不把原始 ipcRenderer 暴露给网页
const api: VaultApi = {
  pickVaultDirectory: (): Promise<string | null> => ipcRenderer.invoke(VAULT_IPC.pickDirectory),
  switchVault: (dirPath: string): Promise<VaultState> =>
    ipcRenderer.invoke(VAULT_IPC.switchTo, dirPath),
  getCurrentVault: (): Promise<VaultState> => ipcRenderer.invoke(VAULT_IPC.getCurrent),
  rememberLastNote: (fullPath: string | null): Promise<void> =>
    ipcRenderer.invoke(VAULT_IPC.rememberNote, fullPath),
  saveSidebarWidth: (width: number): Promise<number> =>
    ipcRenderer.invoke(VAULT_IPC.saveSidebarWidth, width),
  saveSidebarCollapsed: (collapsed: boolean): Promise<boolean> =>
    ipcRenderer.invoke(VAULT_IPC.saveSidebarCollapsed, collapsed),
  saveSettings: (patch: Partial<AppSettings>): Promise<AppSettings> =>
    ipcRenderer.invoke(VAULT_IPC.saveSettings, patch),
  getAppearanceAssets: () => ipcRenderer.invoke(APPEARANCE_IPC.getAssets),
  importExternalTheme: () => ipcRenderer.invoke(APPEARANCE_IPC.importTheme),
  removeExternalTheme: (fileName: string) =>
    ipcRenderer.invoke(APPEARANCE_IPC.removeTheme, fileName),
  openAppearanceFolder: (kind: AppearanceFolderKind) =>
    ipcRenderer.invoke(APPEARANCE_IPC.openFolder, kind),
  onVaultExternalEvent: (callback: (event: ExternalVaultEvent) => void): (() => void) => {
    const listener = (_event: unknown, data: ExternalVaultEvent): void => {
      callback(data)
    }
    ipcRenderer.on(VAULT_WATCH_CHANNEL, listener)
    return () => {
      ipcRenderer.removeListener(VAULT_WATCH_CHANNEL, listener)
    }
  },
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
    ipcRenderer.invoke(NOTE_IPC.delete, targetPath),
  copyNoteFile: (fullPath: string): Promise<string> =>
    ipcRenderer.invoke(NOTE_IPC.copyFile, fullPath),
  pasteClipboardFiles: (targetItemPath: string | null): Promise<PasteClipboardResult> =>
    ipcRenderer.invoke(NOTE_IPC.pasteFiles, targetItemPath),
  hasClipboardFiles: (): Promise<boolean> => ipcRenderer.invoke(NOTE_IPC.hasClipboardFiles),
  revealInExplorer: (fullPath: string): Promise<void> =>
    ipcRenderer.invoke(NOTE_IPC.revealInExplorer, fullPath),
  copyPath: (fullPath: string): Promise<string> => ipcRenderer.invoke(NOTE_IPC.copyPath, fullPath),
  copyCodeText: (text: string): Promise<void> => ipcRenderer.invoke(NOTE_IPC.copyCodeText, text),
  searchInVault: (query: string, caseSensitive = false): Promise<SearchInVaultResult> =>
    ipcRenderer.invoke(NOTE_IPC.searchInVault, query, caseSensitive),
  minimizeWindow: (): Promise<void> => ipcRenderer.invoke(WINDOW_IPC.minimize),
  toggleMaximizeWindow: (): Promise<void> => ipcRenderer.invoke(WINDOW_IPC.toggleMaximize),
  closeWindow: (): Promise<void> => ipcRenderer.invoke(WINDOW_IPC.close),
  isWindowMaximized: (): Promise<boolean> => ipcRenderer.invoke(WINDOW_IPC.isMaximized),
  onWindowMaximizeChanged: (callback: (isMaximized: boolean) => void): (() => void) => {
    const listener = (_event: unknown, isMaximized: boolean): void => {
      callback(Boolean(isMaximized))
    }
    ipcRenderer.on(WINDOW_IPC.maximizeChanged, listener)
    return () => {
      ipcRenderer.removeListener(WINDOW_IPC.maximizeChanged, listener)
    }
  }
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
