import { app, shell, screen, BrowserWindow, ipcMain } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { registerVaultIpc } from './ipc/vault.ipc'
import { registerNoteIpc } from './ipc/note.ipc'
import { registerWindowIpc, attachWindowMaximizePush } from './ipc/window.ipc'
import { registerAppearanceIpc } from './ipc/appearance.ipc'
import { startVaultWatchForWindow, stopVaultWatchForApp } from './ipc/watch.ipc'
import { restoreLastVault } from './services/vaultService'
import { readAppState, updateAppState } from './fs/vaultFs'
import {
  computeInitialWindowOptions,
  isBoundsPositionSafe,
  MIN_WINDOW_HEIGHT,
  MIN_WINDOW_WIDTH,
  resolvePersistedNormalBounds
} from './services/windowStateRules'
import type { WindowNormalBounds, WorkAreaRect } from './services/windowStateRules'

const STATE_FILE_NAME = 'vault-state.json'
const WINDOW_BOUNDS_SAVE_DELAY_MS = 500

/** 读取当前所有显示器的 workArea（已扣系统任务栏），约定主显示器工作区排在第 0 位供居中回退 */
function getWorkAreas(): WorkAreaRect[] {
  const primaryId = screen.getPrimaryDisplay().id
  const displays = [...screen.getAllDisplays()].sort((a, b) => {
    if (a.id === primaryId) return -1
    if (b.id === primaryId) return 1
    return 0
  })
  return displays.map((d) => ({
    x: d.workArea.x,
    y: d.workArea.y,
    width: d.workArea.width,
    height: d.workArea.height
  }))
}

function roundNormalBounds(b: WindowNormalBounds): WindowNormalBounds {
  return {
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.round(b.width),
    height: Math.round(b.height)
  }
}

async function createWindow(userDataDir: string): Promise<void> {
  const stateFilePath = join(userDataDir, STATE_FILE_NAME)
  let savedWindowBounds: unknown
  try {
    savedWindowBounds = (await readAppState(stateFilePath)).windowBounds
  } catch {
    savedWindowBounds = null
  }

  const initialWorkAreas = getWorkAreas()
  const initial = computeInitialWindowOptions(savedWindowBounds, initialWorkAreas)

  const mainWindow = new BrowserWindow({
    width: initial.width,
    height: initial.height,
    ...(initial.x !== undefined && initial.y !== undefined ? { x: initial.x, y: initial.y } : {}),
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    // F-57：无边框全自绘一体化顶栏（去掉系统白色标题栏，顶栏由界面 WindowTitleBar 绘制）
    frame: false,
    backgroundColor: '#1b1b22',
    show: false,
    autoHideMenuBar: true,
    // Windows 与 Linux 都显式指定窗口图标（脚手架原本只在 Linux 传，导致 Windows 任务栏一直用默认原子图标）
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  attachWindowMaximizePush(mainWindow)

  // ---------- F-37 窗口位置/尺寸/最大化记忆（危险坐标不落盘，保证关掉重开必回安全位置） ----------
  const initNormal = mainWindow.getNormalBounds()
  let lastSafeNormal: WindowNormalBounds | null = isBoundsPositionSafe(initNormal, initialWorkAreas)
    ? roundNormalBounds(initNormal)
    : (() => {
        const fallback = computeInitialWindowOptions(null, initialWorkAreas)
        return fallback.x !== undefined && fallback.y !== undefined
          ? { x: fallback.x, y: fallback.y, width: fallback.width, height: fallback.height }
          : null
      })()

  let saveTimer: ReturnType<typeof setTimeout> | null = null

  const flushWindowState = (): void => {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    if (mainWindow.isDestroyed()) return
    const currentNormal = mainWindow.getNormalBounds()
    const resolvedNormal = resolvePersistedNormalBounds(
      lastSafeNormal,
      currentNormal,
      getWorkAreas()
    )
    if (resolvedNormal) {
      // 同步更新内存安全基准，保证连续多次危险移动期间始终守住最近的安全坐标
      lastSafeNormal = resolvedNormal
    }
    const x = resolvedNormal?.x ?? lastSafeNormal?.x
    const y = resolvedNormal?.y ?? lastSafeNormal?.y
    const width = resolvedNormal?.width ?? Math.round(currentNormal.width)
    const height = resolvedNormal?.height ?? Math.round(currentNormal.height)
    if (x === undefined || y === undefined) return

    void updateAppState(stateFilePath, {
      windowBounds: {
        x,
        y,
        width,
        height,
        isMaximized: mainWindow.isMaximized()
      }
    }).catch(() => undefined)
  }

  const scheduleWindowStateSave = (): void => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(flushWindowState, WINDOW_BOUNDS_SAVE_DELAY_MS)
  }

  mainWindow.on('move', scheduleWindowStateSave)
  mainWindow.on('resize', scheduleWindowStateSave)
  mainWindow.on('maximize', scheduleWindowStateSave)
  mainWindow.on('unmaximize', scheduleWindowStateSave)
  mainWindow.on('close', () => {
    // 关闭时不阻塞退出：立即 flush 一次异步写盘；即便最后这次未写完，磁盘里也是上次防抖落盘的安全坐标
    flushWindowState()
  })
  mainWindow.on('closed', () => {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
  })

  mainWindow.once('ready-to-show', () => {
    if (initial.isMaximized) mainWindow.maximize()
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
  registerWindowIpc()
  registerAppearanceIpc(userDataDir)
  await restoreLastVault(userDataDir)

  await createWindow(userDataDir)

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) {
      void createWindow(app.getPath('userData'))
    }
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
