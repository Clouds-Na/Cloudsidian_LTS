// 界面层 · JSX / TSX 代码块高亮纯规则（F-58-1 从需求之一）
// 核心设计：「显式上下文栈（JS 上下文 / JSX 正文上下文）+ JS 区间切片复用现有 computeCLikeTokens」——
// - JS 代码区间（顶层 JS、标签属性 {...} 内部、子节点 {...} 内部）收集为互不重叠切片，交给已上线的 JS/TS 扫描器加偏移合入；
// - JSX 标签名/属性名/属性值字符串分别染 keyword/special/string（与 HTML/Vue 标签三色一致）；
// - JSX 正文上下文只认 { 与 <，文本中的撇号 Don't、普通 > 等绝不触发 JS 字符串或标签规则。
// 单向依赖：clikeHighlightRules ← jsxHighlightRules ← pythonHighlightRules。零 Vue / DOM / Electron 依赖。

import { computeCLikeTokens } from './clikeHighlightRules'
import type { CLikeTokenRole } from './clikeHighlightRules'

export type JsxLanguageKind = 'jsx' | 'tsx'

export interface JsxTokenRange {
  from: number
  to: number
  role: CLikeTokenRole
}

interface TextRange {
  from: number
  to: number
}

interface JsContext {
  type: 'js'
  /** 当前 JS 上下文内嵌套的普通 { 深度（用于区分对象/代码块 {} 与 JSX 外层包裹 {...}） */
  depth: number
  /** 是否代码块根 JS 上下文（根上下文不随 } 弹出） */
  isRoot: boolean
  /** 当前连续 JS 区间起点；-1 表示因进入子 JSX 标签而暂时挂起 */
  runStart: number
}

interface JsxTextContext {
  type: 'jsxText'
  /** 当前打开的 JSX 标签名（片段 <> 为空字符串，仅作记录不用于强校验） */
  tag: string
}

type JsxContext = JsContext | JsxTextContext

interface ParsedJsxTag {
  end: number
  selfClosed: boolean
  name: string
  tagTokens: JsxTokenRange[]
  jsSlices: TextRange[]
}

const JSX_PREV_KEYWORDS = new Set([
  'return',
  'default',
  'case',
  'do',
  'else',
  'yield',
  'typeof',
  'void'
])

function isIdentChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9_]/.test(ch))
}

/** 跳过普通引号串（遇裸换行截断防漏引号吞后文， escapes 控制反斜杠转义） */
function skipQuote(s: string, i: number, q: string, stopAtNewline: boolean): number {
  const n = s.length
  let p = i + 1
  while (p < n) {
    const c = s[p]
    if (c === '\\') {
      p += p + 1 < n ? 2 : 1
      continue
    }
    if (stopAtNewline && (c === '\n' || c === '\r')) return p
    if (c === q) return p + 1
    p++
  }
  return n
}

/** JS 上下文专用的整段跳过：字符串（'、"、`）与注释（//、块注释）；非起点返回 -1 */
function skipJsLikeToken(s: string, i: number): number {
  const ch = s[i]
  const n = s.length
  if (ch === "'" || ch === '"') return skipQuote(s, i, ch, true)
  if (ch === '`') return skipQuote(s, i, '`', false)
  if (ch === '/' && s[i + 1] === '/') {
    let p = i + 2
    while (p < n && s[p] !== '\n' && s[p] !== '\r') p++
    return p
  }
  if (ch === '/' && s[i + 1] === '*') {
    const end = s.indexOf('*/', i + 2)
    return end === -1 ? n : end + 2
  }
  return -1
}

/** 跳过平衡的 { ... }（内部跳过 JS 字符串/模板串/注释），返回配对 } 的下标；未闭合返回 n */
function skipBalancedJsBraces(s: string, openPos: number): number {
  const n = s.length
  let depth = 0
  let p = openPos
  while (p < n) {
    const sk = skipJsLikeToken(s, p)
    if (sk > p) {
      p = sk
      continue
    }
    if (s[p] === '{') depth++
    else if (s[p] === '}') {
      depth--
      if (depth === 0) return p
    }
    p++
  }
  return n
}

/**
 * JSX / TSX 词法扫描：
 * - 标签候选采用局部缓存，只有完整闭合为 > 或 /> 才提交区间；遇逗号/分号/嵌套 < 或单字母大写标签名 + extends 直接否决回退给 JS；
 * - 从而 <T,> 与 <T extends ...> 泛型箭头、Array<string>、a < b 均保留给 JS/TS 扫描器正常染色；
 * - 已知与 TS 官方一致的边界：TSX 中无逗号无约束的裸 <T>(x: T) => x 同样会被视为 JSX（TS 官方规则即如此）。
 */
export function computeJsxTokens(kind: JsxLanguageKind, codeText: string): JsxTokenRange[] {
  const clikeKind = kind === 'tsx' ? 'typescript' : 'javascript'
  const n = codeText.length
  const tagTokens: JsxTokenRange[] = []
  const jsSlices: TextRange[] = []
  const stack: JsxContext[] = [{ type: 'js', depth: 0, isRoot: true, runStart: 0 }]
  let i = 0

  const isJsxNameChar = (c: string | undefined): boolean => Boolean(c && /[A-Za-z0-9_.:$-]/.test(c))

  function tryParseOpenTag(start: number): ParsedJsxTag | null {
    if (codeText[start] !== '<') return null
    if (codeText[start + 1] !== '>' && !/[A-Za-z]/.test(codeText[start + 1] || '')) return null

    const localTagTokens: JsxTokenRange[] = []
    const localJsSlices: TextRange[] = []
    const isFrag = codeText[start + 1] === '>'
    let j = start + 1
    const nameStart = j
    if (!isFrag) {
      while (j < n && isJsxNameChar(codeText[j])) j++
      localTagTokens.push({ from: nameStart, to: j, role: 'keyword' })
    }
    const tagName = codeText.slice(nameStart, j)
    if (isFrag) j++

    // TSX 泛型组件类型参数：<Item<string> ... />（标签名后紧贴 <...> 且同行内能配对闭合时，
    // 类型参数内部切片交给 TS/JS 扫描器染色，再继续解析后面的标签属性）
    if (!isFrag && codeText[j] === '<') {
      let k = j
      let angleDepth = 0
      let typeClose = -1
      let aborted = false
      while (k < n) {
        const tc = codeText[k]
        if (tc === '\n' || tc === '\r' || tc === ';') {
          aborted = true
          break
        }
        if (tc === '"' || tc === "'") {
          k = skipQuote(codeText, k, tc, true)
          continue
        }
        if (tc === '<') angleDepth++
        else if (tc === '>') {
          angleDepth--
          if (angleDepth === 0) {
            typeClose = k
            k++
            break
          }
        }
        k++
      }
      if (aborted || typeClose === -1) return null
      localJsSlices.push({ from: j + 1, to: typeClose })
      j = k
    }

    let selfClosed = false
    let closedOk = false

    if (isFrag) {
      closedOk = true
    } else {
      while (j < n) {
        const c = codeText[j]
        if (c === ' ' || c === '\t' || c === '\r' || c === '\n') {
          j++
          continue
        }
        // TS 泛型 <T,> 或分号等非法 JSX 分隔符：直接否决
        if (c === ',' || c === ';' || c === '<') return null
        if (c === '>') {
          closedOk = true
          j++
          break
        }
        if (c === '/' && codeText[j + 1] === '>') {
          closedOk = true
          selfClosed = true
          j += 2
          break
        }
        if (c === '{') {
          const closeBrace = skipBalancedJsBraces(codeText, j)
          if (closeBrace > j + 1) {
            localJsSlices.push({ from: j + 1, to: closeBrace })
          }
          j = closeBrace < n ? closeBrace + 1 : n
          continue
        }
        if (c === '"' || c === "'") {
          const end = skipQuote(codeText, j, c, true)
          localTagTokens.push({ from: j, to: end, role: 'string' })
          j = end
          continue
        }
        if (c === '=' || c === '/') {
          j++
          continue
        }
        if (/[A-Za-z_$]/.test(c)) {
          const st = j
          while (j < n && /[A-Za-z0-9_$:-]/.test(codeText[j])) j++
          const attrWord = codeText.slice(st, j)
          // TSX 泛型约束消歧：<T extends unknown> 视为泛型而非单字母组件属性
          if (attrWord === 'extends' && /^[A-Z]$/.test(tagName)) return null
          localTagTokens.push({ from: st, to: j, role: 'special' })
          continue
        }
        return null
      }
    }

    if (!closedOk) return null
    return { end: j, selfClosed, name: tagName, tagTokens: localTagTokens, jsSlices: localJsSlices }
  }

  function commitTag(parsed: ParsedJsxTag): void {
    for (const t of parsed.tagTokens) tagTokens.push(t)
    for (const r of parsed.jsSlices) jsSlices.push(r)
  }

  /** 在 JS 上下文中判断 < 是否可能是 JSX 标签起点（防把 a < b 比较与泛型当 JSX） */
  function canStartJsxInJs(pos: number): boolean {
    if (codeText[pos] !== '<') return false
    if (codeText[pos + 1] !== '>' && !/[A-Za-z]/.test(codeText[pos + 1] || '')) return false
    let p = pos - 1
    while (p >= 0 && /\s/.test(codeText[p])) p--
    if (p < 0) return true
    const pc = codeText[p]
    if ('([{=,:?!&|+-*%~^;'.includes(pc)) return true
    if (pc === '>' && codeText[p - 1] === '=') return true
    if (/[A-Za-z_]/.test(pc)) {
      const e = p + 1
      let st = p
      while (st >= 0 && isIdentChar(codeText[st])) st--
      return JSX_PREV_KEYWORDS.has(codeText.slice(st + 1, e))
    }
    return false
  }

  while (i < n) {
    const top = stack[stack.length - 1]

    if (top.type === 'js') {
      if (top.runStart === -1) top.runStart = i
      const ch = codeText[i]

      const sk = skipJsLikeToken(codeText, i)
      if (sk > i) {
        i = sk
        continue
      }

      if (ch === '<' && canStartJsxInJs(i)) {
        const parsed = tryParseOpenTag(i)
        if (parsed) {
          if (i > top.runStart && /\S/.test(codeText.slice(top.runStart, i))) {
            jsSlices.push({ from: top.runStart, to: i })
          }
          commitTag(parsed)
          i = parsed.end
          if (parsed.selfClosed) {
            top.runStart = i
          } else {
            top.runStart = -1
            stack.push({ type: 'jsxText', tag: parsed.name })
          }
          continue
        }
      }

      if (ch === '{') {
        top.depth++
        i++
        continue
      }
      if (ch === '}') {
        if (top.depth > 0) {
          top.depth--
          i++
          continue
        }
        if (!top.isRoot) {
          if (i > top.runStart && /\S/.test(codeText.slice(top.runStart, i))) {
            jsSlices.push({ from: top.runStart, to: i })
          }
          stack.pop()
          i++
          continue
        }
      }
      i++
      continue
    }

    // JSX 正文上下文：只认 { 和 <，普通文本中的撇号与引号不当字符串起点
    const ch = codeText[i]
    if (ch === '<') {
      if (codeText[i + 1] === '/') {
        if (codeText[i + 2] === '>') {
          // 闭合片段 </>：向下找最近的片段上下文（其上方未闭合子标签一并回退自愈），找不到则不弹栈
          for (let idx = stack.length - 1; idx > 0; idx--) {
            const c = stack[idx]
            if (c.type === 'jsxText' && c.tag === '') {
              stack.splice(idx)
              break
            }
          }
          i += 3
          continue
        }
        let j = i + 2
        const ns = j
        while (j < n && isJsxNameChar(codeText[j])) j++
        const ne = j
        while (j < n && codeText[j] !== '>' && codeText[j] !== '\n' && codeText[j] !== '\r') j++
        if (codeText[j] === '>') {
          const closeName = codeText.slice(ns, ne)
          if (ne > ns) tagTokens.push({ from: ns, to: ne, role: 'keyword' })
          // 按闭合标签名从栈顶向下配对回退，避免局部错配把后续 JS 卡在 JSX 正文模式
          for (let idx = stack.length - 1; idx > 0; idx--) {
            const c = stack[idx]
            if (c.type === 'jsxText' && c.tag === closeName) {
              stack.splice(idx)
              break
            }
          }
          i = j + 1
          continue
        }
        i++
        continue
      }
      const parsed = tryParseOpenTag(i)
      if (parsed) {
        commitTag(parsed)
        i = parsed.end
        if (!parsed.selfClosed) {
          stack.push({ type: 'jsxText', tag: parsed.name })
        }
        continue
      }
    }
    if (ch === '{') {
      stack.push({ type: 'js', depth: 0, isRoot: false, runStart: i + 1 })
      i++
      continue
    }
    i++
  }

  for (const ctx of stack) {
    if (ctx.type === 'js' && ctx.runStart !== -1 && n > ctx.runStart) {
      if (/\S/.test(codeText.slice(ctx.runStart, n))) {
        jsSlices.push({ from: ctx.runStart, to: n })
      }
    }
  }

  // 排序并合并未重叠/相邻 JS 切片后，切片复用现有 JS/TS 扫描器
  const sortedSlices = jsSlices.slice().sort((a, b) => a.from - b.from || a.to - b.to)
  const merged: TextRange[] = []
  for (const sl of sortedSlices) {
    if (sl.to <= sl.from) continue
    const last = merged[merged.length - 1]
    if (last && sl.from <= last.to) {
      last.to = Math.max(last.to, sl.to)
    } else {
      merged.push({ from: sl.from, to: sl.to })
    }
  }

  const jsTokens: JsxTokenRange[] = []
  for (const sl of merged) {
    const inner = computeCLikeTokens(clikeKind, codeText.slice(sl.from, sl.to))
    for (const tk of inner) {
      jsTokens.push({ from: sl.from + tk.from, to: sl.from + tk.to, role: tk.role })
    }
  }

  // 合并并加最后一道不重叠防线（确保外层 Decoration.set 永远不会遇到交叉区间）
  const all = [...tagTokens, ...jsTokens].sort((a, b) => a.from - b.from || a.to - b.to)
  const out: JsxTokenRange[] = []
  let lastTo = -1
  for (const tk of all) {
    if (tk.from < lastTo || tk.to <= tk.from) continue
    out.push(tk)
    lastTo = tk.to
  }
  return out
}
