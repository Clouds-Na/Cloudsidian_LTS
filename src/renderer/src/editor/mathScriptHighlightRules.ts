// 界面层 · Lua / R / MATLAB 脚本与科学计算语言高亮纯规则（F-58-3 从需求之一）
// 三个独立纯函数：Lua 长括号层级定界；R 中缀算子与赋值箭头；MATLAB 单引号字符串与转置分流。
// 零 Vue / DOM / Electron 依赖，仅 import 底层角色类型，可在纯 Node 直接编译单测。

import type { CLikeTokenRole } from './clikeHighlightRules'

export interface MathScriptTokenRange {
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
// Lua
// ============================================================================

const LUA_KEYWORDS = toSet(
  'and break do else elseif end for function goto if in local not or repeat return then until while'
)
const LUA_CONSTANTS = toSet('true false nil')

/** 匹配 Lua 长括号起始 [=*[ ，返回 = 层数、起始串长度与精确闭合串；非长括号返回 null */
function matchLuaLongBracket(s: string, i: number): { openLen: number; closeStr: string } | null {
  if (s[i] !== '[') return null
  let j = i + 1
  while (s[j] === '=') j++
  if (s[j] !== '[') return null
  const level = j - (i + 1)
  return { openLen: j - i + 1, closeStr: ']' + '='.repeat(level) + ']' }
}

/**
 * Lua 词法扫描：
 * - 长注释 --[=*[ ... ]=*]（任意 = 层数精确闭合，内部普通 ]] 不提前闭合）与 -- 行注释染绿；
 * - 长字符串 [[...]] / [=[...]=]（内无转义，串中 -- 不当注释）与短引号串（反斜杠转义、遇换行截断）染暖橘；
 * - 全部 21 个硬关键字（含 and）蓝，true/false/nil 蓝常量，数字浅绿。
 */
export function computeLuaTokens(codeText: string): MathScriptTokenRange[] {
  const out: MathScriptTokenRange[] = []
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
    if (ch === '-' && codeText[i + 1] === '-') {
      const lb = matchLuaLongBracket(codeText, i + 2)
      if (lb) {
        const closeIdx = codeText.indexOf(lb.closeStr, i + 2 + lb.openLen)
        const end = closeIdx === -1 ? n : closeIdx + lb.closeStr.length
        push(i, end, 'comment')
        i = end
      } else {
        const start = i
        while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
        push(start, i, 'comment')
      }
      continue
    }
    if (ch === '[') {
      const lb = matchLuaLongBracket(codeText, i)
      if (lb) {
        const closeIdx = codeText.indexOf(lb.closeStr, i + lb.openLen)
        const end = closeIdx === -1 ? n : closeIdx + lb.closeStr.length
        push(i, end, 'string')
        i = end
        continue
      }
    }
    if (ch === "'" || ch === '"') {
      const q = ch
      const start = i
      i++
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') {
        if (codeText[i] === '\\') {
          i += 2
          continue
        }
        if (codeText[i] === q) {
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      continue
    }
    if (isIdentStart(ch)) {
      const start = i
      while (i < n && isIdentChar(codeText[i])) i++
      const word = codeText.slice(start, i)
      if (LUA_KEYWORDS.has(word)) push(start, i, 'keyword')
      else if (LUA_CONSTANTS.has(word)) push(start, i, 'constant')
      continue
    }
    if (/[0-9]/.test(ch)) {
      const start = i
      if (ch === '0' && /[xX]/.test(codeText[i + 1] || '')) {
        i += 2
        while (i < n && /[0-9a-fA-F]/.test(codeText[i])) i++
      } else {
        while (i < n && /[0-9]/.test(codeText[i])) i++
        if (codeText[i] === '.' && /[0-9]/.test(codeText[i + 1] || '')) {
          i++
          while (i < n && /[0-9]/.test(codeText[i])) i++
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
// R
// ============================================================================

const R_KEYWORDS = toSet('if else for while repeat function in next break return')
const R_CONSTANTS = toSet('TRUE FALSE NULL NA NaN Inf NA_integer_ NA_real_ NA_character_')

/**
 * R 语言词法扫描：
 * - # 到行尾绿注释（R 无 #{} 字符串插值）；单/双引号串反斜杠转义遇换行截断染暖橘；
 * - %...% 中缀算子（%>% / %in% / %*% / %% 含中间 0 字符）遇闭合 % 整段 special 亮青，孤立单 % 不染；
 * - <- / <<- 赋值箭头 keyword 蓝；TRUE/FALSE/NULL/NA 等 constant 蓝（刻意不含 T/F 防误伤变量）；
 * - 标识符允许点号（兼容 my.var / data.frame）整词查表；数字浅绿。
 */
export function computeRTokens(codeText: string): MathScriptTokenRange[] {
  const out: MathScriptTokenRange[] = []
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
    if (ch === "'" || ch === '"') {
      const q = ch
      const start = i
      i++
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') {
        if (codeText[i] === '\\') {
          i += 2
          continue
        }
        if (codeText[i] === q) {
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      continue
    }
    if (ch === '%') {
      let p = i + 1
      while (
        p < n &&
        codeText[p] !== '%' &&
        !/\s/.test(codeText[p]) &&
        codeText[p] !== "'" &&
        codeText[p] !== '"'
      ) {
        p++
      }
      if (codeText[p] === '%') {
        push(i, p + 1, 'special')
        i = p + 1
      } else {
        i++
      }
      continue
    }
    if (codeText.startsWith('<<-', i)) {
      push(i, i + 3, 'keyword')
      i += 3
      continue
    }
    if (codeText.startsWith('<-', i)) {
      push(i, i + 2, 'keyword')
      i += 2
      continue
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(codeText[i + 1] || ''))) {
      const start = i
      if (ch === '.') i++
      while (i < n && /[0-9]/.test(codeText[i])) i++
      if (codeText[i] === '.' && /[0-9]/.test(codeText[i + 1] || '')) {
        i++
        while (i < n && /[0-9]/.test(codeText[i])) i++
      }
      if (codeText[i] === 'e' || codeText[i] === 'E') {
        let j = i + 1
        if (codeText[j] === '+' || codeText[j] === '-') j++
        if (/[0-9]/.test(codeText[j] || '')) {
          i = j
          while (i < n && /[0-9]/.test(codeText[i])) i++
        }
      }
      push(start, i, 'number')
      continue
    }
    if (/[A-Za-z_.]/.test(ch)) {
      const start = i
      while (i < n && /[A-Za-z0-9_.]/.test(codeText[i])) i++
      const word = codeText.slice(start, i)
      if (R_KEYWORDS.has(word)) push(start, i, 'keyword')
      else if (R_CONSTANTS.has(word)) push(start, i, 'constant')
      continue
    }

    i++
  }

  return out
}

// ============================================================================
// MATLAB
// ============================================================================

const MATLAB_KEYWORDS = toSet(
  'function end if elseif else for parfor while switch case otherwise try catch return break continue global persistent nargin nargout classdef properties methods events arguments'
)
const MATLAB_CONSTANTS = toSet('true false')
const MATLAB_VALUE_END_CHAR = /[A-Za-z0-9_)\]}.'"]/

/**
 * MATLAB 词法扫描：
 * - prevSig 记录上一个有效非空白字符（换行重置为 \n，遇 ... 续行保持不重置）：
 *   单引号前若是标识符/数字/右括号/点/引号等值结尾字符则判为转置运算符跳过不染（A' / A(1)' / x.'），
 *   否则判为字符向量字符串（支持 '' 双写转义，遇换行截断）整段染暖橘 string；
 * - 双引号串支持反斜杠与 "" 转义；% 行注释与 %{ ... %} 块注释绿（注释内引号不开串）；
 * - function/end 等硬关键字蓝，true/false 常量蓝，数字浅绿。
 */
export function computeMatlabTokens(codeText: string): MathScriptTokenRange[] {
  const out: MathScriptTokenRange[] = []
  const n = codeText.length
  let i = 0
  let prevSig = '\n'

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++
      continue
    }
    if (codeText.startsWith('...', i)) {
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      if (codeText[i] === '\r') i++
      if (codeText[i] === '\n') i++
      continue
    }
    if (ch === '\n') {
      prevSig = '\n'
      i++
      continue
    }
    if (ch === '%') {
      const start = i
      if (codeText[i + 1] === '{') {
        const end = codeText.indexOf('%}', i + 2)
        i = end === -1 ? n : end + 2
      } else {
        while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      }
      push(start, i, 'comment')
      continue
    }
    if (ch === "'") {
      const isStringStart = !(prevSig && MATLAB_VALUE_END_CHAR.test(prevSig))
      if (isStringStart) {
        const start = i
        i++
        while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') {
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
        prevSig = "'"
        continue
      }
      prevSig = "'"
      i++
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
          if (codeText[i + 1] === '"') {
            i += 2
            continue
          }
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      prevSig = '"'
      continue
    }
    if (isIdentStart(ch)) {
      const start = i
      while (i < n && isIdentChar(codeText[i])) i++
      const word = codeText.slice(start, i)
      if (MATLAB_KEYWORDS.has(word)) push(start, i, 'keyword')
      else if (MATLAB_CONSTANTS.has(word)) push(start, i, 'constant')
      prevSig = codeText[i - 1]
      continue
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(codeText[i + 1] || ''))) {
      const start = i
      while (i < n && /[0-9]/.test(codeText[i])) i++
      if (codeText[i] === '.' && /[0-9]/.test(codeText[i + 1] || '')) {
        i++
        while (i < n && /[0-9]/.test(codeText[i])) i++
      }
      push(start, i, 'number')
      prevSig = codeText[i - 1]
      continue
    }

    prevSig = ch
    i++
  }

  return out
}
