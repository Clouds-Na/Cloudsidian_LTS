// 共享契约层 · 设置项类型与纯常量（F-40 起）：禁止 import Node / Electron / Vue 运行时模块
// 本文件为纯叶子模块：不 import / re-export settingsSchema，避免循环依赖（F-80-1）

export type DefaultExpandMode = 'level1' | 'level2' | 'all' | 'none'
export type QuoteRevealMode = 'block' | 'line'
/** 搜索分组标题点击行为（F-56）：collapse 只展开/收起；expandAndJump 展开跳第一处·收起不跳；openOnly 仅打开不改折叠 */
export type SearchGroupClickBehavior = 'collapse' | 'expandAndJump' | 'openOnly'
/** 基础明暗基调（F-80-1 由 colorMode 迁移为 baseMode；F-60 扩展 system 跟随系统）：light 浅色 / dark 深色 / system 跟随系统 */
export type BaseMode = 'light' | 'dark' | 'system'

/** 持久化设置字段（自 F-60 起共 15 个存储字段：12 个面板可见设置大项 + themeId / accentColor / enabledSnippets 三个由主题专用区块渲染的持久化字段；默认值与校验由 settingsSchema.ts 统一驱动） */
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
  /** 引用块 > 符号显示范围（F-52，默认 'line' 仅当前光标所在行显示） */
  quoteRevealMode: QuoteRevealMode
  /** 全局搜索分组标题整行点击行为（F-56，默认 'collapse' 只展开/收起） */
  searchGroupClickBehavior: SearchGroupClickBehavior
  /** 基础明暗基调：'light' 默认浅色 / 'dark' 深色 / 'system' 跟随系统（替代旧 colorMode 字段） */
  baseMode: BaseMode
  /** 当前主题包 ID（内置 4 套或 'ext:文件名.css'；visibleInPanel:false 由主题专用下拉渲染） */
  themeId: string
  /** 主题点缀色覆盖：null 表示用主题自带色，否则 #RRGGBB（visibleInPanel:false 由色盘渲染） */
  accentColor: string | null
  /** 已启用的个人 CSS 片段文件名数组（F-60 第 15 个持久化字段，visibleInPanel:false 由片段开关列表渲染） */
  enabledSnippets: string[]
}

export const AUTOSAVE_DELAY_CHOICES_MS = [500, 1000, 2000, 3000] as const

export const DEFAULT_EXPAND_MODES = ['level1', 'level2', 'all', 'none'] as const

export const QUOTE_REVEAL_MODES = ['line', 'block'] as const

export const SEARCH_GROUP_CLICK_BEHAVIORS = ['collapse', 'expandAndJump', 'openOnly'] as const

export const BASE_MODES = ['light', 'dark', 'system'] as const
