// 主题引擎纯规则（F-80-1）：零 DOM 依赖，可在 Node 直接单测
import type { BaseMode } from '../../../../shared/settings'
import type { ThemeApplyParams, ThemePack } from './themeTypes'

export const DEFAULT_THEME_ID = 'builtin-claude'
export const THEME_STYLE_SELECTOR = ':root[data-theme]'

/** 解析最终应用参数：未知 themeId 回落内置 Claude，非法 baseMode 回落 light，非法 accentColor 回落 null */
export function resolveEffectiveTheme(
  raw: Partial<ThemeApplyParams>,
  getPack: (id: string) => ThemePack | undefined
): ThemeApplyParams {
  const baseMode: BaseMode = raw.baseMode === 'dark' ? 'dark' : 'light'
  const requestedId =
    typeof raw.themeId === 'string' && raw.themeId.length > 0 ? raw.themeId : DEFAULT_THEME_ID
  const pack = getPack(requestedId)
  const themeId = pack ? pack.id : DEFAULT_THEME_ID
  const accentColor =
    typeof raw.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.accentColor)
      ? raw.accentColor
      : null
  return { baseMode, themeId, accentColor }
}

/** 把 token 字典序列化为 CSS 规则（固定选择器保证与静态 :root[data-theme=...] 同特异性且靠后胜出） */
export function serializeTokensToCss(
  vars: Record<string, string>,
  selector = THEME_STYLE_SELECTOR
): string {
  const lines: string[] = []
  for (const [k, v] of Object.entries(vars)) {
    if (!k.startsWith('--')) continue
    lines.push(`  ${k}: ${v};`)
  }
  if (lines.length === 0) return ''
  return `${selector} {\n${lines.join('\n')}\n}`
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '')
  const n = parseInt(clean, 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 }
}

function toHexChannel(n: number): string {
  const v = Math.max(0, Math.min(255, Math.round(n)))
  return v.toString(16).padStart(2, '0')
}

function mixWith(hex: string, targetHex: string, ratio: number): string {
  const a = hexToRgb(hex)
  const b = hexToRgb(targetHex)
  return (
    '#' +
    toHexChannel(a.r + (b.r - a.r) * ratio) +
    toHexChannel(a.g + (b.g - a.g) * ratio) +
    toHexChannel(a.b + (b.b - a.b) * ratio)
  )
}

function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  const ch = [r, g, b].map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}

export function contrastRatio(hexA: string, hexB: string): number {
  const la = relativeLuminance(hexA)
  const lb = relativeLuminance(hexB)
  const lighter = Math.max(la, lb)
  const darker = Math.min(la, lb)
  return (lighter + 0.05) / (darker + 0.05)
}

/** 从色盘单个 hex 推导整套 accent 变量（前景色自动保证与基底画布对比度 >= 4.5） */
export function deriveAccentTokens(
  accentColor: string | null,
  baseMode: BaseMode
): Record<string, string> {
  if (!accentColor || !/^#[0-9a-fA-F]{6}$/.test(accentColor)) return {}
  const { r, g, b } = hexToRgb(accentColor)
  const bgHex = baseMode === 'dark' ? '#272623' : '#faf9f5'
  const targetMix = baseMode === 'dark' ? '#ffffff' : '#000000'
  let accentFg = accentColor
  for (let step = 0; step <= 10; step++) {
    const candidate = mixWith(accentColor, targetMix, step * 0.08)
    accentFg = candidate
    if (contrastRatio(candidate, bgHex) >= 4.5) break
  }
  const accentHover = mixWith(accentColor, targetMix, baseMode === 'dark' ? 0.1 : 0.08)
  const textOnAccent =
    contrastRatio('#ffffff', accentColor) >= contrastRatio('#1f1d1a', accentColor)
      ? '#ffffff'
      : '#1f1d1a'
  return {
    '--accent': accentColor,
    '--accent-hover': accentHover,
    '--accent-fg': accentFg,
    '--accent-soft': `rgba(${r}, ${g}, ${b}, 0.12)`,
    '--accent-soft-strong': `rgba(${r}, ${g}, ${b}, 0.2)`,
    '--accent-border': `rgba(${r}, ${g}, ${b}, 0.38)`,
    '--icon-accent': accentColor,
    '--text-on-accent': textOnAccent
  }
}
