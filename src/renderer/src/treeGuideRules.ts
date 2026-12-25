// 界面层 · 文件树缩进引导竖线纯规则（F-50 方案 A，零 Vue / DOM / Node 依赖，可在纯 Node 直接单测）
// 规则：只在当前行所属的「已展开祖先文件夹」小箭头正中心下方画竖线；遇到同级或更外层行自动弹栈断线；
// 根目录直属行（depth=0，无父文件夹行）左侧不画线。

export interface GuideRowInput {
  depth: number
  isDirectory: boolean
  /** 当前是否处于展开状态（仅目录有效；只有展开目录的可见子项才会进入扁平列表） */
  isExpanded: boolean
}

export interface GuideComputeOptions {
  /** 是否显示缩进引导竖线（对应未来「设置」里的显示开关；默认 true 开启） */
  show?: boolean
  /** 行左侧 padding 基数（与 Sidebar.vue 行 paddingLeft 公式一致），默认 10 */
  basePadding?: number
  /** 每深一层缩进的像素步长，默认 16 */
  indentStep?: number
  /** 行首箭头槽位宽度（箭头中心 = 槽位左缘 + 槽宽/2），默认 12 */
  arrowSlotWidth?: number
}

/**
 * 计算扁平可见行列表中每一行应绘制的缩进引导竖线中心 X 坐标数组（相对该行 li 左边缘像素）。
 * 输出数组与输入 rows 一一对应；show=false 时每行返回空数组（供未来设置开关直接关闭）。
 */
export function computeRowGuideOffsets(
  rows: readonly GuideRowInput[],
  options?: GuideComputeOptions
): number[][] {
  if (options?.show === false) return rows.map(() => [])

  const basePadding = options?.basePadding ?? 10
  const indentStep = options?.indentStep ?? 16
  const arrowHalf = (options?.arrowSlotWidth ?? 12) / 2

  const openAncestorDepths: number[] = []
  const out: number[][] = []

  for (const row of rows) {
    const depth = Math.max(0, Math.floor(row.depth))
    // 弹出所有 depth >= 当前行 depth 的旧祖先：它们的子树已经结束，竖线不能画到当前行
    while (
      openAncestorDepths.length > 0 &&
      openAncestorDepths[openAncestorDepths.length - 1] >= depth
    ) {
      openAncestorDepths.pop()
    }
    out.push(openAncestorDepths.map((d) => basePadding + d * indentStep + arrowHalf))
    // 当前行自身若是展开的目录，它的子项（depth+1）需要以它的箭头中心为引导线列
    if (row.isDirectory && row.isExpanded) {
      openAncestorDepths.push(depth)
    }
  }
  return out
}
