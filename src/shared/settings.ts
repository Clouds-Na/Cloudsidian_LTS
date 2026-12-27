// 共享契约层 · 设置项类型与纯常量（F-40 起）：禁止 import Node / Electron / Vue 运行时模块

export type DefaultExpandMode = 'level1' | 'level2' | 'all' | 'none'
export type QuoteRevealMode = 'block' | 'line'
/** 搜索分组标题点击行为（F-56）：collapse 只展开/收起；expandAndJump 展开跳第一处·收起不跳；openOnly 仅打开不改折叠 */
export type SearchGroupClickBehavior = 'collapse' | 'expandAndJump' | 'openOnly'
/** 界面明暗外观（F-75 主题框架占位）：light 为 Claude 暖纸浅色（默认），dark 为 Claude 暖墨深色 */
export type ColorMode = 'light' | 'dark'

/** 设置面板当前共 12 项（F-40 首批 9 项 + F-52 引用块显示范围 + F-56 搜索分组标题点击行为 + F-75 明暗外观；扁平结构） */
export interface AppSettings {
  /** 实时预览（Live Preview）开关；false 为源码模式，与副栏模式按钮同步 */
  livePreviewEnabled: boolean
  /** 编辑器自动软换行 */
  lineWrapEnabled: boolean
  /** 自动保存延迟（毫秒）：500 / 1000 / 2000 / 3000 */
  autosaveDelayMs: number
  /** 文件树缩进引导竖线显示开关 */
  showTreeGuides: boolean
  /** 路径面包屑副栏显示开关（隐藏时模式按钮自动挪到顶栏右侧窗口按钮左边） */
  showBreadcrumb: boolean
  /** 文件树小箭头展开/收起旋转过渡动画开关 */
  treeArrowAnim: boolean
  /** 目录树默认展开层数（仅启动与正式切仓库时生效） */
  defaultExpandMode: DefaultExpandMode
  /** 重启软件时是否自动恢复上次最后激活的笔记 */
  restoreLastNote: boolean
  /** Ctrl+P 空输入时是否优先显示最近打开列表 */
  quickOpenRecent: boolean
  /** 引用块 > 符号显示范围（F-52，用户定稿默认 'line' 仅当前光标所在行显示） */
  quoteRevealMode: QuoteRevealMode
  /** 全局搜索分组标题整行点击行为（F-56，默认 'collapse' 只展开/收起） */
  searchGroupClickBehavior: SearchGroupClickBehavior
  /** 界面明暗外观（F-75 框架占位）：默认 'light' Claude 暖纸浅色，'dark' 为暖墨深色占位变体 */
  colorMode: ColorMode
}

export const DEFAULT_SETTINGS: AppSettings = {
  livePreviewEnabled: true,
  lineWrapEnabled: true,
  autosaveDelayMs: 1000,
  showTreeGuides: true,
  showBreadcrumb: true,
  treeArrowAnim: true,
  defaultExpandMode: 'level1',
  restoreLastNote: true,
  quickOpenRecent: true,
  quoteRevealMode: 'line',
  searchGroupClickBehavior: 'collapse',
  colorMode: 'light'
}

export const AUTOSAVE_DELAY_CHOICES_MS = [500, 1000, 2000, 3000] as const

export const DEFAULT_EXPAND_MODES = ['level1', 'level2', 'all', 'none'] as const

export const QUOTE_REVEAL_MODES = ['line', 'block'] as const

export const SEARCH_GROUP_CLICK_BEHAVIORS = ['collapse', 'expandAndJump', 'openOnly'] as const

export const COLOR_MODES = ['light', 'dark'] as const
