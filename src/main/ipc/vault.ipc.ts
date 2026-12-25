// 控制层：接收渲染进程 IPC 请求，弹系统对话框、校验并调用业务层，不亲自读写文件
import { BrowserWindow, dialog, ipcMain } from 'electron'
import type { OpenDialogOptions } from 'electron'
import { VAULT_IPC } from '../../shared/vault'
import type { VaultSelectResult, VaultState } from '../../shared/vault'
import {
  getCurrentVaultState,
  openVault,
  rememberLastNote,
  rememberSidebarWidth
} from '../services/vaultService'
import { startWatchService } from '../services/watchService'
import { VAULT_WATCH_CHANNEL } from '../../shared/vault'
import type { ExternalVaultEvent } from '../../shared/vault'

export function registerVaultIpc(userDataDir: string): void {
  ipcMain.handle(VAULT_IPC.getCurrent, async (): Promise<VaultState> => {
    return getCurrentVaultState()
  })

  ipcMain.handle(VAULT_IPC.select, async (event): Promise<VaultSelectResult> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options: OpenDialogOptions = {
      title: '选择笔记仓库文件夹',
      properties: ['openDirectory']
    }

    // 原生文件夹选择对话框只能在主进程调用，能拿到真实磁盘绝对路径
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, state: await getCurrentVaultState() }
    }

    const state = await openVault(result.filePaths[0], userDataDir)
    // 切换仓库后切换监听目录到新仓库（复用该窗口 webContents 推送事件）
    const senderContents = event.sender
    await startWatchService(state.rootPath, (ev: ExternalVaultEvent) => {
      if (!senderContents.isDestroyed()) {
        senderContents.send(VAULT_WATCH_CHANNEL, ev)
      }
    })
    return { canceled: false, state }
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
}
