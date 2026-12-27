// 界面层核心 · vaultStore（仓库文件树/选中/展开/侧栏领域 Store，F-80-2）
import { reactive } from 'vue'
import type { VaultNode, VaultState } from '../../../../shared/vault'
import { collectDefaultExpandedPaths } from '../../treeExpandRules'
import { isSameOrInside, isSamePath } from '../../tabRules'
import { appPorts } from '../ports'

export const vaultState = reactive({
  rootPath: null as string | null,
  nodes: [] as VaultNode[],
  selectedItemPath: null as string | null,
  expandedPaths: [] as string[],
  recentPaths: [] as string[],
  /** 左侧文件栏宽度（像素）：启动时从全局配置恢复，拖拽中仅改内存，松手才持久化 */
  sidebarWidth: 232,
  sidebarCollapsed: false,
  /** 切换仓库两段式流程进行中标记（防连点重入，并用于禁用左下角仓库入口） */
  switchingVault: false
})

export const treePullGuard = { seq: 0 }

export function handleTabActivated(fullPath: string | null): void {
  if (fullPath) {
    vaultState.selectedItemPath = fullPath
    expandParentsOf(fullPath)
    recordRecentPath(fullPath)
  } else {
    vaultState.selectedItemPath = null
  }
}

function findNodeByPath(nodes: VaultNode[], fullPath: string): VaultNode | null {
  for (const n of nodes) {
    if (isSamePath(n.fullPath, fullPath)) return n
    if (n.isDirectory && n.children) {
      const found = findNodeByPath(n.children, fullPath)
      if (found) return found
    }
  }
  return null
}

export function applyVaultState(state: VaultState, resetExpansion = false): void {
  const prevRoot = vaultState.rootPath
  vaultState.rootPath = state.rootPath
  vaultState.nodes = state.nodes

  if (resetExpansion || prevRoot !== state.rootPath) {
    // 默认展开层数按 F-40 设置项（level1 默认只展开第 1 层），只在启动/切仓库/树结构重置时生效
    vaultState.expandedPaths = collectDefaultExpandedPaths(
      state.nodes,
      appPorts.getDefaultExpandMode ? appPorts.getDefaultExpandMode() : 'level1'
    )
  } else {
    const allDirPaths = new Set<string>()
    const collect = (list: VaultNode[]): void => {
      for (const n of list) {
        if (n.isDirectory) {
          allDirPaths.add(n.fullPath)
          if (n.children) collect(n.children)
        }
      }
    }
    collect(state.nodes)
    vaultState.expandedPaths = vaultState.expandedPaths.filter((p) => allDirPaths.has(p))
  }
}

export function expandParentsOf(targetPath: string): void {
  const root = vaultState.rootPath
  if (!root || !isSameOrInside(root, targetPath)) return
  const rel = targetPath.slice(root.length)
  const parts = rel.split(/[\\/]/).filter(Boolean)
  parts.pop() // 去掉文件名本身
  const next = new Set(vaultState.expandedPaths)
  let cur = root
  for (const part of parts) {
    cur = cur + '\\' + part
    next.add(cur)
  }
  vaultState.expandedPaths = Array.from(next)
}

function recordRecentPath(fullPath: string): void {
  const list = vaultState.recentPaths.filter((p) => !isSamePath(p, fullPath))
  list.unshift(fullPath)
  vaultState.recentPaths = list.slice(0, 8)
}

export function toggleExpandAction(fullPath: string): void {
  const next = new Set(vaultState.expandedPaths)
  if (next.has(fullPath)) next.delete(fullPath)
  else next.add(fullPath)
  vaultState.expandedPaths = Array.from(next)
}

export function toggleSidebarCollapsedAction(): void {
  vaultState.sidebarCollapsed = !vaultState.sidebarCollapsed
  const next = vaultState.sidebarCollapsed
  void window.api.saveSidebarCollapsed(next).catch((e: unknown) => {
    console.warn('[sidebar] 保存侧栏收起状态失败:', e)
  })
}

export function resolveCreateDir(): string | null {
  if (!vaultState.rootPath) return null
  if (!vaultState.selectedItemPath) return vaultState.rootPath
  const selectedNode = findNodeByPath(vaultState.nodes, vaultState.selectedItemPath)
  if (selectedNode?.isDirectory) return selectedNode.fullPath
  const m = vaultState.selectedItemPath.match(/^(.*)[\\/][^\\/]+$/)
  return m ? m[1] : vaultState.rootPath
}

/** 侧栏拖拽实时预览宽度（仅改内存，持久化仍由松手逻辑负责，F-80-2 收编直写） */
export function setSidebarWidthPreview(width: number): void {
  vaultState.sidebarWidth = width
}

/** 设置文件树当前选中项路径（收编组件直接写 selectedItemPath） */
export function selectItemAction(fullPath: string | null): void {
  vaultState.selectedItemPath = fullPath
}
