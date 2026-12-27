// 界面层 · 多标签纯规则函数（零 Vue / DOM / Node 依赖，可直接在 Node 中运行断言测试）

/** 规范化路径比较键：统一斜杠为反斜杠、去尾部多余斜杠、转小写（Windows 文件系统大小写不敏感） */
export function normalizePathKey(p: string): string {
  return p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}

/** 判断两个路径是否指向同一文件/目录（大小写与正反斜杠无关） */
export function isSamePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false
  return normalizePathKey(a) === normalizePathKey(b)
}

/** 判断 target 是否等于 base 或位于 base 目录内部（用分隔符边界防「子目录」误匹配「子目录2」） */
export function isSameOrInside(basePath: string, fullPath: string | null | undefined): boolean {
  if (!fullPath) return false
  const b = normalizePathKey(basePath)
  const f = normalizePathKey(fullPath)
  return f === b || f.startsWith(b + '\\')
}

/** 将 fullPath 中属于 oldPrefix 的前缀安全替换为 newPrefix（保留未变后缀部分的原始大小写与分隔符） */
export function replacePathPrefixSafe(
  oldPrefix: string,
  newPrefix: string,
  fullPath: string
): string {
  if (isSamePath(oldPrefix, fullPath)) return newPrefix
  const oldClean = oldPrefix.replace(/[\\/]+$/, '')
  if (!isSameOrInside(oldClean, fullPath)) return fullPath
  return newPrefix + fullPath.slice(oldClean.length)
}

export type OpenMode = 'activate-existing' | 'create-new' | 'replace-current'

/**
 * 决定打开一个未确认是否已开的文件时的动作：
 * - 若已打开（existingTabIndex >= 0）：激活已有标签（同一文件全局唯一，防两份草稿互踩）
 * - 未打开且指定新标签（newTabRequested = true）：新建标签
 * - 未打开且普通点击：若当前已有激活标签则原地替换当前标签，若一个标签都没有则新建
 */
export function decideOpenMode(
  existingTabIndex: number,
  newTabRequested: boolean,
  hasActiveTab: boolean
): OpenMode {
  if (existingTabIndex >= 0) return 'activate-existing'
  if (newTabRequested || !hasActiveTab) return 'create-new'
  return 'replace-current'
}

/**
 * 关闭指定索引的标签后，接下来应该激活的新数组下标（返回值基于**移除后**的新数组索引）：
 * - 关闭后一个标签都不剩 → -1
 * - 有右邻标签滑入原位置（closedIndex < 新长度）→ closedIndex（右邻优先）
 * - 关的是最后一个标签 → 新长度 - 1（左邻）
 */
export function nextActiveIndexAfterClose(lengthBeforeClose: number, closedIndex: number): number {
  const newLength = lengthBeforeClose - 1
  if (newLength <= 0) return -1
  if (closedIndex < newLength) return closedIndex
  return newLength - 1
}

/** Ctrl+Tab / Ctrl+Shift+Tab 循环下标：direction 为正向后循环、为负向前循环，自动首尾环绕 */
export function nextCycleIndex(currentIndex: number, length: number, direction: 1 | -1): number {
  if (length <= 0) return -1
  if (currentIndex < 0) return 0
  return (((currentIndex + direction) % length) + length) % length
}

// —— F-73 标签拖拽排序纯规则（零 Vue / DOM 依赖，可在 Node 直接单测） ——

/** 鼠标按下后位移达到该像素阈值才进入拖拽（小于该值视为普通单击切换） */
export const TAB_DRAG_THRESHOLD_PX = 5
/** 拖拽时纵向允许超出标签栏上下的容差（像素），超出后松手取消飞回原位 */
export const TAB_DRAG_VERTICAL_TOLERANCE_PX = 20
/** 标签栏左右触发自动横向滚动的热区宽度（像素） */
export const TAB_DRAG_EDGE_SCROLL_ZONE_PX = 28
/** 自动横向滚动每步像素步长 */
export const TAB_DRAG_EDGE_SCROLL_STEP_PX = 12

/** 判断位移是否达到开始拖拽阈值 */
export function shouldStartTabDrag(
  dx: number,
  dy: number,
  threshold = TAB_DRAG_THRESHOLD_PX
): boolean {
  return Math.hypot(dx, dy) >= threshold
}

/** 垂直方向是否仍在标签栏投放容差带内（横向不限制，允许滑过最后标签右侧排到末尾） */
export function isPointerInTabDropBand(
  pointerY: number,
  barTop: number,
  barBottom: number,
  toleranceY = TAB_DRAG_VERTICAL_TOLERANCE_PX
): boolean {
  return pointerY >= barTop - toleranceY && pointerY <= barBottom + toleranceY
}

/** 计算横向边缘自动滚动增量（正数向右滚、负数向左滚、中间 0 不滚） */
export function computeTabEdgeScrollDelta(
  pointerX: number,
  barLeft: number,
  barRight: number,
  edgeZone = TAB_DRAG_EDGE_SCROLL_ZONE_PX,
  step = TAB_DRAG_EDGE_SCROLL_STEP_PX
): number {
  if (barRight <= barLeft) return 0
  if (pointerX < barLeft + edgeZone) return -step
  if (pointerX > barRight - edgeZone) return step
  return 0
}

/** 返回把列表中 fromIndex 元素移动到 toIndex 后的新数组（不修改原数组；非法下标或相等时返回等值副本） */
export function moveItemToIndex<T>(list: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    list.length === 0 ||
    fromIndex < 0 ||
    fromIndex >= list.length ||
    toIndex < 0 ||
    toIndex >= list.length ||
    fromIndex === toIndex
  ) {
    return list.slice()
  }
  const next = list.slice()
  const [item] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, item)
  return next
}

/**
 * 按指定 id 顺序重排对象列表（纯函数）：
 * 只有当 orderedIds 与原列表元素一一对应（长度相等、无重复、集合完全一致）时才返回新顺序数组；
 * 若拖拽途中外部关闭了标签导致集合不一致，返回 null 拒绝替换，保护标签数据不丢失、不重复。
 */
export function reorderByIds<T extends { id: number }>(
  list: readonly T[],
  orderedIds: readonly number[]
): T[] | null {
  if (orderedIds.length !== list.length) return null
  const map = new Map<number, T>()
  for (const item of list) {
    if (map.has(item.id)) return null
    map.set(item.id, item)
  }
  const seen = new Set<number>()
  const next: T[] = []
  for (const id of orderedIds) {
    if (seen.has(id)) return null
    const item = map.get(id)
    if (!item) return null
    seen.add(id)
    next.push(item)
  }
  return next
}
