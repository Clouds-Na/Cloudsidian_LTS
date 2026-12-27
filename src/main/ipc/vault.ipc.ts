// 控制层：接收渲染进程 IPC 请求，弹系统对话框、校验并调用业务层，不亲自读写文件
import { BrowserWindow, dialog, ipcMain } from 'electron'
import type { OpenDialogOptions, WebContents } from 'electron'
import { VAULT_IPC, VAULT_WATCH_CHANNEL } from '../../shared/vault'
import type { ExternalVaultEvent, VaultState } from '../../shared/vault'
import type { AppSettings } from '../../shared/settings'
import {
  getCurrentVaultState,
  openVault,
  rememberLastNote,
  rememberSidebarWidth,
  rememberSidebarCollapsed,
  saveSettingsInState
} from '../services/vaultService'
import { startWatchService } from '../services/watchService'

function restartWatchForWebContents(
  rootDir: string | null,
  senderContents: WebContents
): Promise<void> {
  return startWatchService(rootDir, (ev: ExternalVaultEvent) => {
    if (!senderContents.isDestroyed()) {
      senderContents.send(VAULT_WATCH_CHANNEL, ev)
    }
  })
}

export function registerVaultIpc(userDataDir: string): void {
  ipcMain.handle(VAULT_IPC.getCurrent, async (): Promise<VaultState> => {
    return getCurrentVaultState()
  })

  // 两段式第一段：只弹原生选目录框返回选中的路径（取消返回 null），绝不改当前仓库、配置或监听
  ipcMain.handle(VAULT_IPC.pickDirectory, async (event): Promise<string | null> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options: OpenDialogOptions = {
      title: '选择笔记仓库文件夹',
      properties: ['openDirectory']
    }
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  // 两段式第二段：前端确认旧仓库草稿均已保存后，才真正切换当前仓库、持久化并切换监听目录
  ipcMain.handle(VAULT_IPC.switchTo, async (event, dirPath: unknown): Promise<VaultState> => {
    if (typeof dirPath !== 'string' || !dirPath) {
      throw new Error('仓库路径参数必须是非空字符串')
    }
    const state = await openVault(dirPath, userDataDir)
    await restartWatchForWebContents(state.rootPath, event.sender)
    return state
  })

  ipcMain.handle(VAULT_IPC.rememberNote, async (_event, fullPath: unknown): Promise<void> => {
    if (fullPath !== null && typeof fullPath !== 'string') {
      throw new Error('fullPath 参数必须是字符串或 null')
    }
    await rememberLastNote(fullPath, userDataDir)
  })

  ipcMain.handle(VAULT_IPC.saveSidebarWidth, async (_event, width: unknown): Promise<number> => {
    if (typeof width !== 'number') {
      throw new Error('sidebarWidth 参数必须是数字')
    }
    return rememberSidebarWidth(width, userDataDir)
  })

  ipcMain.handle(
    VAULT_IPC.saveSidebarCollapsed,
    async (_event, collapsed: unknown): Promise<boolean> => {
      if (typeof collapsed !== 'boolean') {
        throw new Error('sidebarCollapsed 参数必须是布尔值')
      }
      return rememberSidebarCollapsed(collapsed, userDataDir)
    }
  )

  // 通用设置合并保存：具体内容校验在业务层 settingsRules / saveSettingsInState 完成，返回完整最新设置
  ipcMain.handle(VAULT_IPC.saveSettings, async (_event, patch: unknown): Promise<AppSettings> => {
    return saveSettingsInState(patch, userDataDir)
  })
}
