// 界面层 · 样式与数据格式代码块高亮纯规则（F-64：CSS / JSON）
// 包含两套相互独立、各数十行的纯函数词法扫描器：computeCssTokens 与 computeJsonTokens。
// 颜色角色复用现有 6 个 CLikeTokenRole（由外部统一映射到 syntaxTheme.ts 的 .lp-code-* 占位色）。
// 零 Vue / DOM / Electron 运行时依赖，可在纯 Node 直接编译单测。

import type { CLikeTokenRole } from './clikeHighlightRules'

export type StyleDataLanguageKind = 'css' | 'json'

/** CSS 扫描器变体参数（F-58-2）：默认 'css' 行为与原 CSS 扫描完全一致；'scss'/'less' 额外支持 // 行注释等特性 */
export type CssLikeVariant = 'css' | 'scss' | 'less'

export interface StyleDataTokenRange {
  from: number
  to: number
  role: CLikeTokenRole
}

/**
 * JSON / JSONC 词法扫描：
 * - 键名与字符串值区分：完整双引号串结束后向后跳过空白（含换行），下一个非空白字符为 ':' 则是键名（special），否则为值（string）；
 * - 常量 true / false / null 仅不带引号且整词边界匹配时染 constant；数字支持负数、小数与科学计数；
 * - json 与 jsonc 统一识别 // 与 /* *\/ 注释染绿（防注释内假键名被半染成键名/数字色；只管上色不做语法报错）；
 * - 字符串支持 \ 转义跳过，遇裸换行截断防漏引号吞后文。返回区间两两不重叠、按 from 升序。
 */
export function computeJsonTokens(text: string): StyleDataTokenRange[] {
  const out: StyleDataTokenRange[] = []
  const n = text.length
  let i = 0

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    const ch = text[i]

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++
      continue
    }

    // 1. 注释 // 与 /* */（最高优先级，防注释内假键名/假数字误染）
    if (ch === '/' && text[i + 1] === '/') {
      const start = i
      while (i < n && text[i] !== '\n' && text[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }
    if (ch === '/' && text[i + 1] === '*') {
      const start = i
      i += 2
      while (i < n) {
        if (text[i] === '*' && text[i + 1] === '/') {
          i += 2
          break
        }
        i++
      }
      push(start, i, 'comment')
      continue
    }

    // 2. 双引号串（键名或字符串值）
    if (ch === '"') {
      const start = i
      i++
      while (i < n) {
        const c = text[i]
        if (c === '\\') {
          i = i + 1 < n ? i + 2 : i + 1
          continue
        }
        if (c === '\n' || c === '\r') break
        if (c === '"') {
          i++
          break
        }
        i++
      }
      // 向后跳过空白看下一个非空白字符是否为冒号
      let j = i
      while (j < n && (text[j] === ' ' || text[j] === '\t' || text[j] === '\r' || text[j] === '\n'))
        j++
      push(start, i, text[j] === ':' ? 'special' : 'string')
      continue
    }

    // 3. 保留字面量常量 true / false / null（整词边界）
    if (ch === 't' || ch === 'f' || ch === 'n') {
      if (text.startsWith('true', i) && !/[A-Za-z0-9_]/.test(text[i + 4] || '')) {
        push(i, i + 4, 'constant')
        i += 4
        continue
      }
      if (text.startsWith('false', i) && !/[A-Za-z0-9_]/.test(text[i + 5] || '')) {
        push(i, i + 5, 'constant')
        i += 5
        continue
      }
      if (text.startsWith('null', i) && !/[A-Za-z0-9_]/.test(text[i + 4] || '')) {
        push(i, i + 4, 'constant')
        i += 4
        continue
      }
    }

    // 4. 数字（负数、小数、科学计数整体识别）
    if ((ch === '-' && /[0-9]/.test(text[i + 1] || '')) || /[0-9]/.test(ch)) {
      const start = i
      if (ch === '-') i++
      while (i < n && /[0-9]/.test(text[i])) i++
      if (text[i] === '.' && /[0-9]/.test(text[i + 1] || '')) {
        i++
        while (i < n && /[0-9]/.test(text[i])) i++
      }
      if (text[i] === 'e' || text[i] === 'E') {
        let k = i + 1
        if (text[k] === '+' || text[k] === '-') k++
        if (/[0-9]/.test(text[k] || '')) {
          i = k
          while (i < n && /[0-9]/.test(text[i])) i++
        }
      }
      push(start, i, 'number')
      continue
    }

    i++
  }

  return out
}

/**
 * CSS 词法扫描：
 * - 默认 'css' 模式下块注释只认斜杠星号组合（绝不认双斜杠）；块注释对「前一个非空白字符」保持透明（不覆盖 '{' 上下文）；
 * - url(...) 优先整段识别为 string（内部 URL 的 // 和引号不外溢）；普通引号串支持转义与裸换行截断；
 * - 属性名三道判据：① 在 {} 声明块内；② 位于声明起始位置（前非空白为 { 或 ; 或为本行行首第一个非空白词）且后紧跟 :；
 *   ③ 冒号后跳过引号串先看 ; / } 还是先看 {（先看 { 判为嵌套选择器 a:hover 不染）；
 * - #hex 颜色值与数字仅在 {} 块内染 number；@规则头染 special。
 * - F-58-2 可选变体参数 variant（默认 'css' 完全走原 CSS 分支）：
 *   'scss' / 'less' 额外支持 // 行注释（放在 url() 与引号串之后扫描防误断 URL）；'scss' 额外把 $变量 染 special；
 *   'less' 的 @变量 与 @规则 共用既有 @ 分支统一染 special（亮青）。
 */
export function computeCssTokens(
  text: string,
  variant: CssLikeVariant = 'css'
): StyleDataTokenRange[] {
  const out: StyleDataTokenRange[] = []
  const n = text.length
  let i = 0
  let braceDepth = 0
  let lastNonSpace = ''
  const hasLineComments = variant === 'scss' || variant === 'less'
  const hasDollarVariables = variant === 'scss'

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  const skipSpacesFrom = (pos: number): number => {
    let k = pos
    while (k < n && (text[k] === ' ' || text[k] === '\t' || text[k] === '\r' || text[k] === '\n'))
      k++
    return k
  }

  while (i < n) {
    const ch = text[i]

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++
      continue
    }

    // 1. 块注释（透明上下文：不修改 lastNonSpace，保证 { /* 注释 */ color: red } 仍识别属性名）
    if (ch === '/' && text[i + 1] === '*') {
      const start = i
      i += 2
      while (i < n) {
        if (text[i] === '*' && text[i + 1] === '/') {
          i += 2
          break
        }
        i++
      }
      push(start, i, 'comment')
      continue
    }

    if (ch === '{') {
      braceDepth++
      i++
      lastNonSpace = '{'
      continue
    }
    if (ch === '}') {
      braceDepth = Math.max(0, braceDepth - 1)
      i++
      lastNonSpace = '}'
      continue
    }

    // 2. url(...) 优先整段识别（内部 URL 的 // 与引号绝不触发注释/引号分支）
    if (
      (ch === 'u' || ch === 'U') &&
      (text[i + 1] === 'r' || text[i + 1] === 'R') &&
      (text[i + 2] === 'l' || text[i + 2] === 'L') &&
      text[i + 3] === '('
    ) {
      const start = i
      i += 4
      while (i < n) {
        const c = text[i]
        if (c === '\\') {
          i = i + 1 < n ? i + 2 : i + 1
          continue
        }
        if (c === ')') {
          i++
          break
        }
        if (c === '\n' || c === '\r') break
        i++
      }
      push(start, i, 'string')
      lastNonSpace = ')'
      continue
    }

    // 3. 普通字符串 "..." / '...'
    if (ch === '"' || ch === "'") {
      const q = ch
      const start = i
      i++
      while (i < n) {
        const c = text[i]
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
      lastNonSpace = q
      continue
    }

    // 3.5 SCSS / Less 的 // 行注释（仅 variant 非 css 开启；放在 url() 与引号串之后，URL 内 // 与串内 // 已被上方分支消费）
    if (hasLineComments && ch === '/' && text[i + 1] === '/') {
      const start = i
      while (i < n && text[i] !== '\n' && text[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }

    // 3.6 SCSS 的 $变量（如 $main-color）：整段 special 亮青（位于字符串与 url 之后，不串引号内）
    if (hasDollarVariables && ch === '$' && /[A-Za-z_-]/.test(text[i + 1] || '')) {
      const start = i
      i++
      while (i < n && /[A-Za-z0-9_-]/.test(text[i])) i++
      push(start, i, 'special')
      lastNonSpace = text[i - 1]
      continue
    }

    // 4. @规则（@media / @import / @keyframes 等）
    if (ch === '@' && /[A-Za-z_-]/.test(text[i + 1] || '')) {
      const start = i
      i++
      while (i < n && /[A-Za-z0-9_-]/.test(text[i])) i++
      push(start, i, 'special')
      lastNonSpace = text[i - 1]
      continue
    }

    // 5. 块内 #hex 颜色值（选择器区的 #id 在 braceDepth=0 不进此分支）
    if (ch === '#' && braceDepth > 0) {
      const m =
        /^#([0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-fA-F])/.exec(
          text.slice(i)
        )
      if (m) {
        push(i, i + m[0].length, 'number')
        i += m[0].length
        lastNonSpace = text[i - 1]
        continue
      }
    }

    // 6. 标识符 / 自定义属性（仅当声明属性名时染 special）
    if (/[A-Za-z_-]/.test(ch)) {
      const start = i
      while (i < n && /[A-Za-z0-9_-]/.test(text[i])) i++
      const afterWord = skipSpacesFrom(i)

      // 本行行首第一个非空白词判定（容错上一行漏分号/漏右引号后的新属性恢复）
      let linePos = start - 1
      while (linePos >= 0 && (text[linePos] === ' ' || text[linePos] === '\t')) linePos--
      const atLineFirstWord = linePos < 0 || text[linePos] === '\n' || text[linePos] === '\r'

      if (
        braceDepth > 0 &&
        (lastNonSpace === '{' || lastNonSpace === ';' || atLineFirstWord) &&
        text[afterWord] === ':'
      ) {
        // 冒号后跳过引号串扫描：先遇 ; / } / 末尾为属性声明；先遇 { 为嵌套选择器（如 a:hover { ... }）
        let p = afterWord + 1
        let isDeclaration = true
        while (p < n) {
          const c2 = text[p]
          if (c2 === '"' || c2 === "'") {
            const q2 = c2
            p++
            while (p < n && text[p] !== q2 && text[p] !== '\n' && text[p] !== '\r') {
              if (text[p] === '\\') p++
              p++
            }
            if (p < n && text[p] === q2) p++
            continue
          }
          if (hasLineComments && c2 === '/' && text[p + 1] === '/') {
            while (p < n && text[p] !== '\n' && text[p] !== '\r') p++
            continue
          }
          if (c2 === '{') {
            isDeclaration = false
            break
          }
          if (c2 === ';' || c2 === '}') break
          p++
        }
        if (isDeclaration) push(start, i, 'special')
      }

      lastNonSpace = text[i - 1]
      continue
    }

    // 7. 数字（单位字母 px/em 保持默认浅色）
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(text[i + 1] || ''))) {
      const start = i
      while (i < n && /[0-9.]/.test(text[i])) i++
      push(start, i, 'number')
      lastNonSpace = text[i - 1]
      continue
    }

    lastNonSpace = ch
    i++
  }

  return out
}
