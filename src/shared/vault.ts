// 共享契约层：只放纯类型与字符串常量，禁止 import Node / Electron 运行时模块

export const VAULT_IPC = {
  select: 'vault:select',
  getCurrent: 'vault:getCurrent'
} as const

export const NOTE_IPC = {
  read: 'note:read',
  save: 'note:save',
  createNote: 'note:createNote',
  createFolder: 'note:createFolder',
  rename: 'note:rename',
  delete: 'note:delete'
} as const

/** 左侧文件树节点（文件或目录） */
export interface VaultNode {
  name: string
  fullPath: string
  isDirectory: boolean
  children?: VaultNode[]
}

/** 当前仓库整体状态（rootPath 为 null 表示未打开仓库） */
export interface VaultState {
  rootPath: string | null
  nodes: VaultNode[]
}

export interface VaultSelectResult {
  canceled: boolean
  state: VaultState
}

export interface NoteContentResult {
  fullPath: string
  content: string
}

export interface SaveNoteResult {
  fullPath: string
  savedAt: number
}

export interface VaultMutationResult {
  state: VaultState
  targetPath?: string
}

/** window.api 的类型契约：preload 实现和渲染端 Window 声明共用这一份 */
export interface VaultApi {
  selectVault: () => Promise<VaultSelectResult>
  getCurrentVault: () => Promise<VaultState>
  readNote: (fullPath: string) => Promise<NoteContentResult>
  saveNote: (fullPath: string, content: string) => Promise<SaveNoteResult>
  createNote: (dirPath: string, name: string) => Promise<VaultMutationResult>
  createFolder: (dirPath: string, name: string) => Promise<VaultMutationResult>
  renameEntry: (targetPath: string, newName: string) => Promise<VaultMutationResult>
  deleteEntry: (targetPath: string) => Promise<VaultState>
}
