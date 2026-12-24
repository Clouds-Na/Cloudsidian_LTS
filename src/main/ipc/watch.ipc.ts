// 控制层 · 外部文件监听的窗口推送接线（调业务层 watchService，把事件推给指定窗口）
import type { BrowserWindow } from 'electron'
import { VAULT_WATCH_CHANNEL } from '../../shared/vault'
import type { ExternalVaultEvent } from '../../shared/vault'
import { startWatchService, stopWatchService } from '../services/watchService'
import { getCurrentRootPath } from '../services/vaultService'

export function startVaultWatchForWindow(win: BrowserWindow): Promise<void> {
  return startWatchService(getCurrentRootPath(), (ev: ExternalVaultEvent) => {
    if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
      win.webContents.send(VAULT_WATCH_CHANNEL, ev)
    }
  })
}

export function stopVaultWatchForApp(): Promise<void> {
  return stopWatchService()
}
