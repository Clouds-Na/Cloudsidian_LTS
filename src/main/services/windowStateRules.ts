// 业务层 · 窗口大小/位置/最大化状态记忆纯规则（F-37）
// 纯 TS 零 Electron / fs 依赖：显示器工作区 workAreas 由调用方传入（约定 workAreas[0] 为主屏工作区），可在 Node 直接单测
// 核心策略：拦截持久化而非拦截鼠标——危险位置绝不更新落盘坐标，保证「拖到卡边后关掉重开必定回到安全位置」

export interface WindowNormalBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface SavedWindowBounds extends WindowNormalBounds {
  isMaximized: boolean
}

export interface WorkAreaRect {
  x: number
  y: number
  width: number
  height: number
}

export const DEFAULT_WINDOW_WIDTH = 1440
export const DEFAULT_WINDOW_HEIGHT = 860
export const MIN_WINDOW_WIDTH = 1024
export const MIN_WINDOW_HEIGHT = 680

/** 标题栏可抓区判定：窗口顶部 40px 条带须落在 workArea 内（兼容 Windows 无边框 7px 外框阴影，顶部允许多出 8px），且连续水平可见宽度至少 120px */
export const TITLE_BAR_STRIP_HEIGHT = 40
export const MIN_TITLE_VISIBLE_WIDTH = 120
export const TITLE_BAR_TOP_FRAME_TOLERANCE = 8

function isFiniteNum(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n)
}

function roundBounds(b: WindowNormalBounds): WindowNormalBounds {
  return {
    x: Math.round(b.x),
    y: Math.round(b.y),
    width: Math.round(b.width),
    height: Math.round(b.height)
  }
}

/**
 * 判断窗口位置是否为「安全位置」（标题栏一定能被鼠标抓到拖回）。
 * 注意：支持副显示器负坐标（如主屏左侧副屏 x=-1500），绝不以 x<0 误判出屏；
 * workArea 由系统提供已扣除任务栏区域，因此标题栏也不会藏进任务栏后面。
 */
export function isBoundsPositionSafe(
  bounds: WindowNormalBounds,
  workAreas: readonly WorkAreaRect[]
): boolean {
  if (
    !isFiniteNum(bounds.x) ||
    !isFiniteNum(bounds.y) ||
    !isFiniteNum(bounds.width) ||
    !isFiniteNum(bounds.height) ||
    bounds.width <= 0 ||
    bounds.height <= 0
  ) {
    return false
  }

  for (const area of workAreas) {
    if (
      !isFiniteNum(area.width) ||
      !isFiniteNum(area.height) ||
      area.width <= 0 ||
      area.height <= 0
    ) {
      continue
    }
    const verticalFits =
      bounds.y >= area.y - TITLE_BAR_TOP_FRAME_TOLERANCE &&
      bounds.y + TITLE_BAR_STRIP_HEIGHT <= area.y + area.height
    if (!verticalFits) continue
    const overlapWidth =
      Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
    if (overlapWidth >= MIN_TITLE_VISIBLE_WIDTH) return true
  }
  return false
}

/** 尺寸夹紧：限制在 [minSize, areaSize] 内；若屏幕本身比最小尺寸还小则取屏幕尺寸优先防超屏 */
function clampSize(value: number, minSize: number, areaSize?: number): number {
  const v = Math.round(value)
  if (areaSize === undefined || !isFiniteNum(areaSize) || areaSize <= 0) {
    return Math.max(minSize, v)
  }
  const upper = Math.round(areaSize)
  if (upper <= minSize) return upper
  return Math.min(Math.max(minSize, v), upper)
}

/**
 * 启动建窗前计算初始窗口参数：
 * - 保存位置通过安全校验 -> 恢复保存的 x/y、夹紧后的宽高与 isMaximized；
 * - 位置不安全 / 配置损坏 / 显示器已拔掉 -> 忽略保存 x/y，在当前主屏工作区居中（宽高同样夹紧不超出屏幕），且不强制最大化。
 */
export function computeInitialWindowOptions(
  saved: unknown,
  workAreas: readonly WorkAreaRect[]
): { x?: number; y?: number; width: number; height: number; isMaximized: boolean } {
  const raw = saved && typeof saved === 'object' ? (saved as Record<string, unknown>) : null
  const savedW = raw && isFiniteNum(raw.width) ? raw.width : DEFAULT_WINDOW_WIDTH
  const savedH = raw && isFiniteNum(raw.height) ? raw.height : DEFAULT_WINDOW_HEIGHT

  const primary = workAreas.find(
    (a) => isFiniteNum(a.width) && isFiniteNum(a.height) && a.width > 0 && a.height > 0
  )
  const width = clampSize(savedW, MIN_WINDOW_WIDTH, primary?.width)
  const height = clampSize(savedH, MIN_WINDOW_HEIGHT, primary?.height)

  if (
    raw &&
    isFiniteNum(raw.x) &&
    isFiniteNum(raw.y) &&
    isBoundsPositionSafe({ x: raw.x, y: raw.y, width, height }, workAreas)
  ) {
    return {
      x: Math.round(raw.x),
      y: Math.round(raw.y),
      width,
      height,
      isMaximized: raw.isMaximized === true
    }
  }

  if (!primary) {
    return { width, height, isMaximized: false }
  }
  return {
    x: Math.round(primary.x + (primary.width - width) / 2),
    y: Math.round(primary.y + (primary.height - height) / 2),
    width,
    height,
    isMaximized: false
  }
}

/**
 * 每次防抖准备落盘时计算「应持久化的普通几何」：
 * - 当前普通位置安全 -> x/y 取当前位置（记住最新安全位置）；
 * - 当前普通位置危险 -> x/y 保留 prevSafe 的上次安全坐标，宽高新尺寸仍记住用户调整；
 * - 若两者都无法提供有效安全坐标 -> 返回 null（调用方跳过本次坐标更新，不写入危险坐标）。
 */
export function resolvePersistedNormalBounds(
  prevSafe: WindowNormalBounds | null,
  currentNormal: WindowNormalBounds,
  workAreas: readonly WorkAreaRect[]
): WindowNormalBounds | null {
  const safeNow = isBoundsPositionSafe(currentNormal, workAreas)
  const baseX = safeNow ? currentNormal.x : prevSafe?.x
  const baseY = safeNow ? currentNormal.y : prevSafe?.y
  if (baseX === undefined || baseY === undefined) return null
  if (!isFiniteNum(currentNormal.width) || !isFiniteNum(currentNormal.height)) return null
  if (currentNormal.width <= 0 || currentNormal.height <= 0) return null

  return roundBounds({
    x: baseX,
    y: baseY,
    width: currentNormal.width,
    height: currentNormal.height
  })
}
