// 控制层：接收渲染进程 IPC 请求，弹系统对话框、校验并调用业务层，不亲自读写文件
import { BrowserWindow, dialog, ipcMain } from 'electron'
import type { OpenDialogOptions } from 'electron'
import { VAULT_IPC } from '../../shared/vault'
import type { VaultSelectResult, VaultState } from '../../shared/vault'
import { getCurrentVaultState, openVault } from '../services/vaultService'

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
    return { canceled: false, state }
  })
}
