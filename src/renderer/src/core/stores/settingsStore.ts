// 界面层核心 · settingsStore（设置状态唯一来源与持久化动作，F-80-2）
import { reactive } from 'vue'
import { DEFAULT_SETTINGS, SETTINGS_SCHEMA } from '../../../../shared/settingsSchema'
import type { AppSettings } from '../../../../shared/settings'
import { themeEngine } from '../theme/themeEngine'
import { errMsg } from '../errors'
import { showToast, uiState } from './uiStore'
import { appEvents } from '../events/appEvents'

export const settingsState = reactive<AppSettings>({ ...DEFAULT_SETTINGS })

function snapshotSettings(): AppSettings {
  const target = settingsState as unknown as Record<keyof AppSettings, unknown>
  const out: Record<string, unknown> = {}
  for (const item of SETTINGS_SCHEMA) {
    out[item.key] = target[item.key]
  }
  return out as unknown as AppSettings
}

export function applySettingsToWorkspace(s: AppSettings): void {
  const target = settingsState as unknown as Record<keyof AppSettings, unknown>
  for (const item of SETTINGS_SCHEMA) {
    target[item.key] = s[item.key]
  }
  // 主题引擎内部带签名缓存：未变化时不重复改 DOM；切主题零 CM 事务
  themeEngine.apply({
    baseMode: s.baseMode,
    themeId: s.themeId,
    accentColor: s.accentColor
  })
}

export async function updateSettingAction(patch: Partial<AppSettings>): Promise<boolean> {
  const prev = snapshotSettings()
  const delayChanged =
    patch.autosaveDelayMs !== undefined && patch.autosaveDelayMs !== prev.autosaveDelayMs
  applySettingsToWorkspace({ ...prev, ...patch })
  if (delayChanged) appEvents.emit('settings:applied', { patch, all: snapshotSettings() })

  try {
    await window.api.saveSettings(patch)
    return true
  } catch (e) {
    const cur = snapshotSettings()
    const rollback: Partial<AppSettings> = {}
    for (const k of Object.keys(patch) as Array<keyof AppSettings>) {
      if (cur[k] === patch[k]) {
        ;(rollback as Record<string, unknown>)[k] = prev[k]
      }
    }
    applySettingsToWorkspace({ ...cur, ...rollback })
    if (rollback.autosaveDelayMs !== undefined)
      appEvents.emit('settings:applied', { patch: rollback, all: snapshotSettings() })
    uiState.errorText = '设置保存失败：' + errMsg(e)
    return false
  }
}

export async function resetSettingsAction(): Promise<boolean> {
  const ok = await updateSettingAction({ ...DEFAULT_SETTINGS })
  if (ok) showToast('已恢复默认设置（不影响侧栏宽度与最近打开记录）')
  return ok
}
