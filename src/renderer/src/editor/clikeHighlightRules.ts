// 界面层 · C 系花括号语言代码块高亮纯规则（F-61：JS / TS / Java / C++ / C）
// 设计：1 套通用配置驱动词法引擎 + 5 份语言参数配置表（关键字、常量、特殊变量、是否预处理、是否反引号模板串），
// 避免为 5 种同族语言复制 5 份重复扫描代码。零 Vue / DOM / Electron 运行时依赖，可在纯 Node 直接编译单测。

export type CLikeLanguageKind = 'javascript' | 'typescript' | 'java' | 'cpp' | 'c'

export type CLikeTokenRole = 'keyword' | 'string' | 'comment' | 'number' | 'constant' | 'special'

export interface CLikeTokenRange {
  from: number
  to: number
  role: CLikeTokenRole
}

interface CLikeLanguageConfig {
  keywords: ReadonlySet<string>
  constants: ReadonlySet<string>
  specials: ReadonlySet<string>
  /** 是否支持行首 # 预处理指令（仅 C/C++ 开启；JS/Java 无此概念） */
  hasPreprocessor: boolean
  /** 是否支持反引号跨行模板字符串（JS/TS 开启） */
  hasBacktickTemplate: boolean
}

function toSet(words: string): ReadonlySet<string> {
  return new Set(words.trim().split(/\s+/).filter(Boolean))
}

// JavaScript 明确关键字集合（保守不放 of/get/set/from 等易与普通变量撞车的上下文软词）
const JS_KEYWORDS_TEXT =
  'break case catch class const continue debugger default delete do else export extends finally for function if import in instanceof new return super switch throw try typeof var void while with yield let async await static'

const C_LIKE_CONFIGS: Record<CLikeLanguageKind, CLikeLanguageConfig> = {
  javascript: {
    keywords: toSet(JS_KEYWORDS_TEXT),
    constants: toSet('true false null undefined'),
    specials: toSet('this'),
    hasPreprocessor: false,
    hasBacktickTemplate: true
  },
  typescript: {
    keywords: toSet(
      JS_KEYWORDS_TEXT +
        ' type interface enum implements declare namespace abstract readonly public private protected as keyof infer is asserts satisfies string number boolean any unknown never object symbol bigint'
    ),
    constants: toSet('true false null undefined'),
    specials: toSet('this'),
    hasPreprocessor: false,
    hasBacktickTemplate: true
  },
  java: {
    keywords: toSet(
      'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized throw throws transient try void volatile while var record'
    ),
    constants: toSet('true false null'),
    specials: toSet('this'),
    hasPreprocessor: false,
    hasBacktickTemplate: false
  },
  cpp: {
    keywords: toSet(
      'alignas alignof asm auto bool break case catch char class const constexpr continue decltype default delete do double else enum explicit export extern float for friend goto if inline int long mutable namespace new noexcept operator private protected public register return short signed sizeof static static_assert struct switch template throw typedef typeid typename union unsigned using virtual void volatile wchar_t while override final size_t'
    ),
    constants: toSet('true false nullptr'),
    specials: toSet('this'),
    hasPreprocessor: true,
    hasBacktickTemplate: false
  },
  c: {
    keywords: toSet(
      'auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while'
    ),
    constants: toSet('NULL true false'),
    specials: toSet(''),
    hasPreprocessor: true,
    hasBacktickTemplate: false
  }
}

/**
 * 通用 C 系词法扫描：
 * - 输入必须是单个代码块正文的完整文本（不要按视口从半截截断，确保开头在视口上方的跨行块注释或模板串状态完整）；
 * - 优先级顺序：空白换行 → // 行注释 / /* *\/ 块注释 → 行首预处理（仅 C/C++）→ 双/单引号字符串与反引号模板 → 标识符查表 → 数字 → 其它标点跳过；
 * - 字符串与注释优先于关键字，注释内的 // 或引号、字符串内的 // 或注释符均不会串状态。
 */
export function computeCLikeTokens(kind: CLikeLanguageKind, codeText: string): CLikeTokenRange[] {
  const cfg = C_LIKE_CONFIGS[kind]
  const out: CLikeTokenRange[] = []
  const n = codeText.length
  let i = 0
  let atLineStart = true

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]

    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++
      continue
    }
    if (ch === '\n') {
      i++
      atLineStart = true
      continue
    }

    // 1. 注释：// 单行（到行尾不含换行）与 /* */ 跨行/行中块注释
    if (ch === '/' && codeText[i + 1] === '/') {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      atLineStart = false
      continue
    }
    if (ch === '/' && codeText[i + 1] === '*') {
      const start = i
      i += 2
      while (i < n) {
        if (codeText[i] === '*' && codeText[i + 1] === '/') {
          i += 2
          break
        }
        i++
      }
      push(start, i, 'comment')
      atLineStart = false
      continue
    }

    // 2. C/C++ 行首预处理指令（# 不是注释！只认行首 #，指令头染 special，#include <...> 头文件名染 string）
    if (cfg.hasPreprocessor && ch === '#' && atLineStart) {
      const start = i
      i++ // 跳过 #
      while (i < n && /[A-Za-z_]/.test(codeText[i])) i++
      push(start, i, 'special')
      const directiveWord = codeText.slice(start + 1, i).toLowerCase()

      if (directiveWord === 'include') {
        let j = i
        while (j < n && (codeText[j] === ' ' || codeText[j] === '\t')) j++
        if (codeText[j] === '<') {
          let k = j + 1
          while (k < n && codeText[k] !== '>' && codeText[k] !== '\n' && codeText[k] !== '\r') k++
          if (codeText[k] === '>') {
            push(j, k + 1, 'string')
            i = k + 1
          }
        }
        // 若是 #include "local.h" 双引号形式，下一轮循环自然命中双引号字符串规则染成 string
      }
      atLineStart = false
      continue
    }

    // 3. 字符串 / 字符字面量 / JS 模板字符串（\ 转义跳过下一字符；非反引号遇裸换行停止防漏引号吞代码）
    if (ch === '"' || ch === "'") {
      const q = ch
      const start = i
      i++
      while (i < n) {
        const c = codeText[i]
        if (c === '\\') {
          i = i + 1 < n ? i + 2 : i + 1
          continue
        }
        if (c === '\n' || c === '\r') break
        if (c === q) {
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      atLineStart = false
      continue
    }

    if (ch === '`' && cfg.hasBacktickTemplate) {
      const start = i
      i++
      while (i < n) {
        const c = codeText[i]
        if (c === '\\') {
          i = i + 1 < n ? i + 2 : i + 1
          continue
        }
        if (c === '`') {
          i++
          break
        }
        i++
      }
      push(start, i, 'string')
      atLineStart = false
      continue
    }

    // 4. 标识符 / 关键字 / 常量 / this（整词匹配，支持 $ 起始字符）
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i
      while (i < n && /[A-Za-z0-9_$]/.test(codeText[i])) i++
      const word = codeText.slice(start, i)
      if (cfg.keywords.has(word)) push(start, i, 'keyword')
      else if (cfg.constants.has(word)) push(start, i, 'constant')
      else if (cfg.specials.has(word)) push(start, i, 'special')
      atLineStart = false
      continue
    }

    // 5. 数字（0x/0o/0b 进制、十进制、浮点、科学计数，兼容 C/C++ 的 u/l/f 后缀）
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(codeText[i + 1] || ''))) {
      const start = i
      if (ch === '0' && /[xXoObB]/.test(codeText[i + 1] || '')) {
        i += 2
        while (i < n && /[0-9a-fA-F_]/.test(codeText[i])) i++
      } else {
        while (i < n && /[0-9_]/.test(codeText[i])) i++
        if (codeText[i] === '.') {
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
      while (i < n && /[uUlLfF]/.test(codeText[i])) i++
      push(start, i, 'number')
      atLineStart = false
      continue
    }

    i++
    atLineStart = false
  }

  return out
}
