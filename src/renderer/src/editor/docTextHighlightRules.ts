// 界面层 · Markdown 代码块与 LaTeX 文档格式高亮纯规则（F-58-3 从需求之一）
// - Markdown 代码块：只给示例源码的语法标记上色（不渲染预览、不藏字）——标题 #、列表/引用符、粗体、行内代码、HTML 注释；
// - LaTeX：\命令与转义符先行消费（防 \% 触发注释、\$ 触发数学），% 行注释，$...$ 与 $$...$$ 数学段。
// 零 Vue / DOM / Electron 依赖，仅 import 底层角色类型，可在纯 Node 直接编译单测。

import type { CLikeTokenRole } from './clikeHighlightRules'

export interface DocTextTokenRange {
  from: number
  to: number
  role: CLikeTokenRole
}

// ============================================================================
// Markdown 代码块
// ============================================================================

/**
 * Markdown 示例源码标记高亮：
 * - 行首标题 #（1~6 个后跟空白）、列表符与引用 > 标记染色；粗体 **...** / __...__ 片段染蓝；
 * - 行内代码反引号串（支持多反引号定界）暖橘；HTML 注释支持跨行完整绿；
 * - 围栏代码块（波浪线或反引号）内正文不做 Markdown 染色；斜体与链接 URL 刻意不拆色防误染。
 */
export function computeMarkdownBlockTokens(codeText: string): DocTextTokenRange[] {
  const out: DocTextTokenRange[] = []
  const n = codeText.length

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  let ls = 0
  let fenceDelim: string | null = null
  let inHtmlComment = false

  while (ls <= n) {
    let le = ls
    while (le < n && codeText[le] !== '\n' && codeText[le] !== '\r') le++
    const line = codeText.slice(ls, le)
    let indent = 0
    while (indent < line.length && line[indent] === ' ') indent++
    const rest = line.slice(indent)

    if (inHtmlComment) {
      // 多行 HTML 注释续行：从行首染到 --> 或本行尾
      const closeRel = line.indexOf('-->')
      const stop = closeRel === -1 ? le : ls + closeRel + 3
      push(ls, stop, 'comment')
      if (closeRel !== -1) {
        inHtmlComment = false
        scanInlineMarkdown(stop, ls + line.length)
      }
    } else if (fenceDelim === null && (rest.startsWith('~~~') || rest.startsWith('```'))) {
      const d = rest.startsWith('~~~') ? '~~~' : '```'
      fenceDelim = d
      push(ls + indent, ls + line.length, 'keyword')
    } else if (fenceDelim !== null) {
      if (rest.startsWith(fenceDelim)) {
        fenceDelim = null
        push(ls + indent, ls + line.length, 'keyword')
      }
      // 围栏内部其余正文行不染色
    } else {
      const hm = /^(#{1,6})(?=\s|$)/.exec(rest)
      if (hm) {
        push(ls + indent, ls + indent + hm[1].length, 'keyword')
        scanInlineMarkdown(ls + indent + hm[1].length, ls + line.length)
      } else {
        let bodyStart = ls + indent
        const lm = /^([-+*])(?=\s)/.exec(rest) || /^\d+\.(?=\s)/.exec(rest)
        const qm = /^>/.exec(rest)
        if (lm) {
          push(bodyStart, bodyStart + lm[0].length, 'special')
          bodyStart += lm[0].length
        } else if (qm) {
          push(bodyStart, bodyStart + 1, 'special')
          bodyStart++
        }
        scanInlineMarkdown(bodyStart, ls + line.length)
      }
    }

    if (le >= n) break
    ls = codeText[le] === '\r' && codeText[le + 1] === '\n' ? le + 2 : le + 1
  }

  function scanInlineMarkdown(from: number, to: number): void {
    let p = from
    while (p < to) {
      if (codeText.startsWith('<!--', p)) {
        const endIdx = codeText.indexOf('-->', p + 4)
        if (endIdx === -1 || endIdx + 3 > to) {
          push(p, to, 'comment')
          inHtmlComment = true
          return
        }
        push(p, endIdx + 3, 'comment')
        p = endIdx + 3
        continue
      }
      if (codeText[p] === '`') {
        let j = p
        while (j < to && codeText[j] === '`') j++
        const runLen = j - p
        let closePos = -1
        let k = j
        while (k < to) {
          const idx = codeText.indexOf('`', k)
          if (idx === -1 || idx >= to) break
          let e = idx
          while (e < to && codeText[e] === '`') e++
          if (e - idx === runLen) {
            closePos = e
            break
          }
          k = e
        }
        if (closePos !== -1) {
          push(p, closePos, 'string')
          p = closePos
          continue
        }
        p = j
        continue
      }
      if (codeText.startsWith('**', p) || codeText.startsWith('__', p)) {
        const mark = codeText.slice(p, p + 2)
        const close = codeText.indexOf(mark, p + 2)
        if (close !== -1 && close + 2 <= to) {
          push(p, close + 2, 'keyword')
          p = close + 2
          continue
        }
      }
      p++
    }
  }

  return out
}

// ============================================================================
// LaTeX
// ============================================================================

/**
 * LaTeX 词法扫描：
 * - 主循环第一分支处理 \ 命令与单字符转义（\% 与 \$ 整段被消费，因此不会触发 % 注释或 $ 数学模式）；
 * - % 到行尾绿注释；$$...$$ 跨行展示数学整段暖橘，$...$ 行内数学单行配对（未闭合遇换行不染色防吞后文）；
 * - 文本数字染浅绿；\{...\} 环境名与花括号保持默认浅色。
 */
export function computeLatexTokens(codeText: string): DocTextTokenRange[] {
  const out: DocTextTokenRange[] = []
  const n = codeText.length
  let i = 0

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]
    if (ch === '\\') {
      if (codeText[i + 1] && /[A-Za-z]/.test(codeText[i + 1])) {
        let p = i + 2
        while (p < n && /[A-Za-z]/.test(codeText[p])) p++
        push(i, p, 'keyword')
        i = p
        continue
      }
      if (i + 1 < n) {
        push(i, i + 2, 'keyword')
        i += 2
        continue
      }
      i++
      continue
    }
    if (ch === '%') {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }
    if (codeText.startsWith('$$', i)) {
      let p = i + 2
      while (p < n) {
        if (codeText[p] === '\\') {
          p += 2
          continue
        }
        if (codeText.startsWith('$$', p)) {
          p += 2
          break
        }
        p++
      }
      push(i, Math.min(p, n), 'string')
      i = Math.min(p, n)
      continue
    }
    if (ch === '$') {
      let p = i + 1
      let closed = false
      while (p < n && codeText[p] !== '\n' && codeText[p] !== '\r') {
        if (codeText[p] === '\\') {
          p += 2
          continue
        }
        if (codeText[p] === '$') {
          p++
          closed = true
          break
        }
        p++
      }
      if (closed) {
        push(i, p, 'string')
        i = p
      } else {
        i++
      }
      continue
    }
    if (/[0-9]/.test(ch)) {
      const start = i
      while (i < n && /[0-9]/.test(codeText[i])) i++
      push(start, i, 'number')
      continue
    }

    i++
  }

  return out
}
