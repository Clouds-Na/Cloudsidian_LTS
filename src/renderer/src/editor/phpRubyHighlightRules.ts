// 界面层 · PHP 与 Ruby 动态脚本语言代码块高亮纯规则（F-58-1 从需求之一）
// 两套相互独立的纯词法扫描函数（参照 styleDataHighlightRules.ts 同文件多导出模式）：
// - PHP：全文按 PHP 词法处理（无 <?php 的片段也上色），$变量 整串 special，关键字/常量大小写不敏感，支持 Heredoc/Nowdoc；
// - Ruby：end 收尾动态语言，符号 :name、#{} 插值配对、正则/除号启发式、% 字面量、Heredoc FIFO 队列防左移误吞。
// 零 Vue / DOM / Electron 运行时依赖，颜色映射到现有 6 个 CLikeTokenRole，可在纯 Node 直接编译单测。

import type { CLikeTokenRole } from './clikeHighlightRules'

export interface PhpRubyTokenRange {
  from: number
  to: number
  role: CLikeTokenRole
}

function toSet(words: string): ReadonlySet<string> {
  return new Set(words.trim().split(/\s+/).filter(Boolean))
}

function isIdentStart(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z_]/.test(ch))
}

function isIdentChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9_]/.test(ch))
}

/** 跳过引号串；stopAtNewline=false 时允许跨裸换行（PHP 与 Ruby 的引号串语法均允许跨行） */
function skipQuote(
  s: string,
  i: number,
  q: string,
  stopAtNewline: boolean,
  escapes = true
): number {
  const n = s.length
  let p = i + 1
  while (p < n) {
    const c = s[p]
    if (escapes && c === '\\') {
      p += p + 1 < n ? 2 : 1
      continue
    }
    if (stopAtNewline && (c === '\n' || c === '\r')) return p
    if (c === q) return p + 1
    p++
  }
  return n
}

// ============================================================================
// PHP
// ============================================================================

const PHP_KEYWORDS = toSet(
  'abstract and array as break callable case catch class clone const continue declare default die do echo else elseif empty enddeclare endfor endif endswitch endwhile eval exit extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield from int float string bool void mixed object iterable'
)
const PHP_CONSTANTS = toSet('true false null')

/** 尝试识别 PHP Heredoc / Nowdoc：整行匹配闭合标签，返回区间列表与下一个扫描位置 */
function tryPhpHeredoc(
  s: string,
  i: number
): { ranges: Array<{ from: number; to: number }>; next: number } | null {
  const n = s.length
  if (!s.startsWith('<<<', i)) return null
  let p = i + 3
  while (s[p] === ' ' || s[p] === '\t') p++
  const quote = s[p] === "'" || s[p] === '"' ? s[p] : null
  if (quote) p++
  const lStart = p
  while (p < n && isIdentChar(s[p])) p++
  const label = s.slice(lStart, p)
  if (!label || !/[A-Za-z_]/.test(label[0])) return null
  if (quote) {
    if (s[p] !== quote) return null
    p++
  }
  let k = p
  while (s[k] === ' ' || s[k] === '\t') k++
  if (!(s[k] === '\n' || (s[k] === '\r' && s[k + 1] === '\n'))) return null

  const bodyStart = s[k] === '\r' ? k + 2 : k + 1
  const re = new RegExp('^[ \\t]*' + label + '[ \\t]*;?[ \\t]*$', 'gm')
  re.lastIndex = bodyStart
  const m = re.exec(s)
  if (!m) {
    return {
      ranges: [
        { from: i, to: p },
        { from: bodyStart, to: n }
      ],
      next: n
    }
  }
  const lblOffset = m[0].indexOf(label)
  const closeLblEnd = m.index + lblOffset + label.length
  return {
    ranges: [
      { from: i, to: p },
      { from: bodyStart, to: closeLblEnd }
    ],
    next: closeLblEnd
  }
}

/**
 * PHP 词法扫描：
 * - 全文按 PHP 词法扫描（不带 <?php 的纯代码片段同样高亮），<?php/<?=/<?/?> 标记染 special（<?xml 排除）；
 * - $变量（含 $$）整串 special；关键字与常量小写查表（大小写不敏感）；
 * - # 注释与 #[ 属性区分（跳过 #[ 让内部字符串正常染色）；// 注释遇 ?> 结束；Heredoc/Nowdoc 按整行闭合。
 */
export function computePhpTokens(codeText: string): PhpRubyTokenRange[] {
  const out: PhpRubyTokenRange[] = []
  const n = codeText.length
  let i = 0

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++
      continue
    }

    const low5 = codeText.slice(i, i + 5).toLowerCase()
    if (low5 === '<?php' && !isIdentChar(codeText[i + 5])) {
      push(i, i + 5, 'special')
      i += 5
      continue
    }
    if (codeText.startsWith('<?=', i)) {
      push(i, i + 3, 'special')
      i += 3
      continue
    }
    if (codeText.startsWith('<?', i) && low5 !== '<?xml') {
      push(i, i + 2, 'special')
      i += 2
      continue
    }
    if (codeText.startsWith('?>', i)) {
      push(i, i + 2, 'special')
      i += 2
      continue
    }

    // 注释：//（遇 ?> 提前结束）、#（#[ 属性除外）、块注释
    if (ch === '/' && codeText[i + 1] === '/') {
      const start = i
      while (
        i < n &&
        codeText[i] !== '\n' &&
        codeText[i] !== '\r' &&
        !codeText.startsWith('?>', i)
      ) {
        i++
      }
      push(start, i, 'comment')
      continue
    }
    if (ch === '#') {
      if (codeText[i + 1] === '[') {
        i += 2
        continue
      }
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }
    if (ch === '/' && codeText[i + 1] === '*') {
      const start = i
      const end = codeText.indexOf('*/', i + 2)
      i = end === -1 ? n : end + 2
      push(start, i, 'comment')
      continue
    }

    // Heredoc / Nowdoc
    if (codeText.startsWith('<<<', i)) {
      const hd = tryPhpHeredoc(codeText, i)
      if (hd) {
        for (const r of hd.ranges) push(r.from, r.to, 'string')
        i = Math.max(hd.next, i + 1)
        continue
      }
    }

    if (ch === "'" || ch === '"' || ch === '`') {
      const end = skipQuote(codeText, i, ch, false, true)
      push(i, end, 'string')
      i = end
      continue
    }

    if (ch === '$') {
      let p = i
      while (codeText[p] === '$') p++
      if (isIdentStart(codeText[p])) {
        p++
        while (p < n && isIdentChar(codeText[p])) p++
        push(i, p, 'special')
        i = p
      } else {
        i = Math.max(p, i + 1)
      }
      continue
    }

    if (isIdentStart(ch)) {
      const start = i
      while (i < n && isIdentChar(codeText[i])) i++
      const word = codeText.slice(start, i).toLowerCase()
      if (PHP_KEYWORDS.has(word)) push(start, i, 'keyword')
      else if (PHP_CONSTANTS.has(word)) push(start, i, 'constant')
      continue
    }

    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(codeText[i + 1] || ''))) {
      const start = i
      if (ch === '0' && /[xXbB]/.test(codeText[i + 1] || '')) {
        i += 2
        while (i < n && /[0-9a-fA-F_]/.test(codeText[i])) i++
      } else {
        while (i < n && /[0-9_]/.test(codeText[i])) i++
        if (codeText[i] === '.' && /[0-9]/.test(codeText[i + 1] || '')) {
          i++
          while (i < n && /[0-9_]/.test(codeText[i])) i++
        }
        if (codeText[i] === 'e' || codeText[i] === 'E') {
          let j = i + 1
          if (codeText[j] === '+' || codeText[j] === '-') j++
          if (/[0-9]/.test(codeText[j] || '')) {
            i = j
            while (i < n && /[0-9_]/.test(codeText[i])) i++
          }
        }
      }
      push(start, i, 'number')
      continue
    }

    i++
  }

  return out
}

// ============================================================================
// Ruby
// ============================================================================

const RUBY_KEYWORDS = toSet(
  'alias and begin break case class def defined do else elsif end ensure for if in module next not or redo rescue retry return super then undef unless until when while yield require require_relative raise attr_reader attr_writer attr_accessor'
)
const RUBY_CONSTANTS = toSet('true false nil')
const RUBY_SPECIALS = toSet('self')
const RUBY_REGEX_PREV_KEYWORDS = toSet(
  'return when if unless while until and or not then do else elsif yield raise case in'
)

function isRubyRegexStart(s: string, i: number): boolean {
  let p = i - 1
  while (p >= 0 && (s[p] === ' ' || s[p] === '\t')) p--
  if (p < 0) return true
  const pc = s[p]
  if (/[A-Za-z0-9_)\]]/.test(pc)) {
    if (/[A-Za-z0-9_]/.test(pc)) {
      const e = p + 1
      let st = p
      while (st >= 0 && isIdentChar(s[st])) st--
      const word = s.slice(st + 1, e)
      return RUBY_REGEX_PREV_KEYWORDS.has(word)
    }
    return false
  }
  return true
}

function skipRubyDoubleString(s: string, i: number, q: string): number {
  const n = s.length
  let p = i + 1
  while (p < n) {
    if (s[p] === '\\') {
      p += 2
      continue
    }
    if (q === '"' && s[p] === '#' && s[p + 1] === '{') {
      p = skipRubyInterp(s, p + 1)
      continue
    }
    if (s[p] === q) return p + 1
    p++
  }
  return n
}

function skipRubyInterp(s: string, openBrace: number): number {
  const n = s.length
  let depth = 1
  let p = openBrace + 1
  while (p < n) {
    const c = s[p]
    if (c === "'") {
      p = skipQuote(s, p, "'", false, true)
      continue
    }
    if (c === '"') {
      p = skipRubyDoubleString(s, p, '"')
      continue
    }
    if (c === '#') {
      while (p < n && s[p] !== '\n') p++
      continue
    }
    if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return p + 1
    }
    p++
  }
  return n
}

interface RubyHeredocItem {
  label: string
  allowIndent: boolean
}

function findRubyHeredocTerm(
  s: string,
  startPos: number,
  label: string,
  allowIndent: boolean
): { lblEnd: number; nextStart: number } | null {
  const n = s.length
  let pos = startPos
  while (pos < n) {
    let e = pos
    while (e < n && s[e] !== '\n' && s[e] !== '\r') e++
    const line = s.slice(pos, e)
    const lead = allowIndent ? (line.match(/^[ \t]*/)?.[0].length ?? 0) : 0
    if (line.slice(lead).startsWith(label)) {
      let k = lead + label.length
      while (line[k] === ' ' || line[k] === '\t') k++
      if (line[k] === ';') k++
      while (line[k] === ' ' || line[k] === '\t') k++
      if (k === line.length) {
        return {
          lblEnd: pos + lead + label.length,
          nextStart: s[e] === '\r' ? e + 2 : e + 1
        }
      }
    }
    pos = s[e] === '\r' && s[e + 1] === '\n' ? e + 2 : e + 1
  }
  return null
}

/**
 * Ruby 词法扫描：
 * - 符号 :foo 判据（紧贴前一字符非 ':' 非标识符）区分 :: 作用域、a: 哈希键与 y:z 紧凑三元，同时放行 : :no；
 * - 双引号 #{} 插值递归配对；正则用前置上下文启发式 + 字符类跟踪 + 裸换行回退；
 * - %w/%i/%q/%Q/%r 等字面量前字符守卫防取模误吞；Heredoc FIFO 队列支持一行多 heredoc 与防 a << 2 左移；
 * - 已知保守边界（少染优于乱染）：无括号方法调用紧跟正则（如 puts /foo/）按除法跳过；小写裸 <<label 不按 heredoc 处理。
 */
export function computeRubyTokens(codeText: string): PhpRubyTokenRange[] {
  const out: PhpRubyTokenRange[] = []
  const n = codeText.length
  let i = 0
  let pendingHeredocs: RubyHeredocItem[] = []

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const startI = i
    const ch = codeText[i]

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++
    } else if (ch === '=' && codeText.startsWith('=begin', i)) {
      let ls = i
      while (ls > 0 && codeText[ls - 1] !== '\n') ls--
      if (ls === i) {
        const endRe = /^=end\b.*$/gm
        endRe.lastIndex = i + 6
        const m = endRe.exec(codeText)
        const end = m ? m.index + m[0].length : n
        push(i, end, 'comment')
        i = end
      } else {
        i++
      }
    } else if (ch === '#') {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
    } else if (ch === "'") {
      const end = skipQuote(codeText, i, "'", false, true)
      push(i, end, 'string')
      i = end
    } else if (ch === '"' || ch === '`') {
      const end = skipRubyDoubleString(codeText, i, ch)
      push(i, end, 'string')
      i = end
    } else if (ch === '%') {
      let p = i - 1
      while (p >= 0 && (codeText[p] === ' ' || codeText[p] === '\t')) p--
      const prevNonSpace = p >= 0 ? codeText[p] : ''
      let type = ''
      let delimIdx = -1
      if (
        'qQwWirIx'.includes(codeText[i + 1] || '') &&
        codeText[i + 2] &&
        !/[A-Za-z0-9_\s]/.test(codeText[i + 2])
      ) {
        type = codeText[i + 1]
        delimIdx = i + 2
      } else if (codeText[i + 1] && !/[A-Za-z0-9_\s]/.test(codeText[i + 1])) {
        delimIdx = i + 1
      }
      if (delimIdx !== -1 && !/[A-Za-z0-9_)\]]/.test(prevNonSpace)) {
        const d = codeText[delimIdx]
        const pairs: Record<string, string> = { '[': ']', '(': ')', '{': '}', '<': '>' }
        const closeCh = pairs[d] || d
        const paired = Boolean(pairs[d])
        let j = delimIdx + 1
        let depth = 1
        while (j < n && depth > 0) {
          if (codeText[j] === '\\') {
            j += 2
            continue
          }
          if (paired && codeText[j] === d) depth++
          else if (codeText[j] === closeCh) depth--
          j++
        }
        if (type === 'r') {
          while (j < n && /[imxounes]/.test(codeText[j])) j++
        }
        push(i, j, 'string')
        i = j
      } else {
        i++
      }
    } else if (ch === '/') {
      let consumed = false
      if (isRubyRegexStart(codeText, i)) {
        let j = i + 1
        let inClass = false
        let closed = false
        while (j < n) {
          if (codeText[j] === '\\') {
            j += 2
            continue
          }
          if (codeText[j] === '\n' || codeText[j] === '\r') break
          if (codeText[j] === '[') inClass = true
          else if (codeText[j] === ']') inClass = false
          else if (codeText[j] === '/' && !inClass) {
            closed = true
            j++
            break
          }
          j++
        }
        if (closed) {
          while (j < n && /[imxounes]/.test(codeText[j])) j++
          push(i, j, 'string')
          i = j
          consumed = true
        }
      }
      if (!consumed) i++
    } else if (codeText.startsWith('<<', i)) {
      let p = i + 2
      let allowIndent = false
      let quoted = false
      let quoteCh = ''
      if (codeText[p] === '~' || codeText[p] === '-') {
        allowIndent = true
        p++
      }
      if (codeText[p] === "'" || codeText[p] === '"' || codeText[p] === '`') {
        quoted = true
        quoteCh = codeText[p]
        p++
      }
      const lStart = p
      while (p < n && isIdentChar(codeText[p])) p++
      const label = codeText.slice(lStart, p)
      let ok = false
      if (label && /[A-Za-z_]/.test(label[0])) {
        if (quoted) {
          if (codeText[p] === quoteCh) {
            p++
            ok = true
          }
        } else if (allowIndent) {
          ok = true
        } else {
          ok = /^[A-Z][A-Z0-9_]*$/.test(label)
        }
      }
      if (ok) {
        pendingHeredocs.push({ label, allowIndent })
        push(i, p, 'string')
        i = p
      } else {
        i += 2
      }
    } else if (ch === ':' && codeText[i + 1] !== ':') {
      const immPrev = codeText[i - 1] || ''
      if (immPrev !== ':' && !isIdentChar(immPrev) && isIdentStart(codeText[i + 1])) {
        let j = i + 2
        while (j < n && isIdentChar(codeText[j])) j++
        if ((codeText[j] === '?' || codeText[j] === '!') && !isIdentChar(codeText[j + 1])) j++
        push(i, j, 'special')
        i = j
      } else {
        i++
      }
    } else if (ch === '@') {
      let p = i + 1
      if (codeText[p] === '@') p++
      if (isIdentStart(codeText[p])) {
        p++
        while (p < n && isIdentChar(codeText[p])) p++
        push(i, p, 'special')
        i = p
      } else {
        i = p
      }
    } else if (ch === '$') {
      let p = i + 1
      if (/[0-9]/.test(codeText[p] || '')) {
        while (p < n && /[0-9]/.test(codeText[p])) p++
        push(i, p, 'special')
        i = p
      } else if (isIdentStart(codeText[p])) {
        while (p < n && isIdentChar(codeText[p])) p++
        push(i, p, 'special')
        i = p
      } else {
        i = p
      }
    } else if (isIdentStart(ch)) {
      const start = i
      while (i < n && isIdentChar(codeText[i])) i++
      if (codeText[i] === '?' && !isIdentChar(codeText[i + 1]) && codeText[i + 1] !== '=') i++
      else if (codeText[i] === '!' && !isIdentChar(codeText[i + 1]) && codeText[i + 1] !== '=') i++
      const word = codeText.slice(start, i)
      if (RUBY_KEYWORDS.has(word)) push(start, i, 'keyword')
      else if (RUBY_CONSTANTS.has(word)) push(start, i, 'constant')
      else if (RUBY_SPECIALS.has(word)) push(start, i, 'special')
    } else if (/[0-9]/.test(ch)) {
      const start = i
      if (ch === '0' && /[xXoObB]/.test(codeText[i + 1] || '')) {
        i += 2
        while (i < n && /[0-9a-fA-F_]/.test(codeText[i])) i++
      } else {
        while (i < n && /[0-9_]/.test(codeText[i])) i++
        if (codeText[i] === '.' && /[0-9]/.test(codeText[i + 1] || '')) {
          i++
          while (i < n && /[0-9_]/.test(codeText[i])) i++
        }
      }
      push(start, i, 'number')
    } else {
      i++
    }

    // 跨行后按 FIFO 顺序处理 Heredoc 队列（当前行剩余代码已在前面扫描完）
    if (pendingHeredocs.length > 0 && i > startI) {
      const nl = codeText.indexOf('\n', startI)
      if (nl !== -1 && nl < i) {
        let bodyPos = nl + 1
        let consumeEnd = i
        for (const h of pendingHeredocs) {
          const found = findRubyHeredocTerm(codeText, bodyPos, h.label, h.allowIndent)
          if (found) {
            push(bodyPos, found.lblEnd, 'string')
            bodyPos = found.nextStart
            consumeEnd = Math.max(consumeEnd, bodyPos)
          } else {
            push(bodyPos, n, 'string')
            bodyPos = n
            consumeEnd = n
          }
        }
        pendingHeredocs = []
        i = consumeEnd
      }
    }
  }

  return out
}
