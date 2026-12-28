// 业务层 · 外观主题与 CSS 片段资产管理（F-60）：0 import electron，可在 Node 直接单测
import { isAbsolute, join, relative, resolve } from 'node:path'
import {
  EXTERNAL_THEME_ID_PREFIX,
  MAX_ASSET_ITEMS,
  MAX_EXTERNAL_THEME_BYTES,
  MAX_SNIPPET_BYTES,
  dedupeCssFileName,
  isValidCssAssetFileName
} from '../../shared/appearance'
import type {
  AppearanceAssetsSnapshot,
  ExternalThemeAsset,
  SnippetAsset
} from '../../shared/appearance'
import {
  copyFileExclusiveNoOverwrite,
  ensureDir,
  listTopLevelFileNames,
  pathIsFile,
  readUtf8FileWithLimit
} from '../fs/themeAssetFs'

export function getThemesDir(userDataDir: string): string {
  return join(userDataDir, 'themes')
}

export function getSnippetsDir(userDataDir: string): string {
  return join(userDataDir, 'snippets')
}

/** 校验待移除外部主题文件名并解析绝对路径：纯文件名校验 + resolve/relative 双重越界拦截 */
export function resolveExternalThemeForRemoval(userDataDir: string, fileName: unknown): string {
  if (!isValidCssAssetFileName(fileName)) {
    throw new Error('非法的外部主题文件名')
  }
  const themesDir = resolve(getThemesDir(userDataDir))
  const fullPath = resolve(themesDir, fileName)
  const rel = relative(themesDir, fullPath)
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error('主题文件路径越界，已拒绝操作')
  }
  return fullPath
}

/** 扫描 userData/themes 与 userData/snippets 下的合法 .css 文件；超限/读失败的记入 skipped 而不使整个列表崩溃 */
export async function scanAppearanceAssets(userDataDir: string): Promise<AppearanceAssetsSnapshot> {
  await ensureDir(getThemesDir(userDataDir))
  await ensureDir(getSnippetsDir(userDataDir))

  const skipped: string[] = []
  const themes: ExternalThemeAsset[] = []
  const snippets: SnippetAsset[] = []

  const themeNames = (await listTopLevelFileNames(getThemesDir(userDataDir))).sort()
  for (const name of themeNames) {
    if (name.startsWith('.') || !name.toLowerCase().endsWith('.css')) continue
    if (!isValidCssAssetFileName(name)) {
      skipped.push(name)
      continue
    }
    if (themes.length >= MAX_ASSET_ITEMS) {
      skipped.push(name)
      continue
    }
    try {
      const cssText = await readUtf8FileWithLimit(
        join(getThemesDir(userDataDir), name),
        MAX_EXTERNAL_THEME_BYTES
      )
      themes.push({
        id: EXTERNAL_THEME_ID_PREFIX + name,
        name: name.replace(/\.css$/i, ''),
        fileName: name,
        cssText
      })
    } catch {
      skipped.push(name)
    }
  }

  const snippetNames = (await listTopLevelFileNames(getSnippetsDir(userDataDir))).sort()
  for (const name of snippetNames) {
    if (name.startsWith('.') || !name.toLowerCase().endsWith('.css')) continue
    if (!isValidCssAssetFileName(name)) {
      skipped.push(name)
      continue
    }
    if (snippets.length >= MAX_ASSET_ITEMS) {
      skipped.push(name)
      continue
    }
    try {
      const cssText = await readUtf8FileWithLimit(
        join(getSnippetsDir(userDataDir), name),
        MAX_SNIPPET_BYTES
      )
      snippets.push({ fileName: name, cssText })
    } catch {
      skipped.push(name)
    }
  }

  return { themes, snippets, skipped }
}

/**
 * 把外部 .css 文件复制导入 userData/themes：要求绝对路径且为 .css 普通文件、≤512KB；
 * 同名冲突通过 COPYFILE_EXCL 捕获 EEXIST 后递增 `name-2.css` 重试，OS 级保证绝不覆盖已有文件。
 */
export async function importExternalThemeFromPath(
  userDataDir: string,
  srcPath: string
): Promise<{ themeId: string; fileName: string }> {
  if (typeof srcPath !== 'string' || !isAbsolute(srcPath)) {
    throw new Error('导入主题必须提供绝对路径文件')
  }
  if (!srcPath.toLowerCase().endsWith('.css')) {
    throw new Error('只能导入 .css 主题文件')
  }
  if (!(await pathIsFile(srcPath))) {
    throw new Error('所选主题文件不存在或不是普通文件')
  }

  const baseName = srcPath.replace(/^.*[\\/]/, '')
  const stem = baseName.replace(/\.css$/i, '')
  const safeStem = isValidCssAssetFileName(`${stem}.css`) ? stem : `theme-${Date.now()}`
  // 源文件预检大小与可读性（不写入任何内容）
  await readUtf8FileWithLimit(srcPath, MAX_EXTERNAL_THEME_BYTES)
  const themesDir = getThemesDir(userDataDir)
  await ensureDir(themesDir)

  for (let attempt = 1; attempt <= 1000; attempt++) {
    const candidate = dedupeCssFileName(`${safeStem}.css`, attempt)
    const dest = resolveExternalThemeForRemoval(userDataDir, candidate)
    try {
      await copyFileExclusiveNoOverwrite(srcPath, dest)
      return { themeId: EXTERNAL_THEME_ID_PREFIX + candidate, fileName: candidate }
    } catch (e) {
      const code = (e as NodeJS.ErrnoException | null)?.code
      if (code !== 'EEXIST') throw e
    }
  }
  throw new Error('同名主题过多，导入失败')
}

/** 按用户 enabledSnippets 数组顺序拼接已启用片段 CSS（去重、跳过磁盘不存在项、每段加分隔注释便于排查） */
export function buildSnippetsStyleCss(snippets: SnippetAsset[], enabledSnippets: string[]): string {
  if (!Array.isArray(enabledSnippets) || enabledSnippets.length === 0) return ''
  const map = new Map<string, string>()
  for (const s of snippets) {
    if (!map.has(s.fileName)) map.set(s.fileName, s.cssText)
  }
  const parts: string[] = []
  const used = new Set<string>()
  for (const name of enabledSnippets) {
    if (!isValidCssAssetFileName(name) || used.has(name)) continue
    used.add(name)
    const css = map.get(name)
    if (typeof css !== 'string') continue
    parts.push(`/* snippet: ${name} */\n${css}`)
  }
  return parts.join('\n\n')
}
