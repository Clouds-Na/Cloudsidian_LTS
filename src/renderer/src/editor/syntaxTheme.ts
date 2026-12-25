// 界面层 · 代码块语法高亮「占位语义色表」（F-59）
// 用户 2026-12-25 拍板：当前颜色与主题只是占位符，配色默认采用 VS Code Dark+ 风格、由 AI 直接选定无需逐项问用户；
// 到 V4.0.0（需求 F-60）做主题切换系统时，由主题系统整体替换本表（或按角色注入新色表）即可。
// 因此：编辑器代码高亮相关颜色统一在这里按「角色语义」定义，不要散落在扫描/匹配逻辑里写魔法色值。

export interface SyntaxTokenColors {
  /** 编程语言关键字（def/class/if/return 等，及句首 match/case） */
  keyword: string
  /** 字符串字面量（单双引号、三引号跨行、f-string 整段） */
  string: string
  /** 单行注释（# 到行尾） */
  comment: string
  /** 数字字面量（整数、浮点、进制、科学计数） */
  number: string
  /** 常量字面量（Python True / False / None） */
  constant: string
  /** 语言特殊变量与装饰器（Python self、@装饰器） */
  special: string
  /** 代码块左上角语言角标文字颜色（沿用既有 F-23 灰色角标色） */
  codeBlockLangBadge: string
}

/** 当前默认占位配色：方案 C（VS Code Dark+ 经典深色风） */
export const DEFAULT_SYNTAX_TOKEN_COLORS: SyntaxTokenColors = {
  keyword: '#569cd6',
  string: '#ce9178',
  comment: '#6a9955',
  number: '#b5cea8',
  constant: '#569cd6',
  special: '#4fc1ff',
  codeBlockLangBadge: '#9b98b5'
}
