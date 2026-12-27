// 跨域查询/命令服务端口（F-80-2）：底层 Store 只依赖这里的函数签名，由 bootstrapCore 在启动时注入实现，杜绝反向 import
import type { DefaultExpandMode } from '../../../shared/settings'

export interface OpenTabDraftOverride {
  fullPath: string
  content: string
  name: string
}

export const appPorts = {
  /** 提供当前仓库根路径（供搜索丢弃切仓库前的过期慢响应） */
  getRootPath: null as null | (() => string | null),
  /** 提供当前自动保存延迟毫秒数（供 tabsStore 定时器读取而不 import settingsStore） */
  getAutosaveDelayMs: null as null | (() => number),
  /** 提供目录树默认展开层数（供 vaultStore 应用树状态而不 import settingsStore） */
  getDefaultExpandMode: null as null | (() => DefaultExpandMode),
  /** 提供当前所有打开标签的草稿快照（供搜索合并内存草稿） */
  getOpenTabDraftOverrides: null as null | (() => OpenTabDraftOverride[]),
  /** 清理编辑器待跳转标记（切仓库/重置搜索时调用） */
  clearPendingEditorJump: null as null | (() => void)
}
