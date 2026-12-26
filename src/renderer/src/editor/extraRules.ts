// 界面层 · 格式防漏补充包纯规则（任务列表复选框 / 分割线横线 / 代码块外观）
// 只使用 import type，编译后运行时零依赖、不碰 DOM / CM6 实例，可在纯 Node 中单测
import type { Tree, SyntaxNode } from '@lezer/common'
import {
  computeLanguageCodeTokens,
  resolveCodeBlockLanguage,
  CODE_ROLE_CLASS_NAMES
} from './pythonHighlightRules'

export interface SelectionRangeLike {
  from: number
  to: number
}

export interface ExtraReplaceItem {
  from: number
  to: number
  /** hide = 空隐藏；checkbox = 复选框；hr = 分割线横线；lang = 代码块语言角标 */
  kind: 'hide' | 'checkbox' | 'hr' | 'lang'
  checked?: boolean
  lang?: string
}

export interface ExtraLineItem {
  lineFrom: number
  className: string
}

export interface ExtraMarkItem {
  from: number
  to: number
  className: string
}

export interface ExtraDecorationPlan {
  /** 非空、去重、按 from 升序、互不重叠 */
  replaces: ExtraReplaceItem[]
  /** 按行聚合类名，lineFrom 唯一升序 */
  lines: ExtraLineItem[]
  /** F-59：代码块正文语法高亮颜色 mark 区间（仅上色不隐藏，绝不加入 atomicRanges；两两不重叠且与 replaces 无交集） */
  marks: ExtraMarkItem[]
}

export interface ExtraComputeInput {
  tree: Tree
  docText: string
  selections: readonly SelectionRangeLike[]
  from?: number
  to?: number
}

function isRangeActive(
  from: number,
  to: number,
  selections: readonly SelectionRangeLike[]
): boolean {
  return selections.some((s) => s.from <= to && s.to >= from)
}

function lineStartAt(docText: string, pos: number): number {
  const safePos = Math.max(0, Math.min(docText.length, pos))
  const nl = docText.lastIndexOf('\n', Math.max(0, safePos - 1))
  return nl + 1
}

function lineEndAt(docText: string, pos: number): number {
  const nl = docText.indexOf('\n', Math.max(0, pos))
  return nl === -1 ? docText.length : nl
}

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

function firstChildByName(node: SyntaxNode, name: string): SyntaxNode | null {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.type.name === name) return child
  }
  return null
}

export function computeExtraDecorations(input: ExtraComputeInput): ExtraDecorationPlan {
  const { docText, selections } = input
  const rawReplaces: ExtraReplaceItem[] = []
  const rawMarks: ExtraMarkItem[] = []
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
      // 1. 任务列表项（ListItem → ListMark + Task → TaskMarker）
      if (ref.type.name === 'ListItem') {
        const listMark = firstChildByName(ref.node, 'ListMark')
        const taskNode = firstChildByName(ref.node, 'Task')
        if (!listMark || !taskNode) return
        const taskMarker = firstChildByName(taskNode, 'TaskMarker')
        if (!taskMarker) return

        const lineFrom = lineStartAt(docText, listMark.from)
        const lineEnd = lineEndAt(docText, listMark.from)
        if (isRangeActive(lineFrom, lineEnd, selections)) return // 激活露出完整 - [ ] 源码

        const markerText = docText.slice(taskMarker.from, taskMarker.to)
        rawReplaces.push({
          from: listMark.from,
          to: taskMarker.to,
          kind: 'checkbox',
          checked: markerText.toLowerCase() === '[x]'
        })
        return
      }

      // 2. 分割线（仅 HorizontalRule，SetextHeading2 的 --- 下划线不会走到这里）
      if (ref.type.name === 'HorizontalRule') {
        const lineFrom = lineStartAt(docText, ref.node.from)
        const lineEnd = lineEndAt(docText, ref.node.from)
        if (!isRangeActive(lineFrom, lineEnd, selections)) {
          rawReplaces.push({ from: lineFrom, to: lineEnd, kind: 'hr' })
        }
        return
      }

      // 3. 围栏代码块（FencedCode）
      if (ref.type.name === 'FencedCode') {
        const codeMarks: SyntaxNode[] = []
        let infoNode: SyntaxNode | null = null
        const codeTextNodes: SyntaxNode[] = []
        for (let child = ref.node.firstChild; child; child = child.nextSibling) {
          if (child.type.name === 'CodeMark') codeMarks.push(child)
          else if (child.type.name === 'CodeInfo') infoNode = child
          else if (child.type.name === 'CodeText') codeTextNodes.push(child)
        }
        if (codeMarks.length === 0) return

        const firstMark = codeMarks[0]
        const lastMark = codeMarks[codeMarks.length - 1]
        const firstLineEnd = lineEndAt(docText, firstMark.from)

        // F-59 / F-61 外壳标签解析（忽略大小写 + 别名）：已支持语言统一规范角标，其它非空标签取首词（剥离参数尾巴），空标签 code
        const infoRawText = infoNode ? docText.slice(infoNode.from, infoNode.to) : ''
        const resolvedLang = resolveCodeBlockLanguage(infoRawText)

        // 灰底行样式无论激活与否都保留（形成连续圆角代码框）
        const allLineStarts = lineStartsInRange(docText, ref.node.from, ref.node.to)
        for (const ls of allLineStarts) {
          addLineClass(ls, 'lp-codeblock-line')
        }
        if (allLineStarts.length > 0) {
          addLineClass(allLineStarts[0], 'lp-codeblock-first')
          addLineClass(allLineStarts[allLineStarts.length - 1], 'lp-codeblock-last')
        }

        // F-59 / F-61 / F-70 代码正文语法上色：未闭合代码块与光标进入块内（激活态）也照常上色，只放颜色 mark 不藏任何代码字符。
        // F-70：引用块（> ）与列表缩进内多行代码会被 Lezer 拆成多个 CodeText 子节点；先拼接成完整纯代码一次扫描保留跨行注释/字符串状态，
        // 再把 token 区间映射回各真实 CodeText 原文片段，绝不覆盖 > 或缩进容器间隔，也不与下方围栏 replace 区间相交。
        if (resolvedLang.highlightKind && codeTextNodes.length > 0) {
          let combinedText = ''
          const segments: Array<{ docFrom: number; textFrom: number; textTo: number }> = []
          for (const node of codeTextNodes) {
            const piece = docText.slice(node.from, node.to)
            if (piece.length === 0) continue
            segments.push({
              docFrom: node.from,
              textFrom: combinedText.length,
              textTo: combinedText.length + piece.length
            })
            combinedText += piece
          }
          if (combinedText.length > 0) {
            const tokens = computeLanguageCodeTokens(resolvedLang.highlightKind, combinedText)
            for (const tk of tokens) {
              for (const seg of segments) {
                if (tk.to <= seg.textFrom) break
                if (tk.from >= seg.textTo) continue
                const s = Math.max(tk.from, seg.textFrom)
                const e = Math.min(tk.to, seg.textTo)
                if (e > s) {
                  rawMarks.push({
                    from: seg.docFrom + (s - seg.textFrom),
                    to: seg.docFrom + (e - seg.textFrom),
                    className: CODE_ROLE_CLASS_NAMES[tk.role]
                  })
                }
              }
            }
          }
        }

        const active = isRangeActive(ref.node.from, ref.node.to, selections)
        // 未闭合（首尾围栏 < 2）或激活态：不隐藏/替换围栏，保持源码可见
        if (active || codeMarks.length < 2) return

        // 首行：保留前导缩进，将 [firstMark.from, 首行行尾] 替换为语言角标（绝不包含换行符）
        rawReplaces.push({
          from: firstMark.from,
          to: firstLineEnd,
          kind: 'lang',
          lang: resolvedLang.badgeText
        })

        // 末行：将 [lastMark.from, 末行行尾] 隐藏为空；保留正常行高圆角背景行作底部留白（不改行高以保证行号对齐）
        const lastLineEnd = lineEndAt(docText, lastMark.from)
        if (lastLineEnd > lastMark.from) {
          rawReplaces.push({
            from: lastMark.from,
            to: lastLineEnd,
            kind: 'hide'
          })
        }
      }
    }
  })

  // 汇总去重 + 排序 + 防重叠，保证非空 replace 区间两两绝不重叠
  const seen = new Set<string>()
  const deduped: ExtraReplaceItem[] = []
  for (const r of rawReplaces) {
    const key = `${r.from}:${r.to}:${r.kind}:${r.checked ?? ''}:${r.lang ?? ''}`
    if (!seen.has(key) && r.to > r.from) {
      seen.add(key)
      deduped.push(r)
    }
  }
  deduped.sort((a, b) => a.from - b.from || b.to - a.to)
  const replaces: ExtraReplaceItem[] = []
  for (const item of deduped) {
    const prev = replaces[replaces.length - 1]
    if (!prev || item.from >= prev.to) {
      replaces.push(item)
    }
  }

  const lines: ExtraLineItem[] = Array.from(lineClassMap.entries())
    .map(([lineFrom, set]) => ({ lineFrom, className: Array.from(set).join(' ') }))
    .sort((a, b) => a.lineFrom - b.lineFrom)

  const marks: ExtraMarkItem[] = []
  const sortedMarks = [...rawMarks].sort((a, b) => a.from - b.from || b.to - a.to)
  for (const m of sortedMarks) {
    if (m.to <= m.from) continue
    const prev = marks[marks.length - 1]
    if (!prev || m.from >= prev.to) marks.push(m)
  }

  return { replaces, lines, marks }
}
