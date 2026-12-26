// 界面层 · Rust 与 Swift 代码块高亮纯规则（F-58-1 从需求之一）
// 两者虽有 {} 块结构，但与 C 系主干差异集中在：嵌套块注释、原始串定界、字符/生命周期（Rust）或 \() 插值（Swift）。
// 采用两个独立纯函数 + 共享私有工具函数，不改动已上线 9 种语言的 clikeHighlightRules.ts 主干。
// 零 Vue / DOM / Electron 运行时依赖，颜色角色映射到现有 6 个 CLikeTokenRole，可在纯 Node 直接编译单测。

import type { CLikeTokenRole } from './clikeHighlightRules'

export interface RustSwiftTokenRange {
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

/** 跳过普通引号串：stopAtNewline=true 时遇裸换行截断（防漏引号吞后续代码），否则允许跨行到闭合或块尾 */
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

/** 跳过嵌套块注释（Rust 与 Swift 均允许 /* 内再套 /* *\/） */
function skipNestedBlockComment(s: string, i: number): number {
  const n = s.length
  let depth = 0
  let p = i
  while (p < n) {
    if (s[p] === '/' && s[p + 1] === '*') {
      depth++
      p += 2
      continue
    }
    if (s[p] === '*' && s[p + 1] === '/') {
      depth--
      p += 2
      if (depth === 0) return p
      continue
    }
    p++
  }
  return n
}

/** 跳过括号配对 (...)：内部跳过字符串与注释、按括号深度配对（用于 Swift \(...) 插值内部跳过） */
function skipBalancedParens(s: string, openIdx: number): number {
  const n = s.length
  let depth = 0
  let p = openIdx
  while (p < n) {
    const c = s[p]
    if (c === '/' && s[p + 1] === '/') {
      while (p < n && s[p] !== '\n') p++
      continue
    }
    if (c === '/' && s[p + 1] === '*') {
      p = skipNestedBlockComment(s, p)
      continue
    }
    if (c === '"' || c === "'") {
      p = skipQuote(s, p, c, true, true)
      continue
    }
    if (c === '(') depth++
    else if (c === ')') {
      depth--
      if (depth === 0) return p + 1
    }
    p++
  }
  return n
}

// ============================================================================
// Rust
// ============================================================================

const RUST_KEYWORDS = toSet(
  'as break const continue crate else enum extern fn for if impl in let loop match mod move mut pub ref return static struct super trait type unsafe use where while async await dyn'
)
const RUST_CONSTANTS = toSet('true false')
const RUST_SPECIALS = toSet('self Self')
const RUST_NUM_SUFFIXES = [
  'usize',
  'isize',
  'u128',
  'i128',
  'u64',
  'i64',
  'u32',
  'i32',
  'u16',
  'i16',
  'u8',
  'i8',
  'f64',
  'f32'
] as const

/**
 * Rust 词法扫描：
 * - 单引号三态分流：'\n' 等转义字符或 'x' 单字符字面量染 string；其余 'ident 判为生命周期染 special，绝不进入字符串状态；
 * - 原始串 r#"..."# / br#"..."# 按引号后相同数量 # 闭合（r#type 原始标识符不触发），双引号串允许跨裸换行；
 * - 嵌套块注释深度计数；宏 ident! 染 special（! 后非 = 排除 !=）；数字完整后缀且 1..10 范围符不吞。
 */
export function computeRustTokens(codeText: string): RustSwiftTokenRange[] {
  const out: RustSwiftTokenRange[] = []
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

    // 1. 注释：// 行注释与可嵌套 /* */ 块注释
    if (ch === '/' && codeText[i + 1] === '/') {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }
    if (ch === '/' && codeText[i + 1] === '*') {
      const start = i
      i = skipNestedBlockComment(codeText, i)
      push(start, i, 'comment')
      continue
    }

    // 2. 字节 raw 串 br#"..."#（须位于标识符边界，防 foo_br"..." 中间误触）
    if (ch === 'b' && codeText[i + 1] === 'r' && !isIdentChar(codeText[i - 1])) {
      let j = i + 2
      let hashes = 0
      while (codeText[j] === '#') {
        hashes++
        j++
      }
      if (codeText[j] === '"') {
        const close = '"' + '#'.repeat(hashes)
        const closeIdx = codeText.indexOf(close, j + 1)
        const end = closeIdx === -1 ? n : closeIdx + close.length
        push(i, end, 'string')
        i = end
        continue
      }
    }

    // 3. raw 原始串 r#"..."#（r#ident 后非引号不会触发）
    if (ch === 'r' && !isIdentChar(codeText[i - 1])) {
      let j = i + 1
      let hashes = 0
      while (codeText[j] === '#') {
        hashes++
        j++
      }
      if (codeText[j] === '"') {
        const close = '"' + '#'.repeat(hashes)
        const closeIdx = codeText.indexOf(close, j + 1)
        const end = closeIdx === -1 ? n : closeIdx + close.length
        push(i, end, 'string')
        i = end
        continue
      }
    }

    // 4. 字节串 b"..." 与字节字符 b'...'
    if (
      ch === 'b' &&
      (codeText[i + 1] === '"' || codeText[i + 1] === "'") &&
      !isIdentChar(codeText[i - 1])
    ) {
      const q = codeText[i + 1]
      const end = skipQuote(codeText, i + 1, q, q === "'", true)
      push(i, end, 'string')
      i = end
      continue
    }

    // 5. 属性 #[...] / #![...]（Rust 无 C 预处理，行首 # 不当注释也不当预处理）
    if (ch === '#' && codeText[i + 1] === '[') {
      let j = i + 2
      let depth = 1
      while (j < n && depth > 0) {
        if (codeText[j] === '"') {
          j = skipQuote(codeText, j, '"', false, true)
          continue
        }
        if (codeText[j] === '[') depth++
        else if (codeText[j] === ']') depth--
        j++
      }
      push(i, j, 'special')
      i = j
      continue
    }
    if (ch === '#' && codeText[i + 1] === '!' && codeText[i + 2] === '[') {
      let j = i + 3
      let depth = 1
      while (j < n && depth > 0) {
        if (codeText[j] === '"') {
          j = skipQuote(codeText, j, '"', false, true)
          continue
        }
        if (codeText[j] === '[') depth++
        else if (codeText[j] === ']') depth--
        j++
      }
      push(i, j, 'special')
      i = j
      continue
    }

    // 6. 字符字面量 vs 生命周期 'a（核心分流）
    if (ch === "'") {
      if (codeText[i + 1] === '\\') {
        let j = i + 2
        while (
          j < n &&
          codeText[j] !== "'" &&
          codeText[j] !== '\n' &&
          codeText[j] !== '\r' &&
          j < i + 14
        ) {
          j += codeText[j] === '\\' ? 2 : 1
        }
        if (codeText[j] === "'") {
          push(i, j + 1, 'string')
          i = j + 1
          continue
        }
      } else if (
        codeText[i + 1] &&
        codeText[i + 1] !== '\n' &&
        codeText[i + 1] !== '\r' &&
        codeText[i + 1] !== "'" &&
        codeText[i + 2] === "'"
      ) {
        push(i, i + 3, 'string')
        i += 3
        continue
      } else if (isIdentStart(codeText[i + 1])) {
        let j = i + 1
        while (j < n && isIdentChar(codeText[j])) j++
        push(i, j, 'special')
        i = j
        continue
      }
      i++
      continue
    }

    // 7. 普通双引号字符串（Rust 允许跨裸换行，整段同色）
    if (ch === '"') {
      const end = skipQuote(codeText, i, '"', false, true)
      push(i, end, 'string')
      i = end
      continue
    }

    // 8. 标识符：关键字/常量/特殊变量，或宏调用 ident!（! 后非 =）
    if (isIdentStart(ch)) {
      const start = i
      while (i < n && isIdentChar(codeText[i])) i++
      const word = codeText.slice(start, i)
      if (RUST_KEYWORDS.has(word)) push(start, i, 'keyword')
      else if (RUST_CONSTANTS.has(word)) push(start, i, 'constant')
      else if (RUST_SPECIALS.has(word)) push(start, i, 'special')
      else if (codeText[i] === '!' && codeText[i + 1] !== '=') {
        push(start, i + 1, 'special')
        i++
      }
      continue
    }

    // 9. 数字：0x/0o/0b、下划线、小数（排除 .. 范围符）、指数与完整类型后缀
    if (/[0-9]/.test(ch)) {
      const start = i
      if (ch === '0' && /[xXoObB]/.test(codeText[i + 1] || '')) {
        i += 2
        while (i < n && /[0-9a-fA-F_]/.test(codeText[i])) i++
      } else {
        while (i < n && /[0-9_]/.test(codeText[i])) i++
        if (codeText[i] === '.' && codeText[i + 1] !== '.' && /[0-9]/.test(codeText[i + 1] || '')) {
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
      for (const suf of RUST_NUM_SUFFIXES) {
        if (codeText.startsWith(suf, i)) {
          i += suf.length
          break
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
// Swift
// ============================================================================

const SWIFT_KEYWORDS = toSet(
  'associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private precedencegroup protocol public rethrows static struct subscript typealias var break case catch continue default defer do else fallthrough for guard if in repeat return switch throw where while as is async await try throws throwing'
)
const SWIFT_CONSTANTS = toSet('true false nil')
const SWIFT_SPECIALS = toSet('self Self super')

/**
 * 尝试匹配 Swift 字符串起点（含 0..N 个 # 原始串与 """ 三引号）：
 * - 返回字符串结束下标；非字符串起点返回 -1；
 * - 字符串内遇到转义前缀（普通串 \、原始串 \#...）后跟 ( 时，按括号配对跳过整个 \( ... ) 插值区，
 *   从而插值内部的 " 引号不会提前截断外层字符串；颜色上整段仍是一个 string（守 F-69 插值不拆色）。
 */
function trySwiftString(s: string, i: number): number {
  const n = s.length
  let hashes = 0
  while (s[i + hashes] === '#') hashes++
  const qPos = i + hashes
  if (s[qPos] !== '"') return -1
  const triple = s.startsWith('"""', qPos)
  const close = (triple ? '"""' : '"') + '#'.repeat(hashes)
  const escPrefix = '\\' + '#'.repeat(hashes)
  let p = qPos + (triple ? 3 : 1)
  while (p < n) {
    if (s[p] === '\\' && s.startsWith(escPrefix, p)) {
      const afterEsc = p + escPrefix.length
      if (s[afterEsc] === '(') {
        p = skipBalancedParens(s, afterEsc)
        continue
      }
      p = afterEsc + 1
      continue
    }
    if (s.startsWith(close, p)) {
      return p + close.length
    }
    if (!triple && (s[p] === '\n' || s[p] === '\r')) return p
    p++
  }
  return n
}

/**
 * Swift 词法扫描：
 * - 支持多层嵌套块注释；字符串支持 # 哈希原始串、三引号多行串及原始插值，插值括号配对防提前截断；
 * - @属性（@State/@escaping 等）与 #编译指令（#if/#endif 等）染 special；get/set/some 等软词不进关键字表。
 */
export function computeSwiftTokens(codeText: string): RustSwiftTokenRange[] {
  const out: RustSwiftTokenRange[] = []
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

    if (ch === '/' && codeText[i + 1] === '/') {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }
    if (ch === '/' && codeText[i + 1] === '*') {
      const start = i
      i = skipNestedBlockComment(codeText, i)
      push(start, i, 'comment')
      continue
    }

    // 字符串：普通 "..." / """...""" 或 # 开头的 #"..."# / ##"..."## / #"""..."""#
    if (ch === '"') {
      const end = trySwiftString(codeText, i)
      if (end > i) {
        push(i, end, 'string')
        i = end
        continue
      }
    }
    if (ch === '#') {
      const strEnd = trySwiftString(codeText, i)
      if (strEnd > i) {
        push(i, strEnd, 'string')
        i = strEnd
        continue
      }
      // # 编译指令（#if / #elseif / #else / #endif / #available / #selector 等）
      if (isIdentStart(codeText[i + 1])) {
        const start = i
        i += 2
        while (i < n && isIdentChar(codeText[i])) i++
        push(start, i, 'special')
        continue
      }
    }

    // @ 属性/包装器（@State、@Published、@main、@escaping 等）
    if (ch === '@' && isIdentStart(codeText[i + 1])) {
      const start = i
      i += 2
      while (i < n && isIdentChar(codeText[i])) i++
      push(start, i, 'special')
      continue
    }

    if (isIdentStart(ch)) {
      const start = i
      while (i < n && isIdentChar(codeText[i])) i++
      const word = codeText.slice(start, i)
      if (SWIFT_KEYWORDS.has(word)) push(start, i, 'keyword')
      else if (SWIFT_CONSTANTS.has(word)) push(start, i, 'constant')
      else if (SWIFT_SPECIALS.has(word)) push(start, i, 'special')
      continue
    }

    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(codeText[i + 1] || ''))) {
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

    i++
  }

  return out
}
