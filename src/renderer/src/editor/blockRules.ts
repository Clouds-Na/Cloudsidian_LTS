// 界面层 · 块级 Live Preview 纯规则计算（标题 / 引用块 / 无序列表）
// 只使用 import type，编译后运行时零依赖、不碰 DOM / CM6 实例，可在纯 Node 中单测
import type { Tree, SyntaxNode } from '@lezer/common'
import type { QuoteRevealMode } from '../../../shared/settings'

export interface SelectionLike {
  from: number
  to: number
}

export interface BlockReplaceItem {
  from: number
  to: number
  /** hide = 空 replace 隐藏；bullet = 替换为圆点 widget */
  kind: 'hide' | 'bullet'
}

export interface BlockLineItem {
  /** 行首字符位置（严格 line.from） */
  lineFrom: number
  /** 已合并到同一行的空格分隔样式类 */
  className: string
}

export interface BlockDecorationPlan {
  /** 非空且互不重叠、按 from 升序排列 */
  replaces: BlockReplaceItem[]
  /** 每个 lineFrom 唯一、按 lineFrom 升序 */
  lines: BlockLineItem[]
}

export interface BlockComputeInput {
  tree: Tree
  docText: string
  selections: readonly SelectionLike[]
  from?: number
  to?: number
  /** 引用块 > 显形范围（纯函数缺省 'block' 保持旧兼容；产品默认配置传入 'line'） */
  quoteRevealMode?: QuoteRevealMode
}

const HEADING_RE = /^ATXHeading([1-6])$/

function isRangeActive(from: number, to: number, selections: readonly SelectionLike[]): boolean {
  return selections.some((s) => s.from <= to && s.to >= from)
}

/** 计算 pos 所在行的行首位置（lastIndexOf 从 pos-1 往前找换行符，兼容 pos 本身即行首） */
function lineStartAt(docText: string, pos: number): number {
  const safePos = Math.max(0, Math.min(docText.length, pos))
  const nl = docText.lastIndexOf('\n', Math.max(0, safePos - 1))
  return nl + 1
}

function lineEndAt(docText: string, pos: number): number {
  const nl = docText.indexOf('\n', Math.max(0, pos))
  return nl === -1 ? docText.length : nl
}

/** 从 fromPos 向后吃掉空格和 tab（遇换行符自然停止，不跨行） */
function skipHorizontalSpaces(docText: string, fromPos: number): number {
  let end = fromPos
  while (end < docText.length && (docText[end] === ' ' || docText[end] === '\t')) {
    end++
  }
  return end
}

/** 收集 [startPos, endPos] 覆盖到的每一行的行首位置（含懒续行） */
function lineStartsInRange(docText: string, startPos: number, endPos: number): number[] {
  const starts: number[] = []
  let cur = lineStartAt(docText, startPos)
  const lastLineStart = lineStartAt(docText, Math.max(startPos, Math.min(endPos, docText.length)))
  while (cur <= lastLineStart) {
    starts.push(cur)
    const lineEnd = lineEndAt(docText, cur)
    if (lineEnd >= docText.length) break
    cur = lineEnd + 1
  }
  return starts
}

/** 递归收集引用子树内的所有 QuoteMark（多行引用的后续行 > 嵌在内部 Paragraph 中） */
function collectQuoteMarks(node: SyntaxNode, out: Array<{ from: number; to: number }>): void {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.type.name === 'QuoteMark') {
      out.push({ from: child.from, to: child.to })
    } else {
      collectQuoteMarks(child, out)
    }
  }
}

export function computeBlockDecorations(input: BlockComputeInput): BlockDecorationPlan {
  const { docText, selections } = input
  const rawReplaces: BlockReplaceItem[] = []
  const lineClassMap = new Map<number, Set<string>>()

  function addLineClass(lineFrom: number, cls: string): void {
    let set = lineClassMap.get(lineFrom)
    if (!set) {
      set = new Set<string>()
      lineClassMap.set(lineFrom, set)
    }
    set.add(cls)
  }

  input.tree.iterate({
    from: input.from,
    to: input.to,
    enter(ref) {
      // 1. 标题 ATXHeading1 ~ ATXHeading6
      const hMatch = HEADING_RE.exec(ref.type.name)
      if (hMatch) {
        let headerMark: SyntaxNode | null = null
        for (let ch = ref.node.firstChild; ch; ch = ch.nextSibling) {
          if (ch.type.name === 'HeaderMark') {
            headerMark = ch
            break
          }
        }
        if (!headerMark) return

        const lineFrom = lineStartAt(docText, headerMark.from)
        addLineClass(lineFrom, 'lp-heading')
        addLineClass(lineFrom, `lp-h${hMatch[1]}`)

        if (!isRangeActive(ref.node.from, ref.node.to, selections)) {
          const hideEnd = skipHorizontalSpaces(docText, headerMark.to)
          rawReplaces.push({ from: headerMark.from, to: hideEnd, kind: 'hide' })
        }
        return
      }

      // 2. 引用块 Blockquote（'block'：整块内显示 >；'line'：仅当前光标所在行露出 >，紫色竖线与底色始终保留）
      if (ref.type.name === 'Blockquote') {
        const quoteMarks: Array<{ from: number; to: number }> = []
        collectQuoteMarks(ref.node, quoteMarks)
        const mode: QuoteRevealMode = input.quoteRevealMode ?? 'block'

        if (mode === 'line') {
          // 按行合并该行所有 QuoteMark 的隐藏区间（同一行激活状态一致，合并后每行至多一个连续非重叠区间）
          const hideByLine = new Map<number, { hideStart: number; hideEnd: number }>()
          for (const qm of quoteMarks) {
            const lineFrom = lineStartAt(docText, qm.from)
            const lineEnd = lineEndAt(docText, qm.from)
            if (isRangeActive(lineFrom, lineEnd, selections)) continue
            const hideEnd = skipHorizontalSpaces(docText, qm.to)
            if (hideEnd <= qm.from) continue
            const cur = hideByLine.get(lineFrom)
            if (cur) cur.hideEnd = Math.max(cur.hideEnd, hideEnd)
            else hideByLine.set(lineFrom, { hideStart: qm.from, hideEnd })
          }
          const spans = Array.from(hideByLine.values()).sort((a, b) => a.hideStart - b.hideStart)
          for (const span of spans) {
            rawReplaces.push({ from: span.hideStart, to: span.hideEnd, kind: 'hide' })
          }
        } else if (!isRangeActive(ref.node.from, ref.node.to, selections)) {
          for (const qm of quoteMarks) {
            const hideEnd = skipHorizontalSpaces(docText, qm.to)
            if (hideEnd > qm.from) {
              rawReplaces.push({ from: qm.from, to: hideEnd, kind: 'hide' })
            }
          }
        }

        for (const ls of lineStartsInRange(docText, ref.node.from, ref.node.to)) {
          addLineClass(ls, 'lp-quote-line')
        }
        return
      }

      // 3. 列表项 ListItem（只取直接子 ListMark，防误伤嵌套子列表）
      if (ref.type.name === 'ListItem') {
        let listMark: SyntaxNode | null = null
        let hasTaskNode = false
        for (let ch = ref.node.firstChild; ch; ch = ch.nextSibling) {
          if (ch.type.name === 'ListMark') {
            listMark = ch
          } else if (ch.type.name === 'Task') {
            hasTaskNode = true
          }
        }
        // 任务列表项（含 Task）交由 extraRules 渲染复选框，此处跳过圆点避免区间重叠/双标记
        if (!listMark || hasTaskNode) return

        const markText = docText.slice(listMark.from, listMark.to)
        // 仅处理无序列表符号（- / * / +）；有序列表 1. 保持原样不隐藏
        const isUnordered = markText === '-' || markText === '*' || markText === '+'
        if (!isUnordered) return

        const lineFrom = lineStartAt(docText, listMark.from)
        const lineEnd = lineEndAt(docText, listMark.from)
        if (!isRangeActive(lineFrom, lineEnd, selections)) {
          rawReplaces.push({ from: listMark.from, to: listMark.to, kind: 'bullet' })
        }
      }
    }
  })

  // 汇总去重 + 按位置排序 + 防御性去重叠，保证所有非空 replace（含圆点替换）互不重叠
  const seen = new Set<string>()
  const deduped: BlockReplaceItem[] = []
  for (const r of rawReplaces) {
    const key = `${r.from}:${r.to}:${r.kind}`
    if (!seen.has(key) && r.to > r.from) {
      seen.add(key)
      deduped.push(r)
    }
  }
  deduped.sort((a, b) => a.from - b.from || b.to - a.to)
  const replaces: BlockReplaceItem[] = []
  for (const item of deduped) {
    const prev = replaces[replaces.length - 1]
    if (!prev || item.from >= prev.to) {
      replaces.push(item)
    }
  }

  const lines: BlockLineItem[] = Array.from(lineClassMap.entries())
    .map(([lineFrom, set]) => ({ lineFrom, className: Array.from(set).join(' ') }))
    .sort((a, b) => a.lineFrom - b.lineFrom)

  return { replaces, lines }
}
