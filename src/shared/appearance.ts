// 共享契约层 · 外观资产（F-60：本地外部 CSS 主题与个人 CSS 片段）纯常量、类型与纯规则
// 纯叶子模块：严禁 import Node(fs/path) / Electron / Vue，前后端 IPC、主进程业务层与 settingsSchema 共用

export const APPEARANCE_IPC = {
  getAssets: 'appearance:getAssets',
  importTheme: 'appearance:importTheme',
  removeTheme: 'appearance:removeTheme',
  openFolder: 'appearance:openFolder'
} as const

/** 单个外部主题 CSS 大小上限：512KB */
export const MAX_EXTERNAL_THEME_BYTES = 512 * 1024
/** 单个 CSS 片段大小上限：256KB */
export const MAX_SNIPPET_BYTES = 256 * 1024
/** 单类资产单次最多加载个数 */
export const MAX_ASSET_ITEMS = 100

export interface ExternalThemeAsset {
  /** 注册进 themeRegistry 的稳定 id：`'ext:' + fileName` */
  id: string
  /** 去掉 .css 后缀的展示名 */
  name: string
  fileName: string
  cssText: string
}

export interface SnippetAsset {
  fileName: string
  cssText: string
}

export interface AppearanceAssetsSnapshot {
  themes: ExternalThemeAsset[]
  snippets: SnippetAsset[]
  /** 因过大、超限个数或读取失败被跳过而未加载的文件名（供界面 toast 提醒，不让整个列表崩掉） */
  skipped: string[]
}

export type AppearanceFolderKind = 'themes' | 'snippets'

export type ImportThemeResult =
  | { canceled: true }
  | { canceled: false; themeId: string; fileName: string; assets: AppearanceAssetsSnapshot }

/** 外部主题注册 id 前缀 */
export const EXTERNAL_THEME_ID_PREFIX = 'ext:'

export function isExternalThemeId(id: string): boolean {
  return id.startsWith(EXTERNAL_THEME_ID_PREFIX)
}

/**
 * 合法的顶层 .css 资产纯文件名：非点开头、仅文件名不含路径分隔符/父目录引用/空字节、以 .css 结尾，长度 5~120。
 * 拒绝 `../x.css`、`a/b.css`、`a\b.css`、`.hidden.css`、非 `.css` 文件。
 */
export function isValidCssAssetFileName(name: unknown): name is string {
  if (typeof name !== 'string') return false
  if (name.length < 5 || name.length > 120) return false
  if (name.startsWith('.')) return false
  if (!name.toLowerCase().endsWith('.css')) return false
  if (name.includes('/') || name.includes('\\') || name.includes('..') || name.includes('\0')) {
    return false
  }
  return true
}

/** enabledSnippets 严格校验（写盘补丁用）：数组、≤100 项、每项为合法 .css 文件名、无重复 */
export function isValidEnabledSnippetsArray(v: unknown): v is string[] {
  if (!Array.isArray(v)) return false
  if (v.length > MAX_ASSET_ITEMS) return false
  const seen = new Set<string>()
  for (const item of v) {
    if (!isValidCssAssetFileName(item)) return false
    if (seen.has(item)) return false
    seen.add(item)
  }
  return true
}

/** enabledSnippets 读盘宽容规范化：非数组回默认 []，数组内过滤非法项与重复项并截断到上限 */
export function normalizeEnabledSnippetsFromRaw(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!isValidCssAssetFileName(item) || seen.has(item)) continue
    seen.add(item)
    out.push(item)
    if (out.length >= MAX_ASSET_ITEMS) break
  }
  return out
}

/** 同名去重文件名：attempt=1 返回原名，attempt=2 起返回 `name-2.css`、`name-3.css`（保留原大小写后缀规范化） */
export function dedupeCssFileName(fileName: string, attempt: number): string {
  const stem = fileName.replace(/\.css$/i, '')
  return attempt <= 1 ? `${stem}.css` : `${stem}-${attempt}.css`
}

export function assertAssetSizeWithinLimit(size: number, maxBytes: number, label: string): void {
  if (!Number.isFinite(size) || size < 0 || size > maxBytes) {
    throw new Error(`${label}大小超过上限（最大 ${Math.round(maxBytes / 1024)}KB）`)
  }
}
