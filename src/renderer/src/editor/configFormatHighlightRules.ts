// 界面层 · YAML / TOML / INI 配置文件高亮纯规则（F-58-2 从需求之一）
// 三个独立纯函数：YAML 侧重 # 前空白与键冒号后空白防线及块标量；TOML 侧重多行串优先级与段/键判定；INI 逐行切注释与键值。
// 零 Vue / DOM / Electron 依赖，颜色统一映射现有 6 个 CLikeTokenRole，可在纯 Node 直接编译单测。

import type { CLikeTokenRole } from './clikeHighlightRules'

export interface ConfigFormatTokenRange {
  from: number
  to: number
  role: CLikeTokenRole
}

function isIdentChar(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z0-9_]/.test(ch))
}

// ============================================================================
// YAML
// ============================================================================

/**
 * YAML 词法扫描：
 * - # 仅当行首或前一字符为空格/制表符时才染绿注释（保护 URL #anchor 与 abc#def）；
 * - 裸键词后（允许空格）跟 : 且 : 后须空白/换行/末尾才染 special（保护 http://）；
 * - 单引号 '' 转义、双引号 \ 转义；| / > 块标量按父行缩进消费整块为 string（内部 # 不当注释）；
 * - true/false/null/~ 染 constant；刻意不把 yes/no/on/off 当布尔常量。
 */
export function computeYamlTokens(codeText: string): ConfigFormatTokenRange[] {
  const out: ConfigFormatTokenRange[] = []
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
    if (ch === '#') {
      const prev = codeText[i - 1] || ''
      if (prev === '' || prev === '\n' || prev === '\r' || prev === ' ' || prev === '\t') {
        const start = i
        while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
        push(start, i, 'comment')
        continue
      }
      i++
      continue
    }

    // 块标量指示符 | 或 >（含 + / - / 缩进数字）
    if (ch === '|' || ch === '>') {
      let p = i + 1
      while (
        codeText[p] === '+' ||
        codeText[p] === '-' ||
        (codeText[p] >= '1' && codeText[p] <= '9')
      ) {
        p++
      }
      while (codeText[p] === ' ' || codeText[p] === '\t') p++
      if (p === n || codeText[p] === '\n' || codeText[p] === '\r') {
        let ls = i
        while (ls > 0 && codeText[ls - 1] !== '\n') ls--
        let parentIndent = 0
        while (ls + parentIndent < i && codeText[ls + parentIndent] === ' ') parentIndent++
        const bodyStart = codeText[p] === '\r' ? p + 2 : codeText[p] === '\n' ? p + 1 : p
        let cur = bodyStart
        let lastEnd = bodyStart
        while (cur < n) {
          let le = cur
          while (le < n && codeText[le] !== '\n' && codeText[le] !== '\r') le++
          let nonSpace = cur
          while (nonSpace < le && (codeText[nonSpace] === ' ' || codeText[nonSpace] === '\t'))
            nonSpace++
          const isBlank = nonSpace === le
          const indent = nonSpace - cur
          if (!isBlank && indent <= parentIndent) break
          lastEnd = le
          cur = codeText[le] === '\r' && codeText[le + 1] === '\n' ? le + 2 : le + 1
        }
        const end = lastEnd > bodyStart ? lastEnd : p
        push(i, end, 'string')
        i = end
        continue
      }
    }

    if (ch === "'") {
      const start = i
      i++
      while (i < n) {
        if (codeText[i] === "'") {
          if (codeText[i + 1] === "'") {
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      continue
    }

    if (ch === '"') {
      const start = i
      i++
      while (i < n) {
        if (codeText[i] === '\\') {
          i += i + 1 < n ? 2 : 1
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

    if (/[A-Za-z_.-]/.test(ch)) {
      const start = i
      while (i < n && /[A-Za-z0-9_.-]/.test(codeText[i])) i++
      const word = codeText.slice(start, i)
      const wLower = word.toLowerCase()
      let k = i
      while (codeText[k] === ' ' || codeText[k] === '\t') k++
      if (codeText[k] === ':' && (codeText[k + 1] === undefined || /\s/.test(codeText[k + 1]))) {
        push(start, i, 'special')
        continue
      }
      if (wLower === 'true' || wLower === 'false' || wLower === 'null') {
        push(start, i, 'constant')
      }
      continue
    }

    if (ch === '~') {
      push(i, i + 1, 'constant')
      i++
      continue
    }

    const prevCh = codeText[i - 1] || ''
    const negStart =
      ch === '-' &&
      /[0-9]/.test(codeText[i + 1] || '') &&
      (prevCh === '' ||
        prevCh === '\n' ||
        prevCh === ' ' ||
        prevCh === ':' ||
        prevCh === '[' ||
        prevCh === ',')
    if (/[0-9]/.test(ch) || negStart) {
      const start = i
      if (negStart) i++
      if (codeText[i] === '0' && /[xXoO]/.test(codeText[i + 1] || '')) {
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
      continue
    }

    i++
  }

  return out
}

// ============================================================================
// TOML
// ============================================================================

/**
 * TOML 词法扫描：
 * - # 注释；三引号 """ / ''' 先于普通引号（''' 为 literal 无转义，""" 支持反斜杠转义，均允许跨行）；
 * - 引号串后跳空格跟 = 时判为「引号键」染 special，否则染 string 暖橘；
 * - 裸键/点分键后 = 染 special（内联表键同样识别），true/false 蓝常量，数字与日期时间浅绿；
 * - [section] / [[array]] 在独占行（闭合后同行只剩空白或 #）时判为段名染 keyword 蓝。
 */
export function computeTomlTokens(codeText: string): ConfigFormatTokenRange[] {
  const out: ConfigFormatTokenRange[] = []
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
    if (ch === '#') {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }

    if (codeText.startsWith('"""', i) || codeText.startsWith("'''", i)) {
      const delim = codeText.startsWith('"""', i) ? '"""' : "'''"
      const isLiteral = delim === "'''"
      const start = i
      i += 3
      while (i < n) {
        if (!isLiteral && codeText[i] === '\\') {
          i += i + 1 < n ? 2 : 1
          continue
        }
        if (codeText.startsWith(delim, i)) {
          i += 3
          break
        }
        i++
      }
      push(start, i, 'string')
      continue
    }

    if (ch === '"' || ch === "'") {
      const q = ch
      const start = i
      i++
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') {
        if (q === '"' && codeText[i] === '\\') {
          i += i + 1 < n ? 2 : 1
          continue
        }
        if (codeText[i] === q) {
          i++
          break
        }
        i++
      }
      let k = i
      while (codeText[k] === ' ' || codeText[k] === '\t') k++
      if (codeText[k] === '=') push(start, i, 'special')
      else push(start, i, 'string')
      continue
    }

    // 段名 [section] 或 [[arr]]
    if (ch === '[') {
      let ls = i
      while (ls > 0 && codeText[ls - 1] !== '\n') ls--
      let pre = ls
      while (pre < i && (codeText[pre] === ' ' || codeText[pre] === '\t')) pre++
      if (pre === i) {
        const isDouble = codeText[i + 1] === '['
        let closeEnd = -1
        if (isDouble) {
          const cb2 = codeText.indexOf(']]', i + 2)
          if (cb2 !== -1) closeEnd = cb2 + 2
        } else {
          const cb = codeText.indexOf(']', i + 1)
          if (cb !== -1) closeEnd = cb + 1
        }
        if (closeEnd !== -1) {
          let after = closeEnd
          while (codeText[after] === ' ' || codeText[after] === '\t') after++
          if (
            after >= n ||
            codeText[after] === '#' ||
            codeText[after] === '\n' ||
            codeText[after] === '\r'
          ) {
            push(i, closeEnd, 'keyword')
            i = closeEnd
            continue
          }
        }
      }
    }

    if (/[A-Za-z0-9_-]/.test(ch)) {
      if (/[0-9]/.test(ch)) {
        const dm = /^\d{4}-\d{2}-\d{2}([Tt ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|z|[+-]\d{2}:\d{2})?)?/.exec(
          codeText.slice(i, i + 40)
        )
        if (dm && !isIdentChar(codeText[i + dm[0].length])) {
          push(i, i + dm[0].length, 'number')
          i += dm[0].length
          continue
        }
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
      const start = i
      while (i < n && /[A-Za-z0-9_.-]/.test(codeText[i])) i++
      const word = codeText.slice(start, i)
      if (word === 'true' || word === 'false') {
        push(start, i, 'constant')
        continue
      }
      let k = i
      while (codeText[k] === ' ' || codeText[k] === '\t') k++
      if (codeText[k] === '=') push(start, i, 'special')
      continue
    }

    i++
  }

  return out
}

// ============================================================================
// INI（逐行扫描）
// ============================================================================

/**
 * INI 逐行扫描：
 * - ; 或 # 仅当在行首或前为空白且不在引号内时才切分为注释（保护 color=#ff0000 与 "a;b # c"）；
 * - [section] 段名 keyword 蓝；= 或 : 前键名 special 亮青；值按纯数字 number / 纯布尔 constant / 其它 string；
 * - 每行先 push 段名/键/值再最后 push 本行注释，保证全数组 from 严格升序不重叠。
 */
export function computeIniTokens(codeText: string): ConfigFormatTokenRange[] {
  const out: ConfigFormatTokenRange[] = []
  const n = codeText.length

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  let lineStart = 0
  while (lineStart <= n) {
    let le = lineStart
    while (le < n && codeText[le] !== '\n' && codeText[le] !== '\r') le++
    const line = codeText.slice(lineStart, le)

    let quote = ''
    let cPos = -1
    for (let k = 0; k < line.length; k++) {
      const c = line[k]
      if (quote) {
        if (c === quote) quote = ''
        continue
      }
      if (c === '"' || c === "'") {
        quote = c
        continue
      }
      if (c === ';' || c === '#') {
        if (k === 0 || line[k - 1] === ' ' || line[k - 1] === '\t') {
          cPos = k
          break
        }
      }
    }

    const effEnd = cPos === -1 ? line.length : cPos
    let a = 0
    while (a < effEnd && (line[a] === ' ' || line[a] === '\t')) a++
    let b = effEnd
    while (b > a && (line[b - 1] === ' ' || line[b - 1] === '\t')) b--

    if (a < b) {
      if (line[a] === '[') {
        const closeIdx = line.indexOf(']', a)
        if (closeIdx !== -1 && closeIdx < effEnd) {
          push(lineStart + a, lineStart + closeIdx + 1, 'keyword')
        }
      } else {
        let opIdx = -1
        for (let k = a; k < b; k++) {
          if (line[k] === '=' || line[k] === ':') {
            opIdx = k
            break
          }
        }
        if (opIdx > a) {
          let kEnd = opIdx
          while (kEnd > a && (line[kEnd - 1] === ' ' || line[kEnd - 1] === '\t')) kEnd--
          if (kEnd > a) push(lineStart + a, lineStart + kEnd, 'special')
          let va = opIdx + 1
          while (va < b && (line[va] === ' ' || line[va] === '\t')) va++
          if (va < b) {
            const valStr = line.slice(va, b)
            if (/^[+-]?\d+(\.\d+)?$/.test(valStr)) {
              push(lineStart + va, lineStart + b, 'number')
            } else if (/^(true|false)$/i.test(valStr)) {
              push(lineStart + va, lineStart + b, 'constant')
            } else {
              push(lineStart + va, lineStart + b, 'string')
            }
          }
        }
      }
    }

    if (cPos !== -1) push(lineStart + cPos, lineStart + line.length, 'comment')

    if (le >= n) break
    lineStart = codeText[le] === '\r' && codeText[le + 1] === '\n' ? le + 2 : le + 1
  }

  return out
}
