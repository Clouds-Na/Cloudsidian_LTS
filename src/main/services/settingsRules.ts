// 业务层 · 设置项规范化与合并纯规则（F-40 / F-52，纯 TS，不 import Electron / fs，可在 Node 直接单测）
import {
  AUTOSAVE_DELAY_CHOICES_MS,
  COLOR_MODES,
  DEFAULT_EXPAND_MODES,
  DEFAULT_SETTINGS,
  QUOTE_REVEAL_MODES,
  SEARCH_GROUP_CLICK_BEHAVIORS
} from '../../shared/settings'
import type { AppSettings } from '../../shared/settings'

const KNOWN_KEYS = new Set<string>(Object.keys(DEFAULT_SETTINGS))

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isValidDelay(v: unknown): v is number {
  return typeof v === 'number' && (AUTOSAVE_DELAY_CHOICES_MS as readonly number[]).includes(v)
}

function isValidExpandMode(v: unknown): boolean {
  return typeof v === 'string' && (DEFAULT_EXPAND_MODES as readonly string[]).includes(v)
}

function isValidQuoteRevealMode(v: unknown): boolean {
  return typeof v === 'string' && (QUOTE_REVEAL_MODES as readonly string[]).includes(v)
}

function isValidSearchGroupClickBehavior(v: unknown): boolean {
  return typeof v === 'string' && (SEARCH_GROUP_CLICK_BEHAVIORS as readonly string[]).includes(v)
}

function isValidColorMode(v: unknown): v is 'light' | 'dark' {
  return typeof v === 'string' && (COLOR_MODES as readonly string[]).includes(v)
}

function isFieldValueValid(key: string, value: unknown): boolean {
  if (key === 'colorMode') return isValidColorMode(value)
  if (key === 'autosaveDelayMs') return isValidDelay(value)
  if (key === 'defaultExpandMode') return isValidExpandMode(value)
  if (key === 'quoteRevealMode') return isValidQuoteRevealMode(value)
  if (key === 'searchGroupClickBehavior') return isValidSearchGroupClickBehavior(value)
  return typeof value === 'boolean'
}

/**
 * 读盘/外部输入宽容规范化：先填默认值，只接受类型与取值都合法的已知字段；
 * 单个字段损坏只回退该字段默认值（quoteRevealMode 默认 'line'），不牵连其他合法字段。
 */
export function normalizeSettings(raw: unknown): AppSettings {
  const out: AppSettings = { ...DEFAULT_SETTINGS }
  if (!isPlainObject(raw)) return out

  if (typeof raw.livePreviewEnabled === 'boolean') out.livePreviewEnabled = raw.livePreviewEnabled
  if (typeof raw.lineWrapEnabled === 'boolean') out.lineWrapEnabled = raw.lineWrapEnabled
  if (isValidDelay(raw.autosaveDelayMs)) out.autosaveDelayMs = raw.autosaveDelayMs
  if (typeof raw.showTreeGuides === 'boolean') out.showTreeGuides = raw.showTreeGuides
  if (typeof raw.showBreadcrumb === 'boolean') out.showBreadcrumb = raw.showBreadcrumb
  if (typeof raw.treeArrowAnim === 'boolean') out.treeArrowAnim = raw.treeArrowAnim
  if (isValidExpandMode(raw.defaultExpandMode)) {
    out.defaultExpandMode = raw.defaultExpandMode as AppSettings['defaultExpandMode']
  }
  if (typeof raw.restoreLastNote === 'boolean') out.restoreLastNote = raw.restoreLastNote
  if (typeof raw.quickOpenRecent === 'boolean') out.quickOpenRecent = raw.quickOpenRecent
  if (isValidQuoteRevealMode(raw.quoteRevealMode)) {
    out.quoteRevealMode = raw.quoteRevealMode as AppSettings['quoteRevealMode']
  }
  if (isValidSearchGroupClickBehavior(raw.searchGroupClickBehavior)) {
    out.searchGroupClickBehavior =
      raw.searchGroupClickBehavior as AppSettings['searchGroupClickBehavior']
  }
  if (isValidColorMode(raw.colorMode)) {
    out.colorMode = raw.colorMode
  }
  return out
}

/**
 * 校验并提取「干净的部分设置补丁」（只含 patch 里实际传入的合法已知键）：
 * 已知键值非法立即抛错（整批拒绝，不返回半个补丁），未知键忽略。
 * 调用方把这个部分补丁交给串行队列合并，才能保证并发写不同键时互不带入旧全量快照覆盖对方。
 */
export function sanitizeSettingsPatch(patch: unknown): Partial<AppSettings> {
  if (!isPlainObject(patch)) {
    throw new Error('设置参数必须是一个对象')
  }
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(patch)) {
    if (!KNOWN_KEYS.has(k)) continue // 忽略未知键（向前兼容）
    if (!isFieldValueValid(k, v)) {
      throw new Error(`设置项「${k}」的值不合法`)
    }
    clean[k] = v
  }
  return clean as Partial<AppSettings>
}

/** 内存合并纯函数（用于单测与纯内存合并）：返回完整规范化的 AppSettings */
export function mergeSettingsPatch(current: AppSettings, patch: unknown): AppSettings {
  const clean = sanitizeSettingsPatch(patch)
  return normalizeSettings({ ...current, ...clean })
}
