// 界面层 · 代码块语法高亮「语义色表」（F-59 建立；F-75 起改为引用 themeTokens.css 中的角色变量）
// 43 个语言标签的高亮角色类（.lp-code-*）统一读取这里导出的字符串，在浏览器渲染层解析为当前明暗主题对应的 CSS 变量。
// 因此切换 data-theme 时 43 种语言与内嵌 script/style 同步换色，语言扫描器零改动；后续主题框架只需替换变量表。

export interface SyntaxTokenColors {
  /** 编程语言关键字 */
  keyword: string
  /** 字符串字面量 */
  string: string
  /** 注释 */
  comment: string
  /** 数字字面量 */
  number: string
  /** 常量字面量 */
  constant: string
  /** 特殊变量与装饰器 */
  special: string
  /** 代码块左上角语言角标文字颜色 */
  codeBlockLangBadge: string
}

/** 变量化语义色引用：具体色值定义在 src/renderer/src/assets/themeTokens.css 的 --syn-code-* / --syn-badge */
export const DEFAULT_SYNTAX_TOKEN_COLORS: SyntaxTokenColors = {
  keyword: 'var(--syn-code-kw)',
  string: 'var(--syn-code-str)',
  comment: 'var(--syn-code-cmt)',
  number: 'var(--syn-code-num)',
  constant: 'var(--syn-code-const)',
  special: 'var(--syn-code-special)',
  codeBlockLangBadge: 'var(--syn-badge)'
}
