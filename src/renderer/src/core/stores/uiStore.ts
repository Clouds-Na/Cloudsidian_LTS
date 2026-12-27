// 界面层核心 · uiStore（UI 弹窗/toast/焦点/错误条最底层状态与动作，F-80-2）
import { reactive } from 'vue'

export const uiState = reactive({
  /** 设置面板弹窗是否打开（供全局快捷键隔离守卫使用） */
  settingsOpen: false,
  /** 全局错误提示条文本 */
  errorText: ''
})

export const quickOpenState = reactive({
  visible: false
})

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

function openSettings(): void {
  quickOpenState.visible = false // 不与快速找浮层叠罗汉
  uiState.settingsOpen = true
}

export function closeSettings(): void {
  if (!uiState.settingsOpen) return
  uiState.settingsOpen = false
  focusEditor()
}

export function toggleSettings(): void {
  if (uiState.settingsOpen) closeSettings()
  else openSettings()
}
