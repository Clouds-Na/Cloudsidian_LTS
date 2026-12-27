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
  /** false 表示只持久化占位、暂不在设置面板渲染（面板可见项数不受其影响） */
  visibleInPanel: boolean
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
  return typeof v === 'string' && v.trim().length > 0 && v.length <= 80
}

function isAccentColorValue(v: unknown): v is string | null {
  return v === null || (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v))
}

function buildDefaults(): AppSettings {
  const out: Record<string, unknown> = {}
  for (const item of SETTINGS_SCHEMA) {
    out[item.key] = item.defaultValue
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
    name: '界面明暗外观（主题框架占位）',
    desc: '默认为 Claude 暖纸浅色；也可一键切到暖墨深色预览后续主题切换效果。即改即生效并自动持久化，重启后保持。',
    defaultValue: 'light',
    visibleInPanel: true,
    choices: [
      { value: 'light', label: 'Claude 暖纸浅色（默认）' },
      { value: 'dark', label: '暖墨深色（框架占位）' }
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
    name: '当前主题包 ID（内部占位）',
    desc: '主题包标识，第 4 阶段 F-60 解冻主题下拉时再显示到设置面板。',
    defaultValue: 'builtin-claude',
    visibleInPanel: false,
    choices: [{ value: 'builtin-claude', label: 'Claude 默认主题' }],
    validate: isThemeIdValue
  },
  {
    key: 'accentColor',
    group: 'appear',
    kind: 'select',
    name: '主题点缀色覆盖（内部占位）',
    desc: '主题色色盘覆盖值（#RRGGBB 或 null），F-60 色盘功能解冻时开放 UI。',
    defaultValue: null,
    visibleInPanel: false,
    validate: isAccentColorValue
  }
]

export const DEFAULT_SETTINGS: AppSettings = buildDefaults()

export function getVisibleSettingsSchema(): SettingSchemaItem[] {
  return SETTINGS_SCHEMA.filter((item) => item.visibleInPanel)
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
  const out: Record<string, unknown> = { ...DEFAULT_SETTINGS }
  const src = isPlainObject(raw) ? raw : {}
  for (const item of SETTINGS_SCHEMA) {
    const candidate = item.fromRaw ? item.fromRaw(src) : src[item.key]
    if (item.validate(candidate)) {
      out[item.key] = candidate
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
