// 界面层 · 行内 Live Preview 纯规则计算
// 只 import type（编译后完全擦除），运行时零依赖、不碰 DOM / 编辑器实例，便于纯 Node 直接跑单元测试
import type { Tree } from '@lezer/common'
import { computeHighlightCandidates } from './highlightRules'

export interface SelectionRangeLike {
  from: number
  to: number
}

export interface TextRange {
  from: number
  to: number
}

export interface StyledRange extends TextRange {
  className: string
}

export interface InlineDecorationPlan {
  /** 需要隐藏的标记符号区间（保证互不重叠） */
  hidden: TextRange[]
  /** 需要加样式类的内容区间（允许嵌套） */
  marks: StyledRange[]
}

export interface ComputeInlineInput {
  /** Lezer 解析出的 Markdown 语法树 */
  tree: Tree
  /** 文档完整纯文本（F-43 高亮按行扫描所需；CM6 侧传 state.doc.toString()） */
  docText: string
  /** 当前所有光标/选区（state.selection.ranges） */
  selections: readonly SelectionRangeLike[]
  /** 需要计算的范围（通常是视口范围；不传则全文） */
  from?: number
  to?: number
}

interface FormatRule {
  nodeName: string
  markName: string
  className: string
}

// 节点名与标记名均由真实 @lezer/markdown（含 GFM）语法树实测确认
const FORMAT_RULES: readonly FormatRule[] = [
  { nodeName: 'StrongEmphasis', markName: 'EmphasisMark', className: 'lp-strong' },
  { nodeName: 'Emphasis', markName: 'EmphasisMark', className: 'lp-em' },
  { nodeName: 'InlineCode', markName: 'CodeMark', className: 'lp-code' },
  { nodeName: 'Strikethrough', markName: 'StrikethroughMark', className: 'lp-strike' }
]

const RULE_BY_NODE_NAME = new Map<string, FormatRule>(
  FORMAT_RULES.map((rule) => [rule.nodeName, rule])
)

/** 判断选区是否与节点闭区间相交（含贴边，保证光标挨着符号时符号可见） */
function isNodeActive(
  nodeFrom: number,
  nodeTo: number,
  selections: readonly SelectionRangeLike[]
): boolean {
  return selections.some((sel) => sel.from <= nodeTo && sel.to >= nodeFrom)
}

function isOverlapping(a: TextRange, b: TextRange): boolean {
  return a.from < b.to && b.from < a.to
}

function isStrictlyInsidePoint(point: number, range: TextRange): boolean {
  return range.from < point && point < range.to
}

/**
 * 计算行内 Live Preview 的隐藏区间与样式区间（纯函数）。
 * 规则：
 * 1. 只处理带完整首尾直接标记子节点的格式节点（未闭合语法不隐藏，用户刚敲的符号不会丢）。
 * 2. 光标/选区与节点闭区间相交（含贴边）时不隐藏标记，符号原样显示。
 * 3. 样式只贴「纯内容区间」（第一个标记末尾到最后一个标记开头之间），避免与隐藏区间交叠。
 * 4. F-43 ==高亮== 与上述格式合流：整对接受或整对放弃，隐藏区间两两绝不重叠，样式边界不切入隐藏区间内部。
 */
export function computeInlineDecorations(input: ComputeInlineInput): InlineDecorationPlan {
  const rawHidden: TextRange[] = []
  const rawMarks: StyledRange[] = []

  input.tree.iterate({
    from: input.from,
    to: input.to,
    enter(ref) {
      const rule = RULE_BY_NODE_NAME.get(ref.type.name)
      if (!rule) return

      // 只收集直接子节点里的标记节点，避免嵌套时把内层格式的标记混进来
      const marksInNode: TextRange[] = []
      const syntaxNode = ref.node
      for (let child = syntaxNode.firstChild; child; child = child.nextSibling) {
        if (child.type.name === rule.markName) {
          marksInNode.push({ from: child.from, to: child.to })
        }
      }
      if (marksInNode.length < 2) return

      const firstMark = marksInNode[0]
      const lastMark = marksInNode[marksInNode.length - 1]
      // 边界防御：首尾标记异常重叠时不做处理
      if (firstMark.to > lastMark.from) return

      const innerFrom = firstMark.to
      const innerTo = lastMark.from
      if (innerTo > innerFrom) {
        rawMarks.push({ from: innerFrom, to: innerTo, className: rule.className })
      }

      if (!isNodeActive(syntaxNode.from, syntaxNode.to, input.selections)) {
        if (firstMark.to > firstMark.from) {
          rawHidden.push({ from: firstMark.from, to: firstMark.to })
        }
        if (lastMark.to > lastMark.from && lastMark.from >= firstMark.to) {
          rawHidden.push({ from: lastMark.from, to: lastMark.to })
        }
      }
    }
  })

  // 防御性去重叠：确保交给 CM6 的 replace 区间两两绝不重叠
  rawHidden.sort((a, b) => a.from - b.from || a.to - b.to)
  const acceptedHidden: TextRange[] = []
  for (const range of rawHidden) {
    const prev = acceptedHidden[acceptedHidden.length - 1]
    if (!prev || range.from >= prev.to) {
      acceptedHidden.push(range)
    }
  }

  // ---------- F-43 ==高亮== 合流（整对校验，绝不留下只藏半截 == 或切坏已有区间的状态） ----------
  const candidates = computeHighlightCandidates({
    tree: input.tree,
    docText: input.docText,
    selections: input.selections,
    from: input.from ?? 0,
    to: input.to ?? input.docText.length
  })

  const acceptedMarks: StyledRange[] = [...rawMarks]
  // 已接受样式区间的边界点集合：用于防止新加的隐藏区间把已有样式边界「包进隐藏区中间」
  const acceptedMarkPoints: number[] = []
  for (const m of rawMarks) {
    acceptedMarkPoints.push(m.from, m.to)
  }

  for (const c of candidates) {
    const newHiddens: TextRange[] = c.active
      ? []
      : [
          { from: c.outerFrom, to: c.innerFrom },
          { from: c.innerTo, to: c.outerTo }
        ]
    if (c.innerTo <= c.innerFrom) continue

    // 1. 新增隐藏区间之间互不重叠，且不与已接受隐藏区间重叠
    const hiddenConflict = newHiddens.some(
      (nh, idx) =>
        acceptedHidden.some((ah) => isOverlapping(nh, ah)) ||
        newHiddens.some((other, j) => j !== idx && isOverlapping(nh, other))
    )
    if (hiddenConflict) continue

    // 2. 高亮底色区间的首尾边界点不能落在任何已接受/本次新增的隐藏区间内部开区间
    const allRelevantHiddens = [...acceptedHidden, ...newHiddens]
    const pointConflict = allRelevantHiddens.some(
      (h) => isStrictlyInsidePoint(c.innerFrom, h) || isStrictlyInsidePoint(c.innerTo, h)
    )
    if (pointConflict) continue

    // 3. 本次新增隐藏区间不能把已接受样式区间的边界点包进内部（反向对称保护）
    const swallowsExistingMarkEdge = newHiddens.some((nh) =>
      acceptedMarkPoints.some((mp) => isStrictlyInsidePoint(mp, nh))
    )
    if (swallowsExistingMarkEdge) continue

    // 整对通过校验 -> 全部接受
    for (const nh of newHiddens) acceptedHidden.push(nh)
    const hlMark: StyledRange = { from: c.innerFrom, to: c.innerTo, className: 'lp-highlight' }
    acceptedMarks.push(hlMark)
    acceptedMarkPoints.push(hlMark.from, hlMark.to)
  }

  acceptedHidden.sort((a, b) => a.from - b.from || a.to - b.to)
  acceptedMarks.sort((a, b) => a.from - b.from || b.to - a.to)
  return { hidden: acceptedHidden, marks: acceptedMarks }
}
