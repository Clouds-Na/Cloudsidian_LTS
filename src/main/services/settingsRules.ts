// 业务层 · 设置项规范化与合并纯规则（F-80-1 改为由共享 SettingsSchema 单源驱动；纯 TS，可在 Node 直接单测）
import {
  SETTINGS_SCHEMA,
  isSchemaFieldValueValid,
  normalizeSettingsBySchema
} from '../../shared/settingsSchema'
import type { AppSettings } from '../../shared/settings'

const KNOWN_KEYS = new Set<string>(SETTINGS_SCHEMA.map((item) => item.key))

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * 读盘/外部输入宽容规范化：由 Schema 统一循环校验（兼容旧 colorMode → baseMode 迁移），
 * 只输出 Schema 声明的已知字段，单个字段损坏只回退该字段默认值。
 */
export function normalizeSettings(raw: unknown): AppSettings {
  return normalizeSettingsBySchema(raw)
}

/**
 * 校验并提取「干净的部分设置补丁」（只含 patch 里实际传入的合法已知键）：
 * 已知键值非法立即抛错（整批拒绝，不返回半个补丁），未知键忽略。
 */
export function sanitizeSettingsPatch(patch: unknown): Partial<AppSettings> {
  if (!isPlainObject(patch)) {
    throw new Error('设置参数必须是一个对象')
  }
  const clean: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(patch)) {
    if (!KNOWN_KEYS.has(k)) continue // 忽略未知键（含历史遗留 colorMode 写入）
    if (!isSchemaFieldValueValid(k, v)) {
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
