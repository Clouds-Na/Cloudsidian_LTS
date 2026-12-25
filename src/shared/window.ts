// 共享契约层 · 自绘窗口标题栏控制 IPC 频道与类型（F-57）：纯类型与字符串常量

export const WINDOW_IPC = {
  minimize: 'window:minimize',
  toggleMaximize: 'window:toggleMaximize',
  close: 'window:close',
  isMaximized: 'window:isMaximized',
  maximizeChanged: 'window:maximizeChanged'
} as const

export interface WindowControlApi {
  /** 最小化当前窗口 */
  minimizeWindow: () => Promise<void>
  /** 在最大化与普通状态之间切换当前窗口 */
  toggleMaximizeWindow: () => Promise<void>
  /** 关闭当前软件窗口（与系统原生关闭按钮一致，触发 close 事件保存 F-37 窗口记忆） */
  closeWindow: () => Promise<void>
  /** 查询当前窗口是否处于最大化状态（供顶栏挂载时初始化图标） */
  isWindowMaximized: () => Promise<boolean>
  /** 订阅窗口最大化/还原状态变化（主进程推送），返回取消订阅函数 */
  onWindowMaximizeChanged: (callback: (isMaximized: boolean) => void) => () => void
}
