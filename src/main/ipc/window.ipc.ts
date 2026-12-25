// 控制层 · 自绘窗口标题栏控制 IPC（F-57）：只允许操作发起请求的那个窗口本身，不碰其它路径/命令
import { ipcMain, BrowserWindow } from 'electron'
import type { BrowserWindow as BrowserWindowType } from 'electron'
import { WINDOW_IPC } from '../../shared/window'

let registered = false

function resolveSenderWindow(event: Electron.IpcMainInvokeEvent): BrowserWindowType | null {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || win.isDestroyed()) return null
  return win
}

export function registerWindowIpc(): void {
  if (registered) return
  registered = true

  ipcMain.handle(WINDOW_IPC.minimize, (event): void => {
    const win = resolveSenderWindow(event)
    if (win) win.minimize()
  })

  ipcMain.handle(WINDOW_IPC.toggleMaximize, (event): void => {
    const win = resolveSenderWindow(event)
    if (!win) return
    if (win.isMaximized()) win.unmaximize()
    else win.maximize()
  })

  ipcMain.handle(WINDOW_IPC.close, (event): void => {
    const win = resolveSenderWindow(event)
    if (win) win.close()
  })

  ipcMain.handle(WINDOW_IPC.isMaximized, (event): boolean => {
    const win = resolveSenderWindow(event)
    return win ? win.isMaximized() : false
  })
}

/** 给具体窗口挂载最大化/还原状态主动推送（供顶栏同步 □ / ❐ 图标；含系统快捷键 Win+↑ 触发的最大化） */
export function attachWindowMaximizePush(win: BrowserWindowType): void {
  const pushState = (): void => {
    if (!win.isDestroyed()) {
      win.webContents.send(WINDOW_IPC.maximizeChanged, win.isMaximized())
    }
  }
  win.on('maximize', pushState)
  win.on('unmaximize', pushState)
}
