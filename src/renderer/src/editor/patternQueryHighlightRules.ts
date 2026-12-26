// 界面层 · 正则模式与 GraphQL 查询高亮纯规则（F-58-3 从需求之一）
// - regex：整块文本本身就是正则模式（无分隔符、无除号歧义），专注字符类、转义、量词与分组前缀着色；
// - GraphQL：只认 # 注释（逗号作可忽略空白）、块字符串与普通串、$变量 与 @指令、关键字常量与数字。
// 零 Vue / DOM / Electron 依赖，仅 import 底层角色类型，可在纯 Node 直接编译单测。

import type { CLikeTokenRole } from './clikeHighlightRules'

export interface PatternQueryTokenRange {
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

// ============================================================================
// Regex 正则模式
// ============================================================================

/**
 * 正则模式词法扫描：
 * - 字符类 [...] 整段 special 亮青：支持 \\ 转义跳过（防 [a\]b] 内 ] 误闭合）与否定 ^ 后首位 ] 作字面字符（[]a]）；
 * - 反斜杠转义序列与 (?: / (?= / (?<name> 等分组前缀染 keyword 蓝；
 * - {m,n} 数字量词染 number 浅绿；^ / $ 锚点与 * / + / ? 量词符染 special 亮青；普通匹配文字保持浅色。
 */
export function computeRegexTokens(codeText: string): PatternQueryTokenRange[] {
  const out: PatternQueryTokenRange[] = []
  const n = codeText.length
  let i = 0

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]
    if (ch === '\\') {
      if (i + 1 < n) {
        if ((codeText[i + 1] === 'x' || codeText[i + 1] === 'u') && codeText[i + 2] === '{') {
          const closeIdx = codeText.indexOf('}', i + 3)
          const end = closeIdx !== -1 && closeIdx < i + 14 ? closeIdx + 1 : i + 2
          push(i, end, 'keyword')
          i = end
        } else {
          push(i, i + 2, 'keyword')
          i += 2
        }
        continue
      }
      i++
      continue
    }
    if (ch === '[') {
      const start = i
      let p = i + 1
      if (codeText[p] === '^') p++
      if (codeText[p] === ']') p++
      while (p < n) {
        if (codeText[p] === '\\') {
          p += 2
          continue
        }
        if (codeText[p] === ']') {
          p++
          break
        }
        p++
      }
      const end = Math.min(p, n)
      push(start, end, 'special')
      i = end
      continue
    }
    if (ch === '{') {
      const m = /^\{\d+(,\d*)?\}|^\{,\d+\}/.exec(codeText.slice(i, i + 24))
      if (m) {
        push(i, i + m[0].length, 'number')
        i += m[0].length
        continue
      }
      i++
      continue
    }
    if (ch === '(' && codeText[i + 1] === '?') {
      let p = i + 2
      if (codeText[p] === '<') {
        if (codeText[p + 1] === '=' || codeText[p + 1] === '!') {
          p += 2
        } else {
          p++
          while (p < n && codeText[p] !== '>' && codeText[p] !== '\n') p++
          if (codeText[p] === '>') p++
        }
      } else {
        while (p < n && /[A-Za-z-]/.test(codeText[p])) p++
        if (
          codeText[p] === ':' ||
          codeText[p] === '=' ||
          codeText[p] === '!' ||
          codeText[p] === ')'
        )
          p++
      }
      push(i, p, 'keyword')
      i = p
      continue
    }
    if (ch === '^' || ch === '$' || ch === '*' || ch === '+' || ch === '?') {
      push(i, i + 1, 'special')
      i++
      continue
    }
    i++
  }

  return out
}

// ============================================================================
// GraphQL
// ============================================================================

const GQL_KEYWORDS = toSet(
  'query mutation subscription fragment on schema type interface union enum input scalar directive extend implements repeatable'
)
const GQL_CONSTANTS = toSet('true false null')

/**
 * GraphQL 词法扫描：
 * - 只认 # 行注释（绝不认双斜杠）；逗号与空白同为可忽略分隔符（字符串内除外）；
 * - """ 三引号块描述串与普通双引号串染 string 暖橘；$变量 与 @指令 染 special 亮青；
 * - 关键字严格小写匹配染 keyword 蓝，true/false/null 染 constant 蓝，数字（含负数/小数）染 number 浅绿。
 */
export function computeGraphqlTokens(codeText: string): PatternQueryTokenRange[] {
  const out: PatternQueryTokenRange[] = []
  const n = codeText.length
  let i = 0

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === ',') {
      i++
      continue
    }
    if (ch === '#') {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }
    if (codeText.startsWith('"""', i)) {
      const end = codeText.indexOf('"""', i + 3)
      const stop = end === -1 ? n : end + 3
      push(i, stop, 'string')
      i = stop
      continue
    }
    if (ch === '"') {
      const start = i
      i++
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') {
        if (codeText[i] === '\\') {
          i += 2
          continue
        }
        if (codeText[i] === '"') {
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      continue
    }
    if (ch === '$' || ch === '@') {
      if (isIdentStart(codeText[i + 1])) {
        let p = i + 2
        while (p < n && isIdentChar(codeText[p])) p++
        push(i, p, 'special')
        i = p
      } else {
        i++
      }
      continue
    }
    if (isIdentStart(ch)) {
      const start = i
      while (i < n && isIdentChar(codeText[i])) i++
      const word = codeText.slice(start, i)
      if (GQL_KEYWORDS.has(word)) push(start, i, 'keyword')
      else if (GQL_CONSTANTS.has(word)) push(start, i, 'constant')
      continue
    }
    if (/[0-9]/.test(ch) || (ch === '-' && /[0-9]/.test(codeText[i + 1] || ''))) {
      const start = i
      if (ch === '-') i++
      while (i < n && /[0-9]/.test(codeText[i])) i++
      if (codeText[i] === '.' && /[0-9]/.test(codeText[i + 1] || '')) {
        i++
        while (i < n && /[0-9]/.test(codeText[i])) i++
      }
      push(start, i, 'number')
      continue
    }

    i++
  }

  return out
}
