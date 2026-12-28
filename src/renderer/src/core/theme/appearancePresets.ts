// 外观 UI 共享预设常量（F-60）：主题设置区块与组合小太阳快切浮层共用同一组色盘与明暗三档选项
import type { BaseMode } from '../../../../shared/settings'

export interface AccentPresetItem {
  label: string
  value: string
}

/** 定稿 6 个预设强调色圆点 */
export const ACCENT_PRESET_COLORS: readonly AccentPresetItem[] = [
  { label: '陶土橘', value: '#d97757' },
  { label: '紫霄紫', value: '#7c68ee' },
  { label: '海盐蓝', value: '#3b82c4' },
  { label: '翡翠绿', value: '#3d8f68' },
  { label: '蔷薇粉', value: '#d9578a' },
  { label: '琥珀金', value: '#d99a2b' }
]

export const BASE_MODE_OPTIONS: ReadonlyArray<{ value: BaseMode; label: string }> = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' }
]
