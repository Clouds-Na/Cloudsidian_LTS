// 界面层 · ==高亮== 纯规则模块（F-43）：零 DOM / Vue / Electron 依赖，可在 Node 直接单测
// 原理：`==` 不在 Lezer GFM 语法树节点中，故按行扫描配对；同时用语法树精确排除代码/URL 等禁区节点。
import type { Tree } from '@lezer/common'

export interface HlSelectionRange {
  from: number
  to: number
}

export interface HlCandidate {
  /** 首个 == 的起点 */
  outerFrom: number
  /** 内容起点（首 == 之后） */
  innerFrom: number
  /** 内容终点（尾 == 之前） */
  innerTo: number
  /** 尾 == 终点 */
  outerTo: number
  /** 光标是否进入或贴边激活（true 时只涂底色、不隐藏 ==） */
  active: boolean
}

export interface ComputeHighlightInput {
  tree: Tree
  docText: string
  selections: readonly HlSelectionRange[]
  /** 扫描范围（通常取视口上下外扩一段），会扩展对齐到完整行边界 */
  from: number
  to: number
}

// 禁区节点名均已用 @lezer/markdown（GFM）真实语法树探针实测确认：
// 行内代码、围栏代码块、缩进代码块、链接/图片 URL、链接标题、尖括号自动链接
const EXCLUDED_NODE_NAMES = new Set([
  'InlineCode',
  'FencedCode',
  'CodeBlock',
  'URL',
  'LinkTitle',
  'Autolink'
])

function overlaps(aFrom: number, aTo: number, bFrom: number, bTo: number): boolean {
  return aFrom < bTo && bFrom < aTo
}

/**
 * 计算视口（扩展至整行）范围内所有合法的 ==高亮== 候选。
 * 返回的是「尚未与 Lezer 粗体等隐藏区间做冲突过滤」的候选列表，由 inlineRules 统一合流校验整对接受/放弃。
 */
export function computeHighlightCandidates(input: ComputeHighlightInput): HlCandidate[] {
  const { tree, docText, selections } = input
  const docLength = docText.length
  if (docLength === 0) return []

  const from = Math.max(0, Math.min(input.from, docLength))
  const to = Math.max(from, Math.min(input.to, docLength))

  // 1. 全树收集禁区区间（避免跨视口的大代码块只扫到半截而漏掉禁区范围）
  const excluded: Array<{ from: number; to: number }> = []
  tree.iterate({
    enter(ref) {
      if (EXCLUDED_NODE_NAMES.has(ref.type.name) && ref.to > ref.from) {
        excluded.push({ from: ref.from, to: ref.to })
      }
    }
  })

  const isTokenExcluded = (tokenFrom: number): boolean => {
    const tokenTo = tokenFrom + 2
    return excluded.some((r) => overlaps(tokenFrom, tokenTo, r.from, r.to))
  }

  // 2. 对齐到完整行边界（只在同一行内配对，跨行绝不配对）
  const prevNewline = docText.lastIndexOf('\n', Math.max(0, from - 1))
  let lineStart = prevNewline === -1 ? 0 : prevNewline + 1
  const result: HlCandidate[] = []

  while (lineStart <= to && lineStart <= docLength) {
    const nextNewline = docText.indexOf('\n', lineStart)
    const lineEnd = nextNewline === -1 ? docLength : nextNewline
    const lineStr = docText.slice(lineStart, lineEnd)

    // 收集该行不在禁区内、且非紧邻反斜杠转义的 == 位置（行内相对偏移）
    const tokens: number[] = []
    let searchIdx = lineStr.indexOf('==')
    while (searchIdx !== -1) {
      const absPos = lineStart + searchIdx
      const escaped = searchIdx > 0 && lineStr[searchIdx - 1] === '\\'
      if (!escaped && !isTokenExcluded(absPos)) {
        tokens.push(searchIdx)
      }
      // 每次前进 2 字符，确保 ==== 只被识别为一个 token（不会拆成两个空配对）
      searchIdx = lineStr.indexOf('==', searchIdx + 2)
    }

    const canOpen = (p: number): boolean => {
      if (p + 2 >= lineStr.length) return false
      const nextCh = lineStr[p + 2]
      return !/\s/.test(nextCh) && nextCh !== '='
    }

    const canClose = (closePos: number, openPos: number): boolean => {
      if (closePos - (openPos + 2) < 1) return false
      const prevCh = lineStr[closePos - 1]
      return !/\s/.test(prevCh) && prevCh !== '='
    }

    // 从左到右配对状态机：未闭合开标记遇到更近的合法新开标记时重置，旧开标记保持源码原样
    let openPos: number | null = null
    for (const p of tokens) {
      if (openPos === null) {
        if (canOpen(p)) openPos = p
      } else if (canClose(p, openPos)) {
        const outerFrom = lineStart + openPos
        const innerFrom = outerFrom + 2
        const innerTo = lineStart + p
        const outerTo = innerTo + 2
        const active = selections.some((sel) => sel.from <= outerTo && sel.to >= outerFrom)
        result.push({ outerFrom, innerFrom, innerTo, outerTo, active })
        openPos = null
      } else if (canOpen(p)) {
        openPos = p
      }
    }

    if (nextNewline === -1) break
    lineStart = nextNewline + 1
  }

  return result
}
