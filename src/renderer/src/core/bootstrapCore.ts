// 核心装配（F-80-2）：应用启动挂载前执行一次，绑定事件与端口解耦实现
import { appEvents } from './events/appEvents'
import { appPorts } from './ports'
import { settingsState } from './stores/settingsStore'
import { tabsState, rescheduleDirtyAutosaves } from './stores/tabsStore'
import { vaultState, handleTabActivated } from './stores/vaultStore'
import { notifyGlobalSearchDraftEdited } from './stores/searchStore'

let coreBootstrapped = false

/** 应用核心装配（F-80-2）：在 createApp 挂载前执行一次，注册底层查询端口与跨域同步事件订阅 */
export function bootstrapCore(): void {
  if (coreBootstrapped) return
  coreBootstrapped = true

  appPorts.getRootPath = () => vaultState.rootPath
  appPorts.getAutosaveDelayMs = () => settingsState.autosaveDelayMs
  appPorts.getDefaultExpandMode = () => settingsState.defaultExpandMode
  appPorts.getOpenTabDraftOverrides = () =>
    tabsState.tabs.map((t) => ({
      fullPath: t.fullPath,
      content: t.draft,
      name: t.fullPath.split(/[\\/]/).pop() ?? t.fullPath
    }))
  appPorts.clearPendingEditorJump = () => {
    tabsState.pendingEditorJump = null
  }

  appEvents.on('tab:activated', ({ fullPath }) => handleTabActivated(fullPath))
  appEvents.on('tab:draft-edited', () => notifyGlobalSearchDraftEdited())
  appEvents.on('settings:applied', ({ patch }) => {
    if (patch.autosaveDelayMs !== undefined) rescheduleDirtyAutosaves()
  })
}
