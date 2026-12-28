import type { BaseMode } from '../../../../shared/settings'

/** 主题包描述：Token 变量表（浅/深两套）+ 可选附加 CSS 文本（外部 CSS 主题主要走 cssText） */
export interface ThemePack {
  id: string
  name: string
  kind: 'builtin' | 'external-css'
  /** 该主题包自身的浅/深基调属性（仅描述主题包本身，不是用户请求的三档 baseMode） */
  baseMode: 'light' | 'dark'
  tokens: {
    light: Record<string, string>
    dark: Record<string, string>
  }
  /** 外部 CSS 主题原文或附加样式（内联注入第 2 层，不走 <link>、不执行 JS） */
  cssText?: string
}

/** 外部调用传入的原始参数（baseMode 可为用户选择的 'light' | 'dark' | 'system'） */
export interface ThemeApplyParams {
  baseMode: BaseMode
  themeId: string
  accentColor: string | null
  /** 当前启用的个人 CSS 片段文件名（可选，注入第 4 层 cs-snippets） */
  enabledSnippets?: string[]
}

/** 引擎解析后实际生效的参数（baseMode 已解析成确定的 light / dark，绝不把 system 传给 Token 查找） */
export interface ResolvedThemeParams {
  baseMode: 'light' | 'dark'
  themeId: string
  accentColor: string | null
  enabledSnippets: string[]
}
