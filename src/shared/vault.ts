// 共享契约层：只放纯类型与字符串常量，禁止 import Node / Electron 运行时模块
import type { AppSettings } from './settings'
import type { SearchInVaultResult } from './search'
import type { WindowControlApi } from './window'
import type {
  AppearanceAssetsSnapshot,
  AppearanceFolderKind,
  ImportThemeResult
} from './appearance'

export const VAULT_IPC = {
  pickDirectory: 'vault:pickDirectory',
  switchTo: 'vault:switchTo',
  getCurrent: 'vault:getCurrent',
  rememberNote: 'vault:rememberNote',
  saveSidebarWidth: 'vault:saveSidebarWidth',
  saveSidebarCollapsed: 'vault:saveSidebarCollapsed',
  saveSettings: 'vault:saveSettings'
} as const

export const VAULT_WATCH_CHANNEL = 'vault:external-event'

/** 主进程主动推送给界面的外部文件事件 */
export type ExternalVaultEvent =
  | { type: 'tree-changed' }
  | { type: 'note-changed'; fullPath: string }
  | { type: 'note-removed'; fullPath: string }

export const NOTE_IPC = {
  read: 'note:read',
  save: 'note:save',
  createNote: 'note:createNote',
  createFolder: 'note:createFolder',
  rename: 'note:rename',
  delete: 'note:delete',
  copyFile: 'note:copyFile',
  pasteFiles: 'note:pasteFiles',
  hasClipboardFiles: 'note:hasClipboardFiles',
  revealInExplorer: 'note:revealInExplorer',
  copyPath: 'note:copyPath',
  copyCodeText: 'note:copyCodeText',
  searchInVault: 'note:searchInVault'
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
  /** 上次打开的笔记路径（仅供启动恢复读取；已校验存在且在仓库内，否则为 null） */
  lastNotePath?: string | null
  /** 已持久化的左侧栏宽度（合法像素值） */
  sidebarWidth?: number
  /** 已持久化的左侧栏收起状态（F-79，默认 false 展开） */
  sidebarCollapsed?: boolean
  /** 已校验规范化的应用设置（当前共 12 项，见 shared/settings.ts） */
  settings: AppSettings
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

export interface PasteClipboardResult {
  state: VaultState
  pastedCount: number
  renamedCount: number
  skippedCount: number
  message: string
}

/** window.api 的类型契约：preload 实现和渲染端 Window 声明共用这一份 */
export interface VaultApi extends WindowControlApi {
  /** 两段式第一步：仅弹出系统选目录框返回选中路径（取消返回 null），不修改当前仓库状态 */
  pickVaultDirectory: () => Promise<string | null>
  /** 两段式第二步：确认旧仓库草稿已保存后，正式切换当前仓库并返回新仓库状态 */
  switchVault: (dirPath: string) => Promise<VaultState>
  getCurrentVault: () => Promise<VaultState>
  rememberLastNote: (fullPath: string | null) => Promise<void>
  saveSidebarWidth: (width: number) => Promise<number>
  saveSidebarCollapsed: (collapsed: boolean) => Promise<boolean>
  /** 合并保存设置 patch 并返回规范化后的完整最新设置 */
  saveSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>
  /** F-60：扫描 userData/themes 与 userData/snippets 资产快照 */
  getAppearanceAssets: () => Promise<AppearanceAssetsSnapshot>
  /** F-60：弹出系统文件框选择本地 .css 复制导入主题目录（取消返回 canceled:true） */
  importExternalTheme: () => Promise<ImportThemeResult>
  /** F-60：把指定外部主题 .css 移入系统回收站并返回最新资产快照 */
  removeExternalTheme: (fileName: string) => Promise<AppearanceAssetsSnapshot>
  /** F-60：在系统资源管理器中打开主题或片段目录（白名单枚举） */
  openAppearanceFolder: (kind: AppearanceFolderKind) => Promise<void>
  onVaultExternalEvent: (callback: (event: ExternalVaultEvent) => void) => () => void
  readNote: (fullPath: string) => Promise<NoteContentResult>
  saveNote: (fullPath: string, content: string) => Promise<SaveNoteResult>
  createNote: (dirPath: string, name: string) => Promise<VaultMutationResult>
  createFolder: (dirPath: string, name: string) => Promise<VaultMutationResult>
  renameEntry: (targetPath: string, newName: string) => Promise<VaultMutationResult>
  deleteEntry: (targetPath: string) => Promise<VaultState>
  copyNoteFile: (fullPath: string) => Promise<string>
  pasteClipboardFiles: (targetItemPath: string | null) => Promise<PasteClipboardResult>
  hasClipboardFiles: () => Promise<boolean>
  revealInExplorer: (fullPath: string) => Promise<void>
  /** F-31：把仓库内文件/文件夹完整绝对路径写入系统剪贴板纯文本，返回写入的路径 */
  copyPath: (fullPath: string) => Promise<string>
  /** F-42：把代码块纯代码正文（字符串）写入系统剪贴板纯文本 */
  copyCodeText: (text: string) => Promise<void>
  /** F-09：在当前仓库内全局搜索 .md 正文与文件名 */
  searchInVault: (query: string, caseSensitive?: boolean) => Promise<SearchInVaultResult>
}
