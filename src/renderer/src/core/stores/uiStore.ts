// 界面层核心 · uiStore（UI 弹窗/toast/焦点/错误条最底层状态与动作，F-80-2）
import { reactive } from 'vue'

export type SettingsCategoryId = 'editor' | 'appear' | 'vault'

export const uiState = reactive({
  /** 设置面板弹窗是否打开（供全局快捷键隔离守卫使用） */
  settingsOpen: false,
  /** 全局错误提示条文本 */
  errorText: ''
})

export const quickOpenState = reactive({
  visible: false
})

/** 设置弹窗目标分类导航请求（F-60：从快切浮层「打开完整主题设置」直达 appear 分类） */
export const settingsNavState = reactive({
  requestedCategory: '' as '' | SettingsCategoryId
})

/** F-60 外观专用弹层状态（统一管理互斥与 Esc 层级） */
export const appearanceUiState = reactive({
  /** 组合小太阳右侧箭头的主题快切浮层 */
  topQuickOpen: false,
  /** 已安装主题管理子弹窗 */
  manageThemesOpen: false
})

export function toggleTopQuickOpen(): void {
  appearanceUiState.topQuickOpen = !appearanceUiState.topQuickOpen
}

export function closeTopQuickOpen(): void {
  appearanceUiState.topQuickOpen = false
}

export function openManageThemes(): void {
  appearanceUiState.manageThemesOpen = true
}

export function closeManageThemes(): void {
  appearanceUiState.manageThemesOpen = false
}

export const toastState = reactive({
  text: '',
  visible: false
})

let toastTimer: ReturnType<typeof setTimeout> | null = null

export function showToast(text: string): void {
  toastState.text = text
  toastState.visible = true
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toastState.visible = false
    toastTimer = null
  }, 2600)
}

let editorFocusHandler: (() => void) | null = null

export function registerEditorFocusHandler(fn: (() => void) | null): void {
  editorFocusHandler = fn
}

export function focusEditor(): void {
  editorFocusHandler?.()
}

export function toggleQuickOpen(): void {
  quickOpenState.visible = !quickOpenState.visible
  if (!quickOpenState.visible) focusEditor()
  else closeTopQuickOpen()
}

export function closeQuickOpen(): void {
  quickOpenState.visible = false
  focusEditor()
}

export const dialogState = reactive({
  visible: false,
  mode: 'input' as 'input' | 'confirm',
  title: '',
  message: '',
  defaultValue: '',
  confirmText: '确定',
  cancelText: '取消',
  cancelButtonValue: null as string | null,
  dismissValue: null as string | null,
  resolver: null as ((value: string | null) => void) | null
})

export function askInput(title: string, defaultValue = '', message = ''): Promise<string | null> {
  return new Promise((resolve) => {
    dialogState.mode = 'input'
    dialogState.title = title
    dialogState.message = message
    dialogState.defaultValue = defaultValue
    dialogState.confirmText = '确定'
    dialogState.cancelText = '取消'
    dialogState.cancelButtonValue = null
    dialogState.dismissValue = null
    dialogState.visible = true
    dialogState.resolver = resolve
  })
}

export function askConfirm(title: string, message: string): Promise<boolean> {
  return new Promise((resolve) => {
    dialogState.mode = 'confirm'
    dialogState.title = title
    dialogState.message = message
    dialogState.defaultValue = ''
    dialogState.confirmText = '移入回收站'
    dialogState.cancelText = '取消'
    dialogState.cancelButtonValue = null
    dialogState.dismissValue = null
    dialogState.visible = true
    dialogState.resolver = (v) => resolve(v !== null)
  })
}

export function resolveDialog(value: string | null): void {
  const resolver = dialogState.resolver
  dialogState.visible = false
  dialogState.resolver = null
  if (resolver) resolver(value)
}

/** 幂等打开设置弹窗（可选指定分类直达；不会像 toggleSettings 那样在已打开时误关） */
export function openSettings(category?: SettingsCategoryId): void {
  quickOpenState.visible = false // 不与快速找浮层叠罗汉
  closeTopQuickOpen()
  if (category) settingsNavState.requestedCategory = category
  uiState.settingsOpen = true
}

export function closeSettings(): void {
  if (!uiState.settingsOpen) {
    closeManageThemes()
    closeTopQuickOpen()
    return
  }
  uiState.settingsOpen = false
  closeManageThemes()
  closeTopQuickOpen()
  focusEditor()
}

export function toggleSettings(): void {
  if (uiState.settingsOpen) closeSettings()
  else openSettings()
}
