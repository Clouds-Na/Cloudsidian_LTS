import { app, shell, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { registerVaultIpc } from './ipc/vault.ipc'
import { registerNoteIpc } from './ipc/note.ipc'
import { startVaultWatchForWindow, stopVaultWatchForApp } from './ipc/watch.ipc'
import { restoreLastVault } from './services/vaultService'

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    // Windows 与 Linux 都显式指定窗口图标（脚手架原本只在 Linux 传，导致 Windows 任务栏一直用默认原子图标）
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // 页面加载完成后启动外部文件监听（重复加载时内部会先关闭旧监听再启动，幂等安全）
  mainWindow.webContents.on('did-finish-load', () => {
    void startVaultWatchForWindow(mainWindow)
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(async () => {
  electronApp.setAppUserModelId('com.cloudsna.cloudsidian')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  ipcMain.on('ping', () => console.log('pong'))

  const userDataDir = app.getPath('userData')
  registerVaultIpc(userDataDir)
  registerNoteIpc()
  await restoreLastVault(userDataDir)

  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  void stopVaultWatchForApp()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
