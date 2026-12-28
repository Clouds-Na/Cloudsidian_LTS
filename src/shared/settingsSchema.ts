// 共享契约层 · 声明式设置 Schema（F-80-1）：一份声明同时驱动默认值、校验、规范化、设置面板项与下拉类型转换
// 纯 TS、零 Node / Electron / Vue 依赖，主进程与渲染进程均可直接 import 并在 Node 单测
import {
  AUTOSAVE_DELAY_CHOICES_MS,
  BASE_MODES,
  DEFAULT_EXPAND_MODES,
  QUOTE_REVEAL_MODES,
  SEARCH_GROUP_CLICK_BEHAVIORS
} from './settings'
import type { AppSettings } from './settings'
import { isValidEnabledSnippetsArray, normalizeEnabledSnippetsFromRaw } from './appearance'

export type SettingsGroupId = 'editor' | 'appear' | 'vault'

export interface SchemaChoice {
  /** 用于 <option :value> 的字符串值 */
  value: string
  label: string
}

export interface SettingSchemaItem {
  key: keyof AppSettings
  group: SettingsGroupId
  kind: 'switch' | 'select'
  name: string
  desc: string
  defaultValue: AppSettings[keyof AppSettings]
  /** false 表示不进入通用设置列表渲染（面板可见大项计数见 getVisibleSettingsSchema） */
  visibleInPanel: boolean
  /** true 表示属于面板可见大项、但由主题专用区块渲染，不进通用 v-for 循环（F-60 baseMode 明暗胶囊） */
  inCustomSection?: boolean
  choices?: SchemaChoice[]
  /** 严格合法性校验（读盘宽容回退与写盘补丁拒绝共用） */
  validate: (v: unknown) => boolean
  /** 读盘时提取候选值（默认取 raw[key]；可用于兼容迁移旧字段） */
  fromRaw?: (raw: Record<string, unknown>) => unknown
  /** select 控件把字符串 value 解析回真实类型（默认原样字符串），解析后仍须过 validate */
  parseSelect?: (raw: string) => unknown
}

function isBool(v: unknown): v is boolean {
  return typeof v === 'boolean'
}

function isValidAutosaveDelay(v: unknown): v is number {
  return typeof v === 'number' && (AUTOSAVE_DELAY_CHOICES_MS as readonly number[]).includes(v)
}

function inStringList(list: readonly string[]): (v: unknown) => boolean {
  return (v: unknown): boolean => typeof v === 'string' && list.includes(v)
}

function isThemeIdValue(v: unknown): v is string {
  // 兼容外部主题 id（'ext:' + 最长 120 字符文件名 = 124 字符），预留余量至 200
  return typeof v === 'string' && v.trim().length > 0 && v.length <= 200
}

function isAccentColorValue(v: unknown): v is string | null {
  return v === null || (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v))
}

export function createDefaultSettings(): AppSettings {
  const out: Record<string, unknown> = {}
  for (const item of SETTINGS_SCHEMA) {
    out[item.key] = Array.isArray(item.defaultValue) ? item.defaultValue.slice() : item.defaultValue
  }
  return out as unknown as AppSettings
}

export const SETTINGS_SCHEMA: readonly SettingSchemaItem[] = [
  {
    key: 'livePreviewEnabled',
    group: 'editor',
    kind: 'switch',
    name: '实时预览（Live Preview）',
    desc: '开启为光标离开隐藏标记的实时预览，关闭为纯源码模式；与副栏（或顶栏右侧）模式按钮保持同步。',
    defaultValue: true,
    visibleInPanel: true,
    validate: isBool
  },
  {
    key: 'lineWrapEnabled',
    group: 'editor',
    kind: 'switch',
    name: '自动软换行',
    desc: '长段落超宽时自动视觉折行（不在磁盘文件里插入换行符）；关闭后长行横向滚动。',
    defaultValue: true,
    visibleInPanel: true,
    validate: isBool
  },
  {
    key: 'autosaveDelayMs',
    group: 'editor',
    kind: 'select',
    name: '自动保存延迟',
    desc: '停止打字后多久自动写入磁盘（手动 Ctrl+S 任何时候都立即保存）。',
    defaultValue: 1000,
    visibleInPanel: true,
    choices: [
      { value: '500', label: '0.5 秒' },
      { value: '1000', label: '1 秒' },
      { value: '2000', label: '2 秒' },
      { value: '3000', label: '3 秒' }
    ],
    validate: isValidAutosaveDelay,
    parseSelect: (raw) => Number(raw)
  },
  {
    key: 'quoteRevealMode',
    group: 'editor',
    kind: 'select',
    name: '引用块 > 显示范围',
    desc: '光标进入引用块时符号的露出方式（行左侧紫色竖线与背景始终保留；默认为仅当前光标所在行显示）。',
    defaultValue: 'line',
    visibleInPanel: true,
    choices: [
      { value: 'line', label: '仅当前光标所在行显示' },
      { value: 'block', label: '整块引用一起显示' }
    ],
    validate: inStringList(QUOTE_REVEAL_MODES)
  },
  {
    key: 'searchGroupClickBehavior',
    group: 'editor',
    kind: 'select',
    name: '搜索分组标题点击',
    desc: '点全局搜索结果分组标题（整行）时的行为；Ctrl+点击组头始终在新标签打开并跳到第一处匹配、不改变折叠。片段列表本身的点击跳转不受此项影响。',
    defaultValue: 'collapse',
    visibleInPanel: true,
    choices: [
      { value: 'collapse', label: '只展开 / 收起该组' },
      { value: 'expandAndJump', label: '展开跳第一处匹配，收起不跳' },
      { value: 'openOnly', label: '仅打开笔记，不改变折叠' }
    ],
    validate: inStringList(SEARCH_GROUP_CLICK_BEHAVIORS)
  },
  {
    key: 'baseMode',
    group: 'appear',
    kind: 'select',
    name: '界面明暗外观',
    desc: '浅色、深色或跟随系统自动切换明暗基底；在「外观与侧栏」顶部主题区块或组合小太阳处修改。',
    defaultValue: 'light',
    visibleInPanel: true,
    inCustomSection: true,
    choices: [
      { value: 'light', label: '浅色' },
      { value: 'dark', label: '深色' },
      { value: 'system', label: '跟随系统' }
    ],
    validate: inStringList(BASE_MODES),
    // 迁移优先级：已有新字段 baseMode 优先；否则读旧字段 colorMode；都没有则走默认 'light'
    fromRaw: (raw) => (raw.baseMode !== undefined ? raw.baseMode : raw.colorMode)
  },
  {
    key: 'showTreeGuides',
    group: 'appear',
    kind: 'switch',
    name: '显示缩进引导竖线',
    desc: '在展开的文件夹小箭头下方显示参考竖线，方便看清文件属于哪个文件夹。',
    defaultValue: true,
    visibleInPanel: true,
    validate: isBool
  },
  {
    key: 'showBreadcrumb',
    group: 'appear',
    kind: 'switch',
    name: '显示路径面包屑副栏',
    desc: '标签栏下方显示「仓库 › 目录 › 笔记.md」副栏；关闭后「实时预览/源码」按钮会自动挪到顶栏右侧窗口按钮左边，不会丢入口。',
    defaultValue: true,
    visibleInPanel: true,
    validate: isBool
  },
  {
    key: 'treeArrowAnim',
    group: 'appear',
    kind: 'switch',
    name: '文件树小箭头旋转动画',
    desc: '展开/收起文件夹时，小箭头是否播放 0.16 秒旋转过渡（关闭则立即切换方向）。',
    defaultValue: true,
    visibleInPanel: true,
    validate: isBool
  },
  {
    key: 'defaultExpandMode',
    group: 'vault',
    kind: 'select',
    name: '目录树默认展开层数',
    desc: '下次启动或切换仓库时默认展开的文件夹层数（不会改动你当前正看着的文件树展开状态）。',
    defaultValue: 'level1',
    visibleInPanel: true,
    choices: [
      { value: 'level1', label: '仅展开第 1 层' },
      { value: 'level2', label: '展开前 2 层' },
      { value: 'all', label: '全部展开' },
      { value: 'none', label: '全部收起' }
    ],
    validate: inStringList(DEFAULT_EXPAND_MODES)
  },
  {
    key: 'restoreLastNote',
    group: 'vault',
    kind: 'switch',
    name: '重启自动恢复上次笔记',
    desc: '完全关闭软件再打开时，自动打开上次最后正在看的那篇笔记；关闭则启动后停在空白工作台（记忆路径仍保留）。',
    defaultValue: true,
    visibleInPanel: true,
    validate: isBool
  },
  {
    key: 'quickOpenRecent',
    group: 'vault',
    kind: 'switch',
    name: 'Ctrl+P 优先显示最近打开',
    desc: '快速找文件浮层刚打开还没输入文字时，列表顶部优先列出最近打开的最多 8 篇笔记。',
    defaultValue: true,
    visibleInPanel: true,
    validate: isBool
  },
  {
    key: 'themeId',
    group: 'appear',
    kind: 'select',
    name: '当前主题包 ID',
    desc: '当前使用的内置或外部主题标识（由主题下拉与管理窗口渲染，不在通用列表重复显示）。',
    defaultValue: 'builtin-claude',
    visibleInPanel: false,
    validate: isThemeIdValue
  },
  {
    key: 'accentColor',
    group: 'appear',
    kind: 'select',
    name: '主题点缀色覆盖',
    desc: '主题色色盘覆盖值（#RRGGBB 或 null，由色盘专用控件渲染）。',
    defaultValue: null,
    visibleInPanel: false,
    validate: isAccentColorValue
  },
  {
    key: 'enabledSnippets',
    group: 'appear',
    kind: 'switch',
    name: '已启用的 CSS 片段',
    desc: '个人 CSS 片段文件名数组（由主题页底部片段折叠卡开关列表渲染，不进入通用列表）。',
    defaultValue: [],
    visibleInPanel: false,
    validate: isValidEnabledSnippetsArray,
    fromRaw: (raw) => normalizeEnabledSnippetsFromRaw(raw.enabledSnippets)
  }
]

export const DEFAULT_SETTINGS: AppSettings = createDefaultSettings()

/** 面板可见设置大项（F-60 起共 12 项：含由主题专用区块渲染的 baseMode） */
export function getVisibleSettingsSchema(): SettingSchemaItem[] {
  return SETTINGS_SCHEMA.filter((item) => item.visibleInPanel)
}

/** 通用 v-for 列表渲染的普通设置行（排除 baseMode 等 inCustomSection 项，F-60 起 appear 组 3 项、全量共 11 行） */
export function getListSettingsSchema(): SettingSchemaItem[] {
  return SETTINGS_SCHEMA.filter((item) => item.visibleInPanel && !item.inCustomSection)
}

export function findSchemaItem(key: string): SettingSchemaItem | undefined {
  return SETTINGS_SCHEMA.find((item) => item.key === key)
}

export function isSchemaFieldValueValid(key: string, value: unknown): boolean {
  const item = findSchemaItem(key)
  return item ? item.validate(value) : false
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** 读盘宽容规范化：只输出 Schema 声明的已知键（自动丢弃旧 colorMode 输出、只迁移进 baseMode），单字段损坏仅该项回默认 */
export function normalizeSettingsBySchema(raw: unknown): AppSettings {
  const out = createDefaultSettings() as unknown as Record<string, unknown>
  const src = isPlainObject(raw) ? raw : {}
  for (const item of SETTINGS_SCHEMA) {
    const candidate = item.fromRaw ? item.fromRaw(src) : src[item.key]
    if (item.validate(candidate)) {
      out[item.key] = Array.isArray(candidate) ? candidate.slice() : candidate
    }
  }
  return out as unknown as AppSettings
}

/**
 * 下拉控件变更生成补丁（纯函数）：按 Schema 的 parseSelect 转真实类型并过 validate；
 * 未声明的 key 或非 select 控件直接抛错——彻底消灭旧代码 else 兜底强转成 defaultExpandMode 的坑。
 */
export function buildSelectPatch(key: string, rawValue: string): Partial<AppSettings> {
  const item = findSchemaItem(key)
  if (!item || item.kind !== 'select') {
    throw new Error(`非下拉设置项或未知设置项：${key}`)
  }
  const parsed = item.parseSelect ? item.parseSelect(rawValue) : rawValue
  if (!item.validate(parsed)) {
    throw new Error(`下拉设置项「${key}」的值不合法：${rawValue}`)
  }
  return { [item.key]: parsed } as Partial<AppSettings>
}
