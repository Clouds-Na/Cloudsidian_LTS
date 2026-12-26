// 界面层 · Python 代码块关键字高亮纯规则（F-59）
// 零 Vue / DOM / Electron / CM6 运行时依赖，可在纯 Node 直接编译单测。
// 职责：① 解析围栏语言标签（忽略大小写 + 别名，统一角标与正文开关）；② 按 Python 词法扫描代码正文产出颜色区间。
// 注意：只产出 Decoration.mark 用的上色区间（不含任何隐藏 replace），区间严格不重叠、按 from 升序。

import { computeCLikeTokens } from './clikeHighlightRules'
import type { CLikeLanguageKind } from './clikeHighlightRules'
import { computeMarkupTokens } from './markupHighlightRules'
import type { MarkupLanguageKind } from './markupHighlightRules'
import { computeCssTokens, computeJsonTokens } from './styleDataHighlightRules'
import type { StyleDataLanguageKind } from './styleDataHighlightRules'
import { computeRustTokens, computeSwiftTokens } from './rustSwiftHighlightRules'
import { computePhpTokens, computeRubyTokens } from './phpRubyHighlightRules'
import { computeJsxTokens } from './jsxHighlightRules'
import type { JsxLanguageKind } from './jsxHighlightRules'
import {
  computeShellTokens,
  computeBatchTokens,
  computePowerShellTokens
} from './shellHighlightRules'
import { computeSqlTokens } from './sqlHighlightRules'
import {
  computeYamlTokens,
  computeTomlTokens,
  computeIniTokens
} from './configFormatHighlightRules'
import {
  computeDiffTokens,
  computeDockerfileTokens,
  computeNginxTokens
} from './devopsHighlightRules'
import { computeMarkdownBlockTokens, computeLatexTokens } from './docTextHighlightRules'
import { computeRegexTokens, computeGraphqlTokens } from './patternQueryHighlightRules'
import { computeLuaTokens, computeRTokens, computeMatlabTokens } from './mathScriptHighlightRules'
import { computeAsmTokens, computeVerilogTokens, computeVhdlTokens } from './hdlHighlightRules'

export type CodeHighlightKind =
  | 'python'
  | CLikeLanguageKind
  | MarkupLanguageKind
  | StyleDataLanguageKind
  | JsxLanguageKind
  | 'rust'
  | 'php'
  | 'swift'
  | 'ruby'
  | 'shell'
  | 'sql'
  | 'yaml'
  | 'batch'
  | 'powershell'
  | 'scss'
  | 'less'
  | 'toml'
  | 'ini'
  | 'diff'
  | 'dockerfile'
  | 'nginx'
  | 'markdown'
  | 'regex'
  | 'graphql'
  | 'latex'
  | 'lua'
  | 'r'
  | 'matlab'
  | 'asm'
  | 'verilog'
  | 'vhdl'

export interface ResolvedCodeBlockLanguage {
  /** 围栏首行取出的原始首个语言词（去空白、未转小写） */
  rawTag: string
  /** 左上角角标应显示的文本（已知语言统一规范名如 Python/JavaScript/C++，无标签 'code'，未知标签原文首词） */
  badgeText: string
  /** 正文应采用哪种语法高亮规则；未列入本批的语言返回 null 正文不着色 */
  highlightKind: CodeHighlightKind | null
}

/** Python 围栏标签别名表（保留导出供外部参考） */
export const PYTHON_LANG_ALIASES = ['python', 'py', 'python3', 'py3'] as const

/** 代码块高亮语言别名注册表（别名统一小写；当前支持 43 个语言标签内文染色；加新语言在此追加配置即可） */
const CODE_LANGUAGE_ALIAS_GROUPS: ReadonlyArray<{
  kind: CodeHighlightKind
  badge: string
  aliases: readonly string[]
}> = [
  { kind: 'python', badge: 'Python', aliases: PYTHON_LANG_ALIASES },
  { kind: 'javascript', badge: 'JavaScript', aliases: ['js', 'javascript', 'mjs', 'cjs'] },
  { kind: 'typescript', badge: 'TypeScript', aliases: ['ts', 'typescript'] },
  { kind: 'java', badge: 'Java', aliases: ['java'] },
  { kind: 'cpp', badge: 'C++', aliases: ['cpp', 'c++', 'cc', 'cxx', 'hpp'] },
  { kind: 'c', badge: 'C', aliases: ['c', 'h'] },
  { kind: 'csharp', badge: 'C#', aliases: ['cs', 'csharp', 'c#'] },
  { kind: 'go', badge: 'Go', aliases: ['go', 'golang'] },
  { kind: 'kotlin', badge: 'Kotlin', aliases: ['kt', 'kotlin'] },
  { kind: 'dart', badge: 'Dart', aliases: ['dart'] },
  { kind: 'html', badge: 'HTML', aliases: ['html', 'htm'] },
  { kind: 'xml', badge: 'XML', aliases: ['xml'] },
  { kind: 'vue', badge: 'Vue', aliases: ['vue'] },
  { kind: 'css', badge: 'CSS', aliases: ['css'] },
  { kind: 'json', badge: 'JSON', aliases: ['json', 'jsonc'] },
  { kind: 'jsx', badge: 'JSX', aliases: ['jsx'] },
  { kind: 'tsx', badge: 'TSX', aliases: ['tsx'] },
  { kind: 'rust', badge: 'Rust', aliases: ['rust', 'rs'] },
  { kind: 'php', badge: 'PHP', aliases: ['php'] },
  { kind: 'swift', badge: 'Swift', aliases: ['swift'] },
  { kind: 'ruby', badge: 'Ruby', aliases: ['ruby', 'rb'] },
  { kind: 'shell', badge: 'Shell', aliases: ['sh', 'bash', 'shell', 'zsh'] },
  { kind: 'sql', badge: 'SQL', aliases: ['sql', 'mysql', 'postgres'] },
  { kind: 'yaml', badge: 'YAML', aliases: ['yaml', 'yml'] },
  { kind: 'batch', badge: 'Batch', aliases: ['bat', 'batch', 'cmd'] },
  { kind: 'powershell', badge: 'PowerShell', aliases: ['powershell', 'ps1'] },
  { kind: 'scss', badge: 'SCSS', aliases: ['scss'] },
  { kind: 'less', badge: 'Less', aliases: ['less'] },
  { kind: 'toml', badge: 'TOML', aliases: ['toml'] },
  { kind: 'ini', badge: 'INI', aliases: ['ini'] },
  { kind: 'diff', badge: 'Diff', aliases: ['diff'] },
  { kind: 'dockerfile', badge: 'Dockerfile', aliases: ['dockerfile', 'docker'] },
  { kind: 'nginx', badge: 'Nginx', aliases: ['nginx'] },
  { kind: 'markdown', badge: 'Markdown', aliases: ['markdown', 'md'] },
  { kind: 'regex', badge: 'Regex', aliases: ['regex', 'regexp'] },
  { kind: 'graphql', badge: 'GraphQL', aliases: ['graphql', 'gql'] },
  { kind: 'latex', badge: 'LaTeX', aliases: ['latex', 'tex'] },
  { kind: 'lua', badge: 'Lua', aliases: ['lua'] },
  { kind: 'r', badge: 'R', aliases: ['r'] },
  { kind: 'matlab', badge: 'MATLAB', aliases: ['matlab'] },
  { kind: 'asm', badge: 'ASM', aliases: ['asm', 'nasm'] },
  { kind: 'verilog', badge: 'Verilog', aliases: ['verilog'] },
  { kind: 'vhdl', badge: 'VHDL', aliases: ['vhdl'] }
]

const ALIAS_LOOKUP = new Map<string, { kind: CodeHighlightKind; badge: string }>()
for (const group of CODE_LANGUAGE_ALIAS_GROUPS) {
  for (const alias of group.aliases) {
    ALIAS_LOOKUP.set(alias.toLowerCase(), { kind: group.kind, badge: group.badge })
  }
}

/**
 * 解析代码块首行语言信息串（CodeInfo 文本）：
 * - 取 trim 后第一个空白分隔词作为语言词（自动剥离 `js {1,3}` 之类的附加参数尾巴，'+' 号原样保留）；
 * - 命中已支持语言别名（忽略大小写，当前共 43 个语言标签）时返回对应 highlightKind 与规范角标（如 C++ / c++ / Cpp 都识别为 cpp、角标统一 'C++'）；
 * - 空标签（或以 `{` 开头的纯参数首词）角标为 `code`、不着色；其它未知标签角标显示原文首词、正文不着色。
 */
export function resolveCodeBlockLanguage(
  codeInfoText: string | null | undefined
): ResolvedCodeBlockLanguage {
  const trimmed = (codeInfoText ?? '').trim()
  const first = trimmed ? trimmed.split(/\s+/)[0] : ''
  if (!first || first.startsWith('{')) {
    return { rawTag: first, badgeText: 'code', highlightKind: null }
  }
  const hit = ALIAS_LOOKUP.get(first.toLowerCase())
  if (hit) {
    return { rawTag: first, badgeText: hit.badge, highlightKind: hit.kind }
  }
  return { rawTag: first, badgeText: first, highlightKind: null }
}

export type PythonTokenRole = 'keyword' | 'string' | 'comment' | 'number' | 'constant' | 'special'

export interface PythonTokenRange {
  /** 相对传入 codeText 的起始偏移 */
  from: number
  /** 相对传入 codeText 的结束偏移 */
  to: number
  role: PythonTokenRole
}

/** 代码语法高亮角色到 CodeMirror 装饰类名的映射（当前全部 43 个语言标签共用同一组颜色类，颜色统一取自 syntaxTheme.ts） */
export const CODE_ROLE_CLASS_NAMES: Record<PythonTokenRole, string> = {
  keyword: 'lp-code-kw',
  string: 'lp-code-str',
  comment: 'lp-code-cmt',
  number: 'lp-code-num',
  constant: 'lp-code-const',
  special: 'lp-code-special'
}

// Python 3.12 共 35 个硬关键字：其中 True / False / None 作为常量色单独一类，其余 32 个为语句关键字
const PYTHON_STATEMENT_KEYWORDS: ReadonlySet<string> = new Set([
  'and',
  'as',
  'assert',
  'async',
  'await',
  'break',
  'class',
  'continue',
  'def',
  'del',
  'elif',
  'else',
  'except',
  'finally',
  'for',
  'from',
  'global',
  'if',
  'import',
  'in',
  'is',
  'lambda',
  'nonlocal',
  'not',
  'or',
  'pass',
  'raise',
  'return',
  'try',
  'while',
  'with',
  'yield'
])
const PYTHON_CONSTANT_WORDS: ReadonlySet<string> = new Set(['True', 'False', 'None'])
// 软关键字：只在「本行除空白外第一个词」位置才按关键字染色（避免把变量/表达式里的 match 误染）
const PYTHON_SOFT_STMT_KEYWORDS: ReadonlySet<string> = new Set(['match', 'case'])
// 软关键字 '_' 与 'type' 永不按关键字染色（for _ in ...、type(x) 是日常高频写法）

/**
 * Python 词法扫描纯函数：
 * - 输入必须是【单个 Python 代码块正文的完整文本】（调用方负责传整个 CodeText 区间，不要按视口从半截截断，
 *   以保证开头在视口上方的未闭合三引号字符串能被正确识别为多行字符串状态）；
 * - 返回区间两两不重叠、按 from 升序。
 */
export function computePythonTokens(codeText: string): PythonTokenRange[] {
  const out: PythonTokenRange[] = []
  const n = codeText.length
  let i = 0
  let atLineStart = true

  const push = (from: number, to: number, role: PythonTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = codeText[i]

    // 空白与换行
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++
      continue
    }
    if (ch === '\n') {
      i++
      atLineStart = true
      continue
    }

    // 1. 注释（最高优先级，直到行尾，不含换行符本身）
    if (ch === '#') {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      atLineStart = false
      continue
    }

    // 2. 字符串（支持 r/b/u/f/rb/fr/br/rf 等大小写前缀；三引号跨行，f-string 整段同色）
    let quoteIdx = i
    const c0 = ch.toLowerCase()
    const c1 = (codeText[i + 1] || '').toLowerCase()
    const next1 = codeText[i + 1]
    const next2 = codeText[i + 2]
    if (
      (c0 === 'r' && (c1 === 'b' || c1 === 'f')) ||
      (c0 === 'b' && c1 === 'r') ||
      (c0 === 'f' && c1 === 'r')
    ) {
      if (next2 === '"' || next2 === "'") quoteIdx = i + 2
    } else if ('rbuf'.includes(c0) && (next1 === '"' || next1 === "'")) {
      quoteIdx = i + 1
    }

    if (codeText[quoteIdx] === '"' || codeText[quoteIdx] === "'") {
      const q = codeText[quoteIdx]
      const delim = codeText.slice(quoteIdx, quoteIdx + 3) === q.repeat(3) ? q.repeat(3) : q
      const start = i
      i = quoteIdx + delim.length
      while (i < n) {
        const c = codeText[i]
        // 转义：跳过 \ 及其后紧跟字符（单行字符串若 \ 后紧跟换行，属于合法续行，继续扫描）
        if (c === '\\') {
          if (i + 1 < n) i += 2
          else i++
          continue
        }
        // 单行字符串遇到裸换行即结束（不吞换行，防止漏写一个引号把后面整段代码全当字符串）
        if (delim.length === 1 && (c === '\n' || c === '\r')) break
        if (codeText.startsWith(delim, i)) {
          i += delim.length
          break
        }
        i++
      }
      push(start, i, 'string')
      atLineStart = false
      continue
    }

    // 3. 标识符 / 关键字 / 常量 / self
    if (/[A-Za-z_]/.test(ch)) {
      const start = i
      while (i < n && /[A-Za-z0-9_]/.test(codeText[i])) i++
      const word = codeText.slice(start, i)
      if (PYTHON_CONSTANT_WORDS.has(word)) push(start, i, 'constant')
      else if (PYTHON_STATEMENT_KEYWORDS.has(word)) push(start, i, 'keyword')
      else if (PYTHON_SOFT_STMT_KEYWORDS.has(word) && atLineStart) push(start, i, 'keyword')
      else if (word === 'self') push(start, i, 'special')
      atLineStart = false
      continue
    }

    // 4. 数字字面量（0x/0o/0b 进制、十进制含 _ 分隔、浮点、科学计数、复数后缀 j）
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(codeText[i + 1] || ''))) {
      const start = i
      const c0raw = codeText[i]
      const c1raw = codeText[i + 1] || ''
      if (
        c0raw === '0' &&
        (c1raw === 'x' ||
          c1raw === 'X' ||
          c1raw === 'o' ||
          c1raw === 'O' ||
          c1raw === 'b' ||
          c1raw === 'B')
      ) {
        i += 2
        const isHex = c1raw === 'x' || c1raw === 'X'
        const digitRe = isHex ? /[0-9a-fA-F_]/ : c1raw === 'o' || c1raw === 'O' ? /[0-7_]/ : /[01_]/
        while (i < n && digitRe.test(codeText[i])) i++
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
      if (codeText[i] === 'j' || codeText[i] === 'J') i++
      push(start, i, 'number')
      atLineStart = false
      continue
    }

    // 5. 行首装饰器（@staticmethod、@functools.lru_cache 等）
    if (ch === '@' && atLineStart && /[A-Za-z_]/.test(codeText[i + 1] || '')) {
      const start = i
      i++
      while (i < n && /[A-Za-z0-9_.]/.test(codeText[i])) i++
      push(start, i, 'special')
      atLineStart = false
      continue
    }

    // 其余运算符与标点：默认不上特殊色，保持普通代码文本色
    i++
    atLineStart = false
  }

  return out
}

/**
 * 按识别出的代码语言分发到对应词法扫描器（Python / 9 种 C 系 / HTML、XML、Vue 标记 / CSS、JSON 样式与数据 /
 * JSX、TSX 标签混 JS / Rust / PHP / Swift / Ruby / Shell / SQL / YAML / Batch / PowerShell / SCSS / Less / TOML / INI / Diff / Dockerfile / Nginx / Markdown / Regex / GraphQL / LaTeX / Lua / R / MATLAB / ASM / Verilog / VHDL 统一入口，共 43 个语言标签）
 */
export function computeLanguageCodeTokens(
  kind: CodeHighlightKind,
  codeText: string
): PythonTokenRange[] {
  if (kind === 'python') return computePythonTokens(codeText)
  if (kind === 'html' || kind === 'xml' || kind === 'vue') {
    return computeMarkupTokens(kind, codeText)
  }
  if (kind === 'css') return computeCssTokens(codeText)
  if (kind === 'json') return computeJsonTokens(codeText)
  if (kind === 'jsx' || kind === 'tsx') return computeJsxTokens(kind, codeText)
  if (kind === 'rust') return computeRustTokens(codeText)
  if (kind === 'php') return computePhpTokens(codeText)
  if (kind === 'swift') return computeSwiftTokens(codeText)
  if (kind === 'ruby') return computeRubyTokens(codeText)
  if (kind === 'shell') return computeShellTokens(codeText)
  if (kind === 'batch') return computeBatchTokens(codeText)
  if (kind === 'powershell') return computePowerShellTokens(codeText)
  if (kind === 'sql') return computeSqlTokens(codeText)
  if (kind === 'yaml') return computeYamlTokens(codeText)
  if (kind === 'toml') return computeTomlTokens(codeText)
  if (kind === 'ini') return computeIniTokens(codeText)
  if (kind === 'scss' || kind === 'less') return computeCssTokens(codeText, kind)
  if (kind === 'diff') return computeDiffTokens(codeText)
  if (kind === 'dockerfile') return computeDockerfileTokens(codeText)
  if (kind === 'nginx') return computeNginxTokens(codeText)
  if (kind === 'markdown') return computeMarkdownBlockTokens(codeText)
  if (kind === 'regex') return computeRegexTokens(codeText)
  if (kind === 'graphql') return computeGraphqlTokens(codeText)
  if (kind === 'latex') return computeLatexTokens(codeText)
  if (kind === 'lua') return computeLuaTokens(codeText)
  if (kind === 'r') return computeRTokens(codeText)
  if (kind === 'matlab') return computeMatlabTokens(codeText)
  if (kind === 'asm') return computeAsmTokens(codeText)
  if (kind === 'verilog') return computeVerilogTokens(codeText)
  if (kind === 'vhdl') return computeVhdlTokens(codeText)
  return computeCLikeTokens(kind, codeText)
}
