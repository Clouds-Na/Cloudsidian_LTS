import type { BaseMode } from '../../../../shared/settings'

/** 主题包描述：Token 变量表（浅/深两套）+ 未来外部主题的附加 CSS 文本 */
export interface ThemePack {
  id: string
  name: string
  kind: 'builtin' | 'external-css'
  /** 该主题归属的默认底色基调 */
  baseMode: BaseMode
  tokens: {
    light: Record<string, string>
    dark: Record<string, string>
  }
  /** 预留 F-60 外部主题 CSS 原文（内联注入，不走 link；仅接受 CSS 不执行 JS） */
  cssText?: string
}

export interface ThemeApplyParams {
  baseMode: BaseMode
  themeId: string
  accentColor: string | null
}
