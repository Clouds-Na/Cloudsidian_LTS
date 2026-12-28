// 控制层 · 外观资产 IPC（F-60）：入参校验、原生选文件对话框与系统回收站/资源管理器调用
import { dialog, ipcMain, shell } from 'electron'
import { APPEARANCE_IPC } from '../../shared/appearance'
import type {
  AppearanceAssetsSnapshot,
  AppearanceFolderKind,
  ImportThemeResult
} from '../../shared/appearance'
import { ensureDir, pathIsFile } from '../fs/themeAssetFs'
import {
  getSnippetsDir,
  getThemesDir,
  importExternalThemeFromPath,
  resolveExternalThemeForRemoval,
  scanAppearanceAssets
} from '../services/themeAssetService'

export function registerAppearanceIpc(userDataDir: string): void {
  ipcMain.handle(APPEARANCE_IPC.getAssets, async (): Promise<AppearanceAssetsSnapshot> => {
    return scanAppearanceAssets(userDataDir)
  })

  ipcMain.handle(APPEARANCE_IPC.importTheme, async (): Promise<ImportThemeResult> => {
    const picked = await dialog.showOpenDialog({
      title: '导入外部 CSS 主题',
      properties: ['openFile'],
      filters: [{ name: 'CSS 主题文件', extensions: ['css'] }]
    })
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true }
    }
    const { themeId, fileName } = await importExternalThemeFromPath(
      userDataDir,
      picked.filePaths[0]
    )
    const assets = await scanAppearanceAssets(userDataDir)
    return { canceled: false, themeId, fileName, assets }
  })

  ipcMain.handle(
    APPEARANCE_IPC.removeTheme,
    async (_event, fileName: unknown): Promise<AppearanceAssetsSnapshot> => {
      const fullPath = resolveExternalThemeForRemoval(userDataDir, fileName)
      if (await pathIsFile(fullPath)) {
        // 移入 Windows 系统回收站（可还原），绝不直接物理删除
        await shell.trashItem(fullPath)
      }
      return scanAppearanceAssets(userDataDir)
    }
  )

  ipcMain.handle(APPEARANCE_IPC.openFolder, async (_event, kind: unknown): Promise<void> => {
    // 白名单枚举：绝不接收前端传来的任意路径字符串
    if (kind !== 'themes' && kind !== 'snippets') {
      throw new Error('非法的外观目录类型')
    }
    const folderKind: AppearanceFolderKind = kind
    const dir = folderKind === 'themes' ? getThemesDir(userDataDir) : getSnippetsDir(userDataDir)
    await ensureDir(dir)
    const errMsg = await shell.openPath(dir)
    if (errMsg) throw new Error(errMsg)
  })
}
