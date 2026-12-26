// 界面层 · Diff / Dockerfile / Nginx DevOps 与运维文本高亮纯规则（F-58-3 从需求之一）
// 三个独立纯函数：
// - Diff 逐行整段上色：+ 行浅豆绿、- 行暖橘（借现有 number/string 角色色值，不改色表），文件头蓝、@@ 块头亮青；
// - Dockerfile 只认每条语句首个物理行指令（反斜杠续行段不当新指令），变量与引号串区分；
// - Nginx 用语句起始状态区分指令名与参数值，值参数里的 http 不重复当指令。
// 零 Vue / DOM / Electron 依赖，仅 import 底层颜色角色类型，可在纯 Node 直接编译单测。

import type { CLikeTokenRole } from './clikeHighlightRules'

export interface DevopsTokenRange {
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
// Diff（标准统一 diff 格式）
// ============================================================================

/**
 * Diff 逐行扫描：
 * - 文件头 --- / +++ 与 diff --git / index 等元信息行染 keyword 蓝；
 * - @@ 范围块头行染 special 亮青；
 * - 单个 + 开头的新增行整行借 number 角色（浅豆绿 #b5cea8），- 开头的删除行整行借 string 角色（暖橘 #ce9178）；
 * - 上下文行（空格开头或空行）与 \ No newline 行保持默认浅色不染。
 */
export function computeDiffTokens(codeText: string): DevopsTokenRange[] {
  const out: DevopsTokenRange[] = []
  const n = codeText.length
  let ls = 0

  while (ls <= n) {
    let le = ls
    while (le < n && codeText[le] !== '\n' && codeText[le] !== '\r') le++
    const line = codeText.slice(ls, le)

    if (
      line.startsWith('diff --git') ||
      line.startsWith('index ') ||
      line.startsWith('new file mode') ||
      line.startsWith('deleted file mode') ||
      line.startsWith('+++') ||
      line.startsWith('---')
    ) {
      if (line.length > 0) out.push({ from: ls, to: le, role: 'keyword' })
    } else if (line.startsWith('@@')) {
      if (line.length > 0) out.push({ from: ls, to: le, role: 'special' })
    } else if (line.startsWith('+')) {
      out.push({ from: ls, to: le, role: 'number' })
    } else if (line.startsWith('-')) {
      out.push({ from: ls, to: le, role: 'string' })
    }

    if (le >= n) break
    ls = codeText[le] === '\r' && codeText[le + 1] === '\n' ? le + 2 : le + 1
  }

  return out
}

// ============================================================================
// Dockerfile
// ============================================================================

const DOCKER_INSTRUCTIONS = toSet(
  'from as run cmd entrypoint copy add workdir env arg expose volume user label onbuild stopsignal shell healthcheck maintainer'
)

/**
 * Dockerfile 词法扫描：
 * - 指令只染「每条语句首个物理行」的首词（支持缩进空格），大小写不敏感；遇反斜杠紧跟换行的续行连接符保持非指令行首状态，
 *   使续行里的 shell 命令不被误当 Dockerfile 指令；普通非续行换行恢复正常行首；
 * - 行首 # 注释绿（指令内联 # 不拆）；引号串（含 CMD JSON 数组里的引号串）暖橘；引号外 $VAR / ${VAR} 亮青；纯数字浅绿。
 */
export function computeDockerfileTokens(codeText: string): DevopsTokenRange[] {
  const out: DevopsTokenRange[] = []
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
    if (ch === '#' && atLineStart) {
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      atLineStart = false
      continue
    }
    if (
      ch === '\\' &&
      (codeText[i + 1] === '\n' || (codeText[i + 1] === '\r' && codeText[i + 2] === '\n'))
    ) {
      i += codeText[i + 1] === '\r' ? 3 : 2
      atLineStart = false
      continue
    }
    if (ch === '"' || ch === "'") {
      const q = ch
      const start = i
      i++
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') {
        if (q === '"' && codeText[i] === '\\') {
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
      atLineStart = false
      continue
    }
    if (ch === '$') {
      if (codeText[i + 1] === '{') {
        let p = i + 2
        while (p < n && codeText[p] !== '}' && codeText[p] !== '\n' && codeText[p] !== '\r') p++
        if (codeText[p] === '}') p++
        push(i, p, 'special')
        i = p
      } else if (isIdentStart(codeText[i + 1])) {
        let p = i + 2
        while (p < n && isIdentChar(codeText[p])) p++
        push(i, p, 'special')
        i = p
      } else {
        i++
      }
      atLineStart = false
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i
      while (i < n && /[A-Za-z0-9_]/.test(codeText[i])) i++
      const word = codeText.slice(start, i)
      if (
        atLineStart &&
        DOCKER_INSTRUCTIONS.has(word.toLowerCase()) &&
        (codeText[i] === undefined || /\s/.test(codeText[i]))
      ) {
        push(start, i, 'keyword')
      }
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

    atLineStart = false
    i++
  }

  return out
}

// ============================================================================
// Nginx
// ============================================================================

/**
 * Nginx 配置词法扫描：
 * - atStmtStart 只在初始、遇到 { / } / ; 时复位（不因换行盲目复位，防多行参数的第二行首词被误当指令）；
 * - 语句起始处的标识符词判为指令名染 keyword 蓝并置 false（指令值里的 http 等词不会重复染蓝）；
 * - 字符串、$变量、数字等任何参数词消费后同样置 atStmtStart = false；# 到行尾绿注释。
 */
export function computeNginxTokens(codeText: string): DevopsTokenRange[] {
  const out: DevopsTokenRange[] = []
  const n = codeText.length
  let i = 0
  let atStmtStart = true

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
    if (ch === '{') {
      atStmtStart = true
      i++
      continue
    }
    if (ch === '}' || ch === ';') {
      atStmtStart = true
      i++
      continue
    }
    if (ch === '"' || ch === "'") {
      const q = ch
      const start = i
      i++
      while (i < n && codeText[i] !== q && codeText[i] !== '\n' && codeText[i] !== '\r') {
        if (codeText[i] === '\\') i++
        i++
      }
      if (codeText[i] === q) i++
      push(start, i, 'string')
      atStmtStart = false
      continue
    }
    if (ch === '$') {
      if (codeText[i + 1] === '{') {
        let p = i + 2
        while (p < n && codeText[p] !== '}' && codeText[p] !== '\n') p++
        if (codeText[p] === '}') p++
        push(i, p, 'special')
        i = p
      } else if (isIdentStart(codeText[i + 1])) {
        let p = i + 2
        while (p < n && isIdentChar(codeText[p])) p++
        push(i, p, 'special')
        i = p
      } else {
        i++
      }
      atStmtStart = false
      continue
    }
    if (/[A-Za-z_]/.test(ch)) {
      const start = i
      while (i < n && /[A-Za-z0-9_]/.test(codeText[i])) i++
      if (atStmtStart) {
        push(start, i, 'keyword')
      }
      atStmtStart = false
      continue
    }
    if (/[0-9]/.test(ch)) {
      const start = i
      while (i < n && /[0-9]/.test(codeText[i])) i++
      push(start, i, 'number')
      atStmtStart = false
      continue
    }

    i++
  }

  return out
}
