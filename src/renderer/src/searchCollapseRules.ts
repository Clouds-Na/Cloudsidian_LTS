// 界面层 · 全局搜索结果分组折叠纯规则（F-55）：零 Vue / DOM / Electron 依赖，可在 Node 直接单测
// 核心保证：页面渲染用的 blocks 与键盘 ↑↓/Enter 导航用的扁平行来自同一个 buildVisibleSearchBlocks 结果，
// 已收起组的 rows 统一为空数组，从根源杜绝「键盘选中已隐藏行」。

import type { ContentMatchItem, SearchFileGroup } from '../../shared/search'

export interface FlatSearchRow {
  key: string
  group: SearchFileGroup
  match: ContentMatchItem | null
}

export interface VisibleSearchBlock {
  group: SearchFileGroup
  rows: FlatSearchRow[]
  collapsed: boolean
}

/** 不可变切换单个分组的折叠状态 */
export function toggleCollapsedGroupPath(current: readonly string[], fullPath: string): string[] {
  if (current.includes(fullPath)) {
    return current.filter((p) => p !== fullPath)
  }
  return [...current, fullPath]
}

/** 全部收起时得到的折叠路径集合（去重） */
export function computeAllCollapsedPaths(groups: readonly SearchFileGroup[]): string[] {
  return [...new Set(groups.map((g) => g.fullPath))]
}

/** 是否所有结果组均处于收起状态（无结果组时返回 false，按钮文案据此显示「收起全部/展开全部」） */
export function areAllGroupsCollapsed(
  groups: readonly SearchFileGroup[],
  collapsedPaths: readonly string[]
): boolean {
  return groups.length > 0 && groups.every((g) => collapsedPaths.includes(g.fullPath))
}

/** 统一派生渲染块（含每块可见行）：折叠块的 rows 为空数组；未折叠块包含其全部匹配行（或仅文件名提示行） */
export function buildVisibleSearchBlocks(
  groups: readonly SearchFileGroup[],
  collapsedPaths: readonly string[]
): VisibleSearchBlock[] {
  const collapsedSet = new Set(collapsedPaths)
  return groups.map((g) => {
    const collapsed = collapsedSet.has(g.fullPath)
    const allRows: FlatSearchRow[] =
      g.matches.length > 0
        ? g.matches.map((m) => ({ key: m.key, group: g, match: m }))
        : [{ key: 'name:' + g.fullPath, group: g, match: null }]
    return {
      group: g,
      rows: collapsed ? [] : allRows,
      collapsed
    }
  })
}
