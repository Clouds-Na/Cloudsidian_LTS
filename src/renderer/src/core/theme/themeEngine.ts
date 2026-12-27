// 界面层核心 · ThemeEngine 主题引擎（F-80-1）：三层固定顺序内联 <style> 注入，切主题零 CM 事务
import { getTheme } from './themeRegistry'
import {
  DEFAULT_THEME_ID,
  deriveAccentTokens,
  resolveEffectiveTheme,
  serializeTokensToCss
} from './themeEngineRules'
import type { ThemeApplyParams } from './themeTypes'

const BASE_STYLE_ID = 'cs-theme-base'
const TOKENS_STYLE_ID = 'cs-theme-tokens'
const OVERRIDES_STYLE_ID = 'cs-theme-overrides'

export class ThemeEngine {
  private lastSignature = ''
  private current: ThemeApplyParams = {
    baseMode: 'light',
    themeId: DEFAULT_THEME_ID,
    accentColor: null
  }

  apply(
    rawParams: ThemeApplyParams,
    doc: Document | undefined = typeof document !== 'undefined' ? document : undefined
  ): ThemeApplyParams {
    const resolved = resolveEffectiveTheme(rawParams, (id) => getTheme(id))
    this.current = resolved
    if (!doc) return resolved

    const signature = JSON.stringify(resolved)
    if (signature === this.lastSignature && doc.getElementById(BASE_STYLE_ID)) {
      return resolved
    }

    // 同步保留 html data-theme 兼容值（claude-light / claude-dark）
    doc.documentElement.dataset.theme =
      resolved.baseMode === 'dark' ? 'claude-dark' : 'claude-light'

    // 三层顺序固定：appendChild 已存在节点会移动到末尾而不复制，确保 base → tokens → overrides 顺序
    const baseEl = this.ensureStyleEl(doc, BASE_STYLE_ID)
    const tokensEl = this.ensureStyleEl(doc, TOKENS_STYLE_ID)
    const overridesEl = this.ensureStyleEl(doc, OVERRIDES_STYLE_ID)
    doc.head.appendChild(baseEl)
    doc.head.appendChild(tokensEl)
    doc.head.appendChild(overridesEl)

    const fallbackPack = getTheme(DEFAULT_THEME_ID)
    const baseTokens = fallbackPack ? fallbackPack.tokens[resolved.baseMode] : {}
    const activePack = getTheme(resolved.themeId) ?? fallbackPack
    const activeTokens = activePack ? activePack.tokens[resolved.baseMode] : {}

    const baseCss = serializeTokensToCss(baseTokens)
    const activeCssText =
      serializeTokensToCss(activeTokens) +
      (activePack && activePack.cssText ? '\n' + activePack.cssText : '')
    const overridesCss = serializeTokensToCss(
      deriveAccentTokens(resolved.accentColor, resolved.baseMode)
    )

    if (baseEl.textContent !== baseCss) baseEl.textContent = baseCss
    if (tokensEl.textContent !== activeCssText) tokensEl.textContent = activeCssText
    if (overridesEl.textContent !== overridesCss) overridesEl.textContent = overridesCss

    this.lastSignature = signature
    return resolved
  }

  getCurrent(): ThemeApplyParams {
    return { ...this.current }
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
