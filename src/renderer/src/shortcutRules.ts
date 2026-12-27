// 界面层纯规则 · 全局快捷键决策（F-80-3）：零 import、零 DOM、零 Vue 依赖，可在 Node 中穷举真值表单测
// 行为口径逐字还原原 App.vue 的 onCaptureKeydown / onGlobalKeydown：
//   1) preventDefault / stopPropagation 与是否执行动作分离（弹窗打开时 Ctrl+P/Ctrl+B/Ctrl+W/Ctrl+Tab 仍先拦截默认，只是不执行动作）；
//   2) 保留原守卫细节：Ctrl+W 不排 shiftKey，Ctrl+Tab 只看 ctrlKey（非 metaKey），Ctrl+S 不排 shift/alt 且仅在设置关闭时执行，Ctrl+P 仅看 settingsOpen。

export interface ShortcutKeyEvent {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}

export interface ShortcutUiContext {
  settingsOpen: boolean
  dialogVisible: boolean
  quickOpenVisible: boolean
}

export type ShortcutAction =
  | { type: 'toggleSettings' }
  | { type: 'openGlobalSearch' }
  | { type: 'toggleQuickOpen' }
  | { type: 'toggleSidebarCollapsed' }
  | { type: 'closeActiveTab' }
  | { type: 'cycleTab'; direction: 1 | -1 }
  | { type: 'saveActiveNote' }

export interface ShortcutDecision {
  preventDefault: boolean
  stopPropagation: boolean
  /** null 表示「已拦截浏览器默认行为，但当前弹窗守卫下不触发任何动作」 */
  action: ShortcutAction | null
}

function hasMod(e: ShortcutKeyEvent): boolean {
  return e.ctrlKey || e.metaKey
}

function noModalOpen(ctx: ShortcutUiContext): boolean {
  return !ctx.dialogVisible && !ctx.quickOpenVisible && !ctx.settingsOpen
}

/** 捕获阶段快捷键（window keydown capture）：拦截系统默认并 stopPropagation */
export function resolveCaptureShortcut(
  e: ShortcutKeyEvent,
  ctx: ShortcutUiContext
): ShortcutDecision | null {
  // Ctrl+,：开关设置面板（设置开着时也能用它直接关闭）
  if (hasMod(e) && !e.shiftKey && !e.altKey && e.key === ',') {
    return { preventDefault: true, stopPropagation: true, action: { type: 'toggleSettings' } }
  }

  // Ctrl+Shift+F：打开左栏全局正文搜索并聚焦输入框（设置/确认弹窗/快速找浮层开着时不叠层触发）
  if (hasMod(e) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
    return {
      preventDefault: true,
      stopPropagation: true,
      action: noModalOpen(ctx) ? { type: 'openGlobalSearch' } : null
    }
  }

  // Ctrl+P：设置弹窗打开期间忽略，不叠快速找浮层（QuickOpen 自身开着时按 Ctrl+P 仍可 toggle 关闭）
  if (hasMod(e) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') {
    return {
      preventDefault: true,
      stopPropagation: true,
      action: ctx.settingsOpen ? null : { type: 'toggleQuickOpen' }
    }
  }

  // Ctrl+B：切换左侧栏显示（三无守卫下执行）
  if (hasMod(e) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
    return {
      preventDefault: true,
      stopPropagation: true,
      action: noModalOpen(ctx) ? { type: 'toggleSidebarCollapsed' } : null
    }
  }

  // Ctrl+W：任何弹窗状态下都拦截默认「关闭整个窗口」行为；仅在无弹窗时关闭当前标签（保留原 !e.altKey、未排 shiftKey）
  if (hasMod(e) && !e.altKey && e.key.toLowerCase() === 'w') {
    return {
      preventDefault: true,
      stopPropagation: true,
      action: noModalOpen(ctx) ? { type: 'closeActiveTab' } : null
    }
  }

  // Ctrl+Tab / Ctrl+Shift+Tab：先拦截默认再按弹窗状态决定是否循环切标签（原条件仅 e.ctrlKey，非 metaKey）
  if (e.ctrlKey && !e.altKey && e.key === 'Tab') {
    return {
      preventDefault: true,
      stopPropagation: true,
      action: noModalOpen(ctx) ? { type: 'cycleTab', direction: e.shiftKey ? -1 : 1 } : null
    }
  }

  return null
}

/** 冒泡阶段快捷键（window keydown bubble）：只 preventDefault 不 stopPropagation */
export function resolveBubbleShortcut(
  e: ShortcutKeyEvent,
  ctx: ShortcutUiContext
): ShortcutDecision | null {
  if (!ctx.settingsOpen && hasMod(e) && e.key.toLowerCase() === 's') {
    return { preventDefault: true, stopPropagation: false, action: { type: 'saveActiveNote' } }
  }
  // 浮层打开期间兜底拦截 Esc 默认行为（关闭动作由 QuickOpen 自身监听处理）
  if (e.key === 'Escape' && ctx.quickOpenVisible) {
    return { preventDefault: true, stopPropagation: false, action: null }
  }
  return null
}
