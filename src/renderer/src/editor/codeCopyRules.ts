// 界面层 · 代码块一键复制纯规则（F-42）
// 只做语法树区间收集、二分定位与纯代码文本提取/按钮几何计算，不 import Vue、不碰 DOM、不读写剪贴板，可在纯 Node 中单测
import type { EditorState } from '@codemirror/state'
import { syntaxTree, ensureSyntaxTree } from '@codemirror/language'

export interface CodeCopyBlockRange {
  /** FencedCode 节点起点（文档偏移） */
  from: number
  /** FencedCode 节点终点（文档偏移） */
  to: number
  /** 首行（围栏所在行）行首偏移，用于定位首行 .cm-line DOM */
  firstLineFrom: number
}

export interface PureCodeExtract {
  /** 纯代码正文原文（全部 CodeText 子节点 sliceString 拼接，不 trim 非空原文） */
  text: string
  /** 是否空代码块（无任何可见代码字符，只含空白或换行，或根本没有 CodeText） */
  isEmpty: boolean
  /** 展示用代码行数（空块为 0；末尾单个换行符不额外算一个空行） */
  lineCount: number
}

export interface CopyButtonAnchorInput {
  /** 首行 .cm-line 顶边（相对视口） */
  lineTop: number
  /** 首行 .cm-line 右缘（相对视口） */
  lineRight: number
  /** 编辑器 view.dom 顶边（相对视口） */
  editorTop: number
  /** 编辑器 view.dom 右缘（相对视口） */
  editorRight: number
  /** 滚动容器 view.scrollDOM 可视区顶边（相对视口） */
  scrollerTop: number
  /** 滚动容器 view.scrollDOM 可视区底边（相对视口） */
  scrollerBottom: number
  /** 按钮高度像素（默认 19） */
  buttonHeight?: number
}

export interface CopyButtonAnchorPos {
  /** CSS right（相对 view.dom 右缘） */
  right: number
  /** CSS top（相对 view.dom 顶边） */
  top: number
}

const MAX_PARSE_TIMEOUT_MS = 30
const COPY_EXTRACT_TIMEOUT_MS = 50
const BUTTON_RIGHT_INSET_PX = 10

/**
 * 收集当前语法树中全部围栏代码块的轻量区间索引（只收集数字区间，不拼字符串，供鼠标移动高频二分定位）。
 * 使用 ensureSyntaxTree 强制解析，防止增量解析预算导致大文档后半部分只有半截语法树。
 */
export function collectCodeCopyBlockRanges(state: EditorState): CodeCopyBlockRange[] {
  const docLength = state.doc.length
  if (docLength === 0) return []
  const tree = ensureSyntaxTree(state, docLength, MAX_PARSE_TIMEOUT_MS) ?? syntaxTree(state)
  const safeEnd = Math.min(docLength, tree.length)
  if (safeEnd <= 0) return []

  const out: CodeCopyBlockRange[] = []
  tree.iterate({
    from: 0,
    to: safeEnd,
    enter(ref) {
      if (ref.type.name !== 'FencedCode') return
      out.push({
        from: ref.from,
        to: ref.to,
        firstLineFrom: state.doc.lineAt(ref.from).from
      })
      return false
    }
  })
  out.sort((a, b) => a.from - b.from || a.to - b.to)
  return out
}

/** 在按 from 升序排列的代码块区间中二分查找包含 pos 的代码块（pos 落在块边界上也归属该块） */
export function findCodeCopyBlockAt(
  ranges: readonly CodeCopyBlockRange[],
  pos: number
): CodeCopyBlockRange | null {
  let lo = 0
  let hi = ranges.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const b = ranges[mid]
    if (pos < b.from) hi = mid - 1
    else if (pos > b.to) lo = mid + 1
    else return b
  }
  return null
}

/** 展示用代码行数（空串或纯空白为 0；末尾恰好一个换行符不额外多算空行） */
export function countPureCodeLines(text: string): number {
  if (text.trim().length === 0) return 0
  const withoutTailNewline = text.endsWith('\n') ? text.slice(0, -1) : text
  if (withoutTailNewline.length === 0) return 0
  return withoutTailNewline.split('\n').length
}

/**
 * 点击复制瞬间按首行块起点现取该代码块最新纯代码文本（防止缓存过期）。
 * 遍历该 FencedCode 全部直属 CodeText 子节点用 doc.sliceString 原文拼接：
 * 不含围栏与语言参数，不含引用块 > 或列表缩进前缀，内部缩进与空行原样保留。
 */
export function extractCodeCopyText(state: EditorState, blockFrom: number): PureCodeExtract {
  const docLength = state.doc.length
  const tree = ensureSyntaxTree(state, docLength, COPY_EXTRACT_TIMEOUT_MS) ?? syntaxTree(state)
  const safeEnd = Math.min(docLength, tree.length)
  if (safeEnd <= 0 || blockFrom < 0 || blockFrom >= safeEnd) {
    return { text: '', isEmpty: true, lineCount: 0 }
  }

  const parts: string[] = []
  let found = false
  tree.iterate({
    from: blockFrom,
    to: safeEnd,
    enter(ref) {
      if (ref.type.name !== 'FencedCode') return
      if (ref.from !== blockFrom) return false
      found = true
      const node = ref.node
      for (let c = node.firstChild; c; c = c.nextSibling) {
        if (c.type.name === 'CodeText') {
          parts.push(state.doc.sliceString(c.from, c.to))
        }
      }
      return false
    }
  })

  if (!found) return { text: '', isEmpty: true, lineCount: 0 }
  const text = parts.join('')
  const isEmpty = text.trim().length === 0
  return { text, isEmpty, lineCount: isEmpty ? 0 : countPureCodeLines(text) }
}

/**
 * 计算样式 D 按钮在 view.dom 内的绝对定位 right / top：
 * 右缘距首行灰框右缘 10px（按钮变宽向左生长不跳动）；非滚动时与首行顶边对齐；
 * 长块首行滚出视口上方而鼠标仍在块内时吸顶在滚动可视区顶缘内侧；完全不在可视区内返回 null。
 */
export function computeCopyButtonAnchor(input: CopyButtonAnchorInput): CopyButtonAnchorPos | null {
  const btnHeight = input.buttonHeight ?? 19
  const right = Math.max(0, Math.round(input.editorRight - input.lineRight + BUTTON_RIGHT_INSET_PX))
  const rawTop = input.lineTop - input.editorTop
  const visibleTopInset = Math.round(input.scrollerTop - input.editorTop + 1)
  const top = Math.max(Math.round(rawTop), visibleTopInset)
  const bottomLimit = Math.floor(input.scrollerBottom - input.editorTop - btnHeight)
  if (top > bottomLimit) return null
  return { right, top }
}
