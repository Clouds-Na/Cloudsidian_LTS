// 界面层核心 · ThemeEngine 主题引擎（F-80-1 三层 → F-60 四层 + 跟随系统 + 外部 CSS 规范化）：固定顺序内联 <style>，切主题零 CM 事务
import { isValidCssAssetFileName } from '../../../../shared/appearance'
import type { SnippetAsset } from '../../../../shared/appearance'
import { getTheme } from './themeRegistry'
import {
  DEFAULT_THEME_ID,
  deriveAccentTokens,
  normalizeExternalCssVars,
  resolveEffectiveTheme,
  serializeTokensToCss
} from './themeEngineRules'
import type { ResolvedThemeParams, ThemeApplyParams } from './themeTypes'

const BASE_STYLE_ID = 'cs-theme-base'
const TOKENS_STYLE_ID = 'cs-theme-tokens'
const OVERRIDES_STYLE_ID = 'cs-theme-overrides'
const SNIPPETS_STYLE_ID = 'cs-snippets'

export class ThemeEngine {
  private lastSignature = ''
  private lastDoc: Document | undefined = undefined
  private hasApplied = false
  private requested: ThemeApplyParams = {
    baseMode: 'light',
    themeId: DEFAULT_THEME_ID,
    accentColor: null,
    enabledSnippets: []
  }
  private current: ResolvedThemeParams = {
    baseMode: 'light',
    themeId: DEFAULT_THEME_ID,
    accentColor: null,
    enabledSnippets: []
  }
  /** 可用片段文件名 → CSS 文本缓存（第 4 层按 enabledSnippets 同步拼接，写盘失败回滚自动恢复） */
  private snippetMap = new Map<string, string>()
  /** 系统明暗媒体查询与单次绑定守卫（监听器永不重复叠加） */
  private systemListenerBound = false

  apply(
    rawParams: ThemeApplyParams,
    doc: Document | undefined = typeof document !== 'undefined' ? document : undefined
  ): ResolvedThemeParams {
    this.requested = {
      baseMode: rawParams.baseMode,
      themeId: rawParams.themeId,
      accentColor: rawParams.accentColor,
      enabledSnippets: Array.isArray(rawParams.enabledSnippets)
        ? rawParams.enabledSnippets.slice()
        : []
    }
    if (doc) this.lastDoc = doc

    const targetDoc = doc ?? this.lastDoc
    const systemMode = this.resolveSystemMode(targetDoc)
    const resolved = resolveEffectiveTheme(rawParams, (id) => getTheme(id), systemMode)
    this.current = resolved
    if (!targetDoc) return resolved

    this.ensureSystemListener(targetDoc)

    const snippetsCss = this.buildSnippetsCss(resolved.enabledSnippets)
    const signature = JSON.stringify({ resolved, snippetsCss })
    if (
      this.hasApplied &&
      signature === this.lastSignature &&
      targetDoc.getElementById(BASE_STYLE_ID) &&
      targetDoc.getElementById(SNIPPETS_STYLE_ID)
    ) {
      return resolved
    }

    // 同步保留 html data-theme 兼容值（claude-light / claude-dark），resolved.baseMode 恒为 light/dark
    targetDoc.documentElement.dataset.theme =
      resolved.baseMode === 'dark' ? 'claude-dark' : 'claude-light'

    // 四层顺序固定：appendChild 已存在节点会移动到末尾而不复制，确保 base → tokens → overrides → snippets
    const baseEl = this.ensureStyleEl(targetDoc, BASE_STYLE_ID)
    const tokensEl = this.ensureStyleEl(targetDoc, TOKENS_STYLE_ID)
    const overridesEl = this.ensureStyleEl(targetDoc, OVERRIDES_STYLE_ID)
    const snippetsEl = this.ensureStyleEl(targetDoc, SNIPPETS_STYLE_ID)
    targetDoc.head.appendChild(baseEl)
    targetDoc.head.appendChild(tokensEl)
    targetDoc.head.appendChild(overridesEl)
    targetDoc.head.appendChild(snippetsEl)

    const fallbackPack = getTheme(DEFAULT_THEME_ID)
    const baseTokens = fallbackPack ? fallbackPack.tokens[resolved.baseMode] : {}
    const activePack = getTheme(resolved.themeId) ?? fallbackPack
    const activeTokens = activePack ? activePack.tokens[resolved.baseMode] : {}

    const baseCss = serializeTokensToCss(baseTokens)
    const externalOrExtraCss = activePack?.cssText
      ? normalizeExternalCssVars(activePack.cssText)
      : ''
    const activeCssText =
      serializeTokensToCss(activeTokens) + (externalOrExtraCss ? '\n' + externalOrExtraCss : '')
    // accentColor 为 null 时 deriveAccentTokens 返回 {} → overridesCss 为 ''，露出主题自带 accent
    const overridesCss = serializeTokensToCss(
      deriveAccentTokens(resolved.accentColor, resolved.baseMode)
    )

    if (baseEl.textContent !== baseCss) baseEl.textContent = baseCss
    if (tokensEl.textContent !== activeCssText) tokensEl.textContent = activeCssText
    if (overridesEl.textContent !== overridesCss) overridesEl.textContent = overridesCss
    if (snippetsEl.textContent !== snippetsCss) snippetsEl.textContent = snippetsCss

    this.lastSignature = signature
    this.hasApplied = true
    return resolved
  }

  /** 更新可用片段资产表；若引擎已应用过设置，立即按当前 enabledSnippets 重绘第 4 层 */
  setSnippetAssets(list: SnippetAsset[]): void {
    this.snippetMap.clear()
    if (Array.isArray(list)) {
      for (const item of list) {
        if (
          item &&
          typeof item.fileName === 'string' &&
          typeof item.cssText === 'string' &&
          !this.snippetMap.has(item.fileName)
        ) {
          this.snippetMap.set(item.fileName, item.cssText)
        }
      }
    }
    if (this.hasApplied) {
      this.apply(this.requested, this.lastDoc)
    }
  }

  getCurrent(): ResolvedThemeParams {
    return { ...this.current, enabledSnippets: this.current.enabledSnippets.slice() }
  }

  private buildSnippetsCss(enabled: string[]): string {
    if (!Array.isArray(enabled) || enabled.length === 0) return ''
    const parts: string[] = []
    const used = new Set<string>()
    for (const name of enabled) {
      if (!isValidCssAssetFileName(name) || used.has(name)) continue
      used.add(name)
      const css = this.snippetMap.get(name)
      if (typeof css !== 'string') continue
      parts.push(`/* snippet: ${name} */\n${css}`)
    }
    return parts.join('\n\n')
  }

  private resolveSystemMode(doc: Document | undefined): 'light' | 'dark' {
    const win = doc?.defaultView ?? (typeof window !== 'undefined' ? window : undefined)
    if (win && typeof win.matchMedia === 'function') {
      try {
        return win.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
      } catch {
        return 'light'
      }
    }
    return 'light'
  }

  private ensureSystemListener(doc: Document): void {
    if (this.systemListenerBound) return
    const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : undefined)
    if (!win || typeof win.matchMedia !== 'function') return
    try {
      const mql = win.matchMedia('(prefers-color-scheme: dark)')
      const onChange = (): void => {
        // 仅当用户当前选择的是「跟随系统」时才重应用，固定浅/深档不受系统切换干扰
        if (this.requested.baseMode === 'system') {
          this.apply(this.requested, this.lastDoc)
        }
      }
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', onChange)
      } else if (
        typeof (mql as unknown as { addListener?: (fn: () => void) => void }).addListener ===
        'function'
      ) {
        ;(mql as unknown as { addListener: (fn: () => void) => void }).addListener(onChange)
      }
      this.systemListenerBound = true
    } catch {
      // 环境不支持媒体查询监听时静默降级为手动刷新时解析
    }
  }

  private ensureStyleEl(doc: Document, id: string): HTMLStyleElement {
    const existed = doc.getElementById(id)
    if (existed && existed.tagName === 'STYLE') return existed as HTMLStyleElement
    const el = doc.createElement('style')
    el.id = id
    el.setAttribute('data-cs-theme-layer', id)
    return el
  }
}

export const themeEngine = new ThemeEngine()
