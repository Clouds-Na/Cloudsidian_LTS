// 界面层 · 目录树默认展开层数纯规则（F-40，只 import type，运行时零依赖，可纯 Node 单测）
import type { VaultNode } from '../../shared/vault'
import type { DefaultExpandMode } from '../../shared/settings'

/**
 * 按默认展开模式计算初始展开的目录 fullPath 列表（只收目录不收文件）。
 * - level1：仅第 1 层目录（原软件默认行为）
 * - level2：前 2 层目录（根层目录 + 根层目录下的直接子目录）
 * - all：所有层级目录全部展开
 * - none：全部收起
 */
export function collectDefaultExpandedPaths(
  nodes: readonly VaultNode[],
  mode: DefaultExpandMode
): string[] {
  if (mode === 'none') return []
  const result: string[] = []

  function walk(list: readonly VaultNode[], depth: number): void {
    for (const node of list) {
      if (!node.isDirectory) continue
      const include = mode === 'all' || (mode === 'level2' ? depth <= 1 : depth === 0)
      if (include) result.push(node.fullPath)
      // 只有当前目录会被包含时才有必要递归收集更深的目录；all/level2 仍递归到对应深度
      const shouldDescend = mode === 'all' || (mode === 'level2' ? depth < 1 : false)
      if (shouldDescend && node.children) walk(node.children, depth + 1)
    }
  }

  walk(nodes, 0)
  return result
}
