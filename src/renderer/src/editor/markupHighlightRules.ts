// 界面层 · 标记标签语言代码块高亮纯规则（F-63：HTML / XML / Vue；F-65：HTML/Vue 内嵌 <style> CSS 高亮）
// 设计：1 套标记标签词法扫描器（配置驱动）——标签名/属性名/属性值/注释角色映射到现有 6 个颜色角色；
// HTML 与 Vue 里的 <script>...</script> 内嵌正文切片复用现有 C 系 JS/TS 扫描器（computeCLikeTokens），
// <style>...</style> 内嵌正文切片复用 CSS 扫描器（computeCssTokens，F-65；F-58-2 支持 lang="scss"/"less" 切对应变体），
// 外层指针直接跳到闭合标签起点继续扫描，从结构上保证外层标签区间与内嵌正文区间物理上互不重叠。
// 零 Vue / DOM / Electron 运行时依赖，可在纯 Node 直接编译单测。

import { computeCLikeTokens } from './clikeHighlightRules'
import type { CLikeTokenRole } from './clikeHighlightRules'
import { computeCssTokens } from './styleDataHighlightRules'
import type { CssLikeVariant } from './styleDataHighlightRules'

export type MarkupLanguageKind = 'html' | 'xml' | 'vue'

export interface MarkupTokenRange {
  from: number
  to: number
  role: CLikeTokenRole
}

interface MarkupConfig {
  /** 是否支持 XML 专属结构（<?xml ...?> 声明与 <![CDATA[ ... ]]>） */
  isXml: boolean
  /** 是否启用 <script> JS/TS 与 <style> CSS 内嵌正文扫描（HTML/Vue 开启；XML 关闭按纯标签处理） */
  hasEmbeddedScriptStyle: boolean
  /** 是否识别模板中的单行 {{ ... }} 插值（仅 Vue 开启） */
  hasMustacheInterpolation: boolean
}

const MARKUP_CONFIGS: Record<MarkupLanguageKind, MarkupConfig> = {
  html: { isXml: false, hasEmbeddedScriptStyle: true, hasMustacheInterpolation: false },
  xml: { isXml: true, hasEmbeddedScriptStyle: false, hasMustacheInterpolation: false },
  vue: { isXml: false, hasEmbeddedScriptStyle: true, hasMustacheInterpolation: true }
}

function isTagNameStart(ch: string | undefined): boolean {
  return Boolean(ch && /[A-Za-z]/.test(ch))
}

/**
 * 标记标签语言词法扫描：
 * - 输入必须是单个代码块正文的完整 CodeText 文本（不要按视口从半截截断，保证跨行注释/内嵌 script 状态完整）；
 * - 返回值区间两两不重叠、按 from 升序，只含上色角色（不含任何隐藏区间），颜色类名由外部统一映射。
 */
export function computeMarkupTokens(
  kind: MarkupLanguageKind,
  codeText: string
): MarkupTokenRange[] {
  const cfg = MARKUP_CONFIGS[kind]
  const out: MarkupTokenRange[] = []
  const n = codeText.length
  let i = 0

  const push = (from: number, to: number, role: CLikeTokenRole): void => {
    if (to > from) out.push({ from, to, role })
  }

  while (i < n) {
    if (codeText[i] !== '<') {
      // Vue 模板单行插值 {{ ... }}：只在标签之外的普通正文位置触发（属性值内的 {{ }} 已被标签属性引号串消费）
      if (cfg.hasMustacheInterpolation && codeText[i] === '{' && codeText[i + 1] === '{') {
        const closeIdx = codeText.indexOf('}}', i + 2)
        if (closeIdx !== -1) {
          const innerSlice = codeText.slice(i, closeIdx)
          if (!innerSlice.includes('\n') && !innerSlice.includes('\r')) {
            push(i, closeIdx + 2, 'special')
            i = closeIdx + 2
            continue
          }
        }
      }
      i++
      continue
    }

    // 1. <!-- ... --> 跨行注释（未闭合则到代码块尾）
    if (codeText.startsWith('<!--', i)) {
      const endIdx = codeText.indexOf('-->', i + 4)
      const stop = endIdx === -1 ? n : endIdx + 3
      push(i, stop, 'comment')
      i = stop
      continue
    }

    // 2. XML CDATA <![CDATA[ ... ]]>（内部 < > " 等符号不拆染）
    if (cfg.isXml && codeText.startsWith('<![CDATA[', i)) {
      const endIdx = codeText.indexOf(']]>', i + 9)
      const stop = endIdx === -1 ? n : endIdx + 3
      push(i, stop, 'string')
      i = stop
      continue
    }

    // 3. 声明 <!DOCTYPE ...>（遇 > 或裸换行结束）
    if (codeText.startsWith('<!', i)) {
      let j = i + 2
      while (j < n && codeText[j] !== '>' && codeText[j] !== '\n' && codeText[j] !== '\r') j++
      const stop = j < n && codeText[j] === '>' ? j + 1 : j
      push(i, stop, 'special')
      i = stop
      continue
    }

    // 4. XML 处理指令 <?xml ... ?> 等（遇 ?> 或裸换行结束）
    if (cfg.isXml && codeText.startsWith('<?', i)) {
      let j = i + 2
      while (j < n) {
        if (codeText[j] === '\n' || codeText[j] === '\r') break
        if (codeText.startsWith('?>', j)) {
          j += 2
          break
        }
        j++
      }
      push(i, j, 'special')
      i = j
      continue
    }

    // 5. 开标签 <name ...> 或闭合标签 </name ...>
    const isClose = codeText[i + 1] === '/'
    const nameStart = isClose ? i + 2 : i + 1
    if (isTagNameStart(codeText[nameStart])) {
      let j = nameStart
      while (j < n && /[A-Za-z0-9:_.-]/.test(codeText[j])) j++
      const tagName = codeText.slice(nameStart, j).toLowerCase()
      push(nameStart, j, 'keyword')

      let selfClosed = false
      let tagClosed = false
      while (j < n) {
        const c = codeText[j]

        if (c === ' ' || c === '\t') {
          j++
          continue
        }

        if (c === '\r' || c === '\n') {
          // 标签未闭合跨界防线：若下一非空白字符是 '<'，说明上个标签没敲完 >，立即终止当前标签防吞下一行新标签
          let k = j
          while (
            k < n &&
            (codeText[k] === ' ' ||
              codeText[k] === '\t' ||
              codeText[k] === '\r' ||
              codeText[k] === '\n')
          ) {
            k++
          }
          if (codeText[k] === '<') break
          j++
          continue
        }

        if (c === '>') {
          j++
          tagClosed = true
          break
        }

        if (c === '/' && codeText[j + 1] === '>') {
          j += 2
          selfClosed = true
          tagClosed = true
          break
        }

        // 属性值引号串：先完整消费引号串，因此引号内的 > 不会提前结束标签；遇裸换行截断防漏引号吞后续代码
        if (c === '"' || c === "'") {
          const q = c
          const s = j
          j++
          while (j < n && codeText[j] !== q && codeText[j] !== '\n' && codeText[j] !== '\r') j++
          if (j < n && codeText[j] === q) j++
          push(s, j, 'string')
          continue
        }

        if (/[A-Za-z_:]/.test(c)) {
          const s = j
          while (j < n && /[A-Za-z0-9_:.-]/.test(codeText[j])) j++
          push(s, j, 'special')
          continue
        }

        if (/[0-9]/.test(c)) {
          const s = j
          while (j < n && /[0-9]/.test(codeText[j])) j++
          push(s, j, 'number')
          continue
        }

        j++
      }

      // 6. 仅「开标签」（排除闭合标签 </script> / </style>，防误把闭合标签当开标签吞后续 HTML）
      //    且非自闭合、已闭合 > 时，<script> 内嵌正文交给 JS/TS 扫描器、<style> 内嵌正文交给 CSS 扫描器（F-65）
      if (
        cfg.hasEmbeddedScriptStyle &&
        !isClose &&
        tagClosed &&
        !selfClosed &&
        (tagName === 'script' || tagName === 'style')
      ) {
        const closeRe = new RegExp('</' + tagName + '(?=[\\s>])', 'gi')
        closeRe.lastIndex = j
        const match = closeRe.exec(codeText)
        const innerEnd = match ? match.index : n

        if (tagName === 'script' && innerEnd > j) {
          const innerText = codeText.slice(j, innerEnd)
          const openTagText = codeText.slice(nameStart, j)
          const scriptLang = /[\s]lang\s*=\s*["']?ts(?![A-Za-z])/.test(openTagText.toLowerCase())
            ? 'typescript'
            : 'javascript'
          const innerTokens = computeCLikeTokens(scriptLang, innerText)
          for (const tk of innerTokens) {
            push(j + tk.from, j + tk.to, tk.role)
          }
        } else if (tagName === 'style' && innerEnd > j) {
          // F-65：HTML / Vue 的 <style> 内嵌正文复用 CSS 扫描器；
          // F-58-2：开标签显式写 lang="scss" 或 lang="less" 时切对应变体（[\s]lang 前缀不误配 data-lang），其余仍走基础 CSS
          const innerText = codeText.slice(j, innerEnd)
          const openTagText = codeText.slice(nameStart, j).toLowerCase()
          const styleVariant: CssLikeVariant = /[\s]lang\s*=\s*["']?scss(?![A-Za-z])/.test(
            openTagText
          )
            ? 'scss'
            : /[\s]lang\s*=\s*["']?less(?![A-Za-z])/.test(openTagText)
              ? 'less'
              : 'css'
          const innerCssTokens = computeCssTokens(innerText, styleVariant)
          for (const tk of innerCssTokens) {
            push(j + tk.from, j + tk.to, tk.role)
          }
        }

        // 跳到闭合标签起点，下一轮循环把闭合标签 </script> / </style> 当作普通闭合标签只染标签名；
        // 若打字中未闭合（match 为 null），则安全停在当前代码块末尾 n（不会越出 CodeText）
        i = match ? match.index : n
        continue
      }

      i = j
      continue
    }

    // 非合法标签起始的 '<'（如 a < b、c < 3、孤立 '<'）：当普通文本跳过
    i++
  }

  // 防御性排序 + 去重叠（正常路径已严格按位置推进，不会重叠）
  out.sort((a, b) => a.from - b.from || a.to - b.to)
  const clean: MarkupTokenRange[] = []
  for (const item of out) {
    if (item.to <= item.from) continue
    const prev = clean[clean.length - 1]
    if (!prev || item.from >= prev.to) clean.push(item)
  }
  return clean
}
