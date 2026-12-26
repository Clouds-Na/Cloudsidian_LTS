// 界面层 · Shell/Bash、Batch(CMD) 与 PowerShell 命令脚本高亮纯规则（F-58-2 从需求之一）
// 三者同属命令行外壳但词法差异大：Shell 用 $ 与 # 注释，Batch 用 %VAR% 与 REM/:: 注释，PowerShell 用 $var 与反引号转义。
// 拆成 3 个独立纯函数放同一模块，避免相互干扰；颜色统一映射现有 6 个 CLikeTokenRole，零 Vue/DOM/Electron 依赖。

import type { CLikeTokenRole } from './clikeHighlightRules'

export interface ShellScriptTokenRange {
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
// Shell / Bash
// ============================================================================

const SHELL_KEYWORDS = toSet(
  'if then elif else fi for while until in do done case esac select function local export readonly declare time'
)

/**
 * Shell / Bash 词法扫描：
 * - # 注释；单引号内无反斜杠转义（直接找下一个单引号，允许跨行）；双引号支持反斜杠转义、反引号命令替换整段 string 同色；
 * - ${...} 参数展开优先按花括号配对整段 special（内部 # 或 % 不触发注释），$var 与 $1/$?/$# 等 special；
 * - 支持反斜杠换行续行。
 */
export function computeShellTokens(codeText: string): ShellScriptTokenRange[] {
  const out: ShellScriptTokenRange[] = []
  const n = codeText.length
  let i = 0

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++
      continue
    }
    if (
      ch === '\\' &&
      (codeText[i + 1] === '\n' || (codeText[i + 1] === '\r' && codeText[i + 2] === '\n'))
    ) {
      i += codeText[i + 1] === '\r' ? 3 : 2
      continue
    }
    if (ch === '\n') {
      i++
      continue
    }
    if (ch === '#') {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }
    if (ch === "'") {
      const endQ = codeText.indexOf("'", i + 1)
      const end = endQ === -1 ? n : endQ + 1
      push(i, end, 'string')
      i = end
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
    if (ch === '`') {
      const start = i
      i++
      while (i < n) {
        if (codeText[i] === '\\') {
          i += i + 1 < n ? 2 : 1
          continue
        }
        if (codeText[i] === '`') {
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      continue
    }
    if (ch === '$') {
      if (codeText[i + 1] === '{') {
        let depth = 1
        let p = i + 2
        while (p < n && depth > 0) {
          if (codeText[p] === '{') depth++
          else if (codeText[p] === '}') depth--
          p++
        }
        push(i, p, 'special')
        i = p
        continue
      }
      if (isIdentStart(codeText[i + 1])) {
        let p = i + 2
        while (p < n && isIdentChar(codeText[p])) p++
        push(i, p, 'special')
        i = p
        continue
      }
      if (/[0-9?#@*!]/.test(codeText[i + 1] || '')) {
        push(i, i + 2, 'special')
        i += 2
        continue
      }
      i++
      continue
    }
    if (isIdentStart(ch)) {
      const start = i
      while (i < n && isIdentChar(codeText[i])) i++
      if (SHELL_KEYWORDS.has(codeText.slice(start, i))) push(start, i, 'keyword')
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

// ============================================================================
// Batch / CMD
// ============================================================================

const BATCH_KEYWORDS = toSet(
  'if else exist defined errorlevel not in do goto call for set setlocal endlocal shift'
)

/**
 * Windows Batch / CMD 词法扫描（大小写不敏感）：
 * - 行首 :: 注释、行首或 & 后的 REM 注释整行绿；行首单 :label 标签名亮青；
 * - % 变量三重防线：%1/%* 参数优先；%~数字 参数；%VAR% 同行闭合且内部不含空白；未闭合单 % 原样跳过；
 * - !VAR! 延迟变量亮青；双引号串整段暖橘。
 */
export function computeBatchTokens(codeText: string): ShellScriptTokenRange[] {
  const out: ShellScriptTokenRange[] = []
  const n = codeText.length
  let i = 0
  let atLineStart = true

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]
    if (ch === ' ' || ch === '\t') {
      i++
      continue
    }
    if (ch === '\n' || ch === '\r') {
      i++
      atLineStart = true
      continue
    }

    if (atLineStart && ch === ':') {
      if (codeText[i + 1] === ':') {
        const start = i
        while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
        push(start, i, 'comment')
      } else {
        let p = i + 1
        while (p < n && /[A-Za-z0-9_-]/.test(codeText[p])) p++
        push(i, p, 'special')
        i = p
      }
      atLineStart = false
      continue
    }

    if (/[A-Za-z_]/.test(ch)) {
      const start = i
      let linePos = i - 1
      while (linePos >= 0 && (codeText[linePos] === ' ' || codeText[linePos] === '\t')) linePos--
      const lineFirstOrAfterAmp =
        linePos < 0 ||
        codeText[linePos] === '\n' ||
        codeText[linePos] === '\r' ||
        codeText[linePos] === '&'
      while (i < n && /[A-Za-z0-9_]/.test(codeText[i])) i++
      const word = codeText.slice(start, i)
      const lower = word.toLowerCase()
      if (
        lower === 'rem' &&
        (atLineStart || lineFirstOrAfterAmp) &&
        (codeText[i] === undefined || /\s/.test(codeText[i]))
      ) {
        while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
        push(start, i, 'comment')
        atLineStart = false
        continue
      }
      if (BATCH_KEYWORDS.has(lower)) push(start, i, 'keyword')
      atLineStart = false
      continue
    }

    if (ch === '%') {
      if (codeText[i + 1] === '*') {
        push(i, i + 2, 'special')
        i += 2
        continue
      }
      if (/[0-9]/.test(codeText[i + 1] || '')) {
        push(i, i + 2, 'special')
        i += 2
        continue
      }
      if (
        codeText[i + 1] === '~' &&
        /[0-9]/.test(codeText[i + 2] || '') &&
        !isIdentChar(codeText[i + 3])
      ) {
        push(i, i + 3, 'special')
        i += 3
        continue
      }
      let p = i + 1
      while (p < n && codeText[p] !== '%' && codeText[p] !== '\n' && codeText[p] !== '\r') p++
      if (p < n && codeText[p] === '%' && p > i + 1 && !/[\s]/.test(codeText.slice(i + 1, p))) {
        push(i, p + 1, 'special')
        i = p + 1
        continue
      }
      i++
      atLineStart = false
      continue
    }

    if (ch === '!') {
      let p = i + 1
      while (p < n && isIdentChar(codeText[p])) p++
      if (p > i + 1 && codeText[p] === '!') {
        push(i, p + 1, 'special')
        i = p + 1
        continue
      }
      i++
      atLineStart = false
      continue
    }

    if (ch === '"') {
      const start = i
      i++
      while (i < n && codeText[i] !== '"' && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      if (codeText[i] === '"') i++
      push(start, i, 'string')
      atLineStart = false
      continue
    }

    if (/[0-9]/.test(ch)) {
      const start = i
      while (i < n && /[0-9]/.test(codeText[i])) i++
      push(start, i, 'number')
      atLineStart = false
      continue
    }

    if (ch === '@') {
      i++
      continue
    }

    atLineStart = false
    i++
  }

  return out
}

// ============================================================================
// PowerShell
// ============================================================================

const PS_KEYWORDS = toSet(
  'function param if else elseif switch foreach for while do until break continue return try catch finally throw trap begin process end class enum using in as filter data dynamicparam default'
)
const PS_CONSTANT_WORDS = toSet('true false null')

/**
 * PowerShell 词法扫描：
 * - # 行注释与 <# ... #> 块注释；here-string @"..."@ / @'...'@（起界定符后须紧跟换行、第 0 列终止行）；
 * - 单引号 '' 双写转义；双引号以反引号 ` 为转义符（`" 不闭合字符串）；内部 $ 插值整段 string 同色；
 * - $true/$false/$null 染 constant 蓝，其它 $变量（含 $env:Path、$_、${name}）染 special。
 */
export function computePowerShellTokens(codeText: string): ShellScriptTokenRange[] {
  const out: ShellScriptTokenRange[] = []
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
    if (ch === '<' && codeText[i + 1] === '#') {
      const start = i
      const end = codeText.indexOf('#>', i + 2)
      i = end === -1 ? n : end + 2
      push(start, i, 'comment')
      continue
    }
    // Here-string
    if (ch === '@' && (codeText[i + 1] === '"' || codeText[i + 1] === "'")) {
      const qc = codeText[i + 1]
      let nlEnd = i + 2
      if (codeText[nlEnd] === '\r') nlEnd++
      if (codeText[nlEnd] === '\n') {
        let pos = nlEnd + 1
        let end = n
        while (pos < n) {
          if (codeText[pos] === qc && codeText[pos + 1] === '@') {
            end = pos + 2
            break
          }
          const nl = codeText.indexOf('\n', pos)
          if (nl === -1) break
          pos = nl + 1
        }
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
        if (codeText[i] === '`') {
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
    if (ch === '$') {
      if (codeText[i + 1] === '{') {
        let p = i + 2
        while (p < n && codeText[p] !== '}' && codeText[p] !== '\n' && codeText[p] !== '\r') p++
        if (codeText[p] === '}') p++
        push(i, p, 'special')
        i = p
        continue
      }
      if (isIdentStart(codeText[i + 1])) {
        const st = i + 1
        let p = st
        while (p < n && /[A-Za-z0-9_:]/.test(codeText[p])) p++
        const varName = codeText.slice(st, p).toLowerCase()
        if (PS_CONSTANT_WORDS.has(varName)) push(i, p, 'constant')
        else push(i, p, 'special')
        i = p
        continue
      }
      i++
      continue
    }
    if (isIdentStart(ch)) {
      const start = i
      while (i < n && /[A-Za-z0-9_]/.test(codeText[i])) i++
      if (PS_KEYWORDS.has(codeText.slice(start, i).toLowerCase())) push(start, i, 'keyword')
      continue
    }
    if (/[0-9]/.test(ch)) {
      const start = i
      if (ch === '0' && /[xX]/.test(codeText[i + 1] || '')) {
        i += 2
        while (i < n && /[0-9a-fA-F]/.test(codeText[i])) i++
      } else {
        while (i < n && /[0-9]/.test(codeText[i])) i++
      }
      push(start, i, 'number')
      continue
    }
    i++
  }

  return out
}
