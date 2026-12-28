// 跨域流程 · 外观资产编排（F-60：连接主进程外观资产 IPC、主题注册表、ThemeEngine 片段缓存与 settingsStore）
// flow 单向依赖 Store 与 theme 模块；Store 绝不反向 import flow（保持 core/ 无环星型结构）
import { reactive } from 'vue'
import { isExternalThemeId, isValidCssAssetFileName } from '../../../../shared/appearance'
import type {
  AppearanceAssetsSnapshot,
  AppearanceFolderKind,
  ExternalThemeAsset,
  SnippetAsset
} from '../../../../shared/appearance'
import { errMsg } from '../errors'
import { themeEngine } from '../theme/themeEngine'
import { DEFAULT_THEME_ID } from '../theme/themeEngineRules'
import { replaceExternalThemes } from '../theme/themeRegistry'
import type { ThemePack } from '../theme/themeTypes'
import {
  applySettingsToWorkspace,
  settingsState,
  updateSettingAction
} from '../stores/settingsStore'
import { showToast, uiState } from '../stores/uiStore'

export const appearanceAssetState = reactive({
  externalThemes: [] as ExternalThemeAsset[],
  snippets: [] as SnippetAsset[],
  loading: false
})

function toExternalPack(t: ExternalThemeAsset): ThemePack {
  return {
    id: t.id,
    name: t.name,
    kind: 'external-css',
    baseMode: 'light',
    tokens: { light: {}, dark: {} },
    cssText: t.cssText
  }
}

function reportSkipped(skipped: string[]): void {
  if (!skipped || skipped.length === 0) return
  const head = skipped.slice(0, 3).join('、')
  const more = skipped.length > 3 ? ` 等 ${skipped.length} 个` : ''
  showToast(`部分外观文件已跳过（过大或格式不符）：${head}${more}`)
}

/** 应用最新资产快照：原子替换外部注册表 + 更新片段缓存 + 处理失效外部主题回退与当前设置刷新 */
function applySnapshot(snap: AppearanceAssetsSnapshot): void {
  replaceExternalThemes(snap.themes.map(toExternalPack))
  themeEngine.setSnippetAssets(snap.snippets)
  appearanceAssetState.externalThemes = snap.themes.slice()
  appearanceAssetState.snippets = snap.snippets.slice()

  if (
    isExternalThemeId(settingsState.themeId) &&
    !snap.themes.some((t) => t.id === settingsState.themeId)
  ) {
    // 正在使用的外部主题已被移除或文件已不存在：自动回退内置默认 Claude 暖纸并持久化 themeId
    void updateSettingAction({ themeId: DEFAULT_THEME_ID }).then((ok) => {
      if (ok) showToast('当前外部主题已不可用，已自动切回默认主题「Claude 暖纸」')
    })
    return
  }
  // 外部主题文本或可用片段内容可能有更新，统一同步重绘（ThemeEngine 内部签名去重）
  applySettingsToWorkspace({
    ...settingsState,
    enabledSnippets: settingsState.enabledSnippets.slice()
  })
  reportSkipped(snap.skipped)
}

export async function refreshAppearanceAssetsFlow(): Promise<AppearanceAssetsSnapshot | null> {
  appearanceAssetState.loading = true
  try {
    const snap = await window.api.getAppearanceAssets()
    applySnapshot(snap)
    return snap
  } catch (e) {
    uiState.errorText = '读取主题与片段列表失败：' + errMsg(e)
    showToast(uiState.errorText)
    return null
  } finally {
    appearanceAssetState.loading = false
  }
}

export async function initAppearanceAssetsFlow(): Promise<void> {
  await refreshAppearanceAssetsFlow()
}

export async function importExternalThemeFlow(): Promise<boolean> {
  try {
    const res = await window.api.importExternalTheme()
    if (res.canceled) return false
    applySnapshot(res.assets)
    const ok = await updateSettingAction({ themeId: res.themeId })
    if (ok) {
      showToast(`已导入并启用主题：${res.fileName}`)
    }
    return ok
  } catch (e) {
    uiState.errorText = '导入外部主题失败：' + errMsg(e)
    showToast(uiState.errorText)
    return false
  }
}

/** 移除外部主题（主进程移入系统回收站可还原）；若正被使用，由 applySnapshot 统一回退 builtin-claude 并持久化 */
export async function removeExternalThemeFlow(fileName: string): Promise<boolean> {
  if (!isValidCssAssetFileName(fileName)) {
    uiState.errorText = '非法的外部主题文件名'
    return false
  }
  try {
    const assets = await window.api.removeExternalTheme(fileName)
    applySnapshot(assets)
    showToast(`已移入系统回收站：${fileName}`)
    return true
  } catch (e) {
    uiState.errorText = '移除外部主题失败：' + errMsg(e)
    showToast(uiState.errorText)
    return false
  }
}

export async function toggleSnippetEnabledFlow(
  fileName: string,
  enabled: boolean
): Promise<boolean> {
  if (!isValidCssAssetFileName(fileName)) return false
  const cur = settingsState.enabledSnippets.slice()
  const has = cur.includes(fileName)
  if (enabled && has) return true
  if (!enabled && !has) return true
  const next = enabled ? [...cur, fileName] : cur.filter((n) => n !== fileName)
  return updateSettingAction({ enabledSnippets: next })
}

export async function openAppearanceFolderFlow(kind: AppearanceFolderKind): Promise<boolean> {
  if (kind !== 'themes' && kind !== 'snippets') return false
  try {
    await window.api.openAppearanceFolder(kind)
    return true
  } catch (e) {
    uiState.errorText = '打开文件夹失败：' + errMsg(e)
    showToast(uiState.errorText)
    return false
  }
}
