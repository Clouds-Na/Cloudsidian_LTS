// 界面层 · SQL 代码块高亮纯规则（F-58-2 从需求之一）
// 词法要点：关键字/常量大小写不敏感；单引号串支持 '' 双写转义（兼容 \ 转义、跨行）整段暖橘；
// 双引号/反引号标识符亮青 special；-- 与块注释及 MySQL # 注释（保护 Postgres #>/#>> 运算符）。
// 零 Vue / DOM / Electron 依赖，可在纯 Node 直接编译单测。

import type { CLikeTokenRole } from './clikeHighlightRules'

export interface SqlTokenRange {
  from: number
  to: number
  role: CLikeTokenRole
}

function toUpperSet(words: string): ReadonlySet<string> {
  return new Set(
    words
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.toUpperCase())
  )
}

const SQL_KEYWORDS = toUpperSet(
  'select from where group by order having limit offset insert into values update set delete create alter drop table index view database schema join inner left right full outer cross natural on as and or not null in is exists between like ilike asc desc distinct union all intersect except case when then else end if coalesce cast primary key foreign references unique default check constraint auto_increment serial int integer bigint smallint varchar char text boolean bool date timestamp datetime decimal numeric float double real unsigned begin commit rollback transaction grant revoke truncate explain with recursive temporary count sum avg min max count_if json_extract array_agg string_agg first_value row_number over partition current_date current_timestamp now'
)
const SQL_CONSTANTS = toUpperSet('NULL TRUE FALSE')

/**
 * SQL 词法扫描：
 * - 注释：-- 到行尾、块注释、MySQL # 注释（须行首或前为空白且后非 >）；
 * - 字符串：单引号 '...'（'' 不闭合、\ 跳下一字符，允许跨行）整段 string；
 * - 标识符：双引号 "..." 与反引号 `...`（支持 "" / `` 双写）染 special；
 * - 关键字与常量用 toUpperCase 查表实现大小写不敏感，数字整段 number。
 */
export function computeSqlTokens(codeText: string): SqlTokenRange[] {
  const out: SqlTokenRange[] = []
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
      const start = i
      while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
      push(start, i, 'comment')
      continue
    }
    if (ch === '/' && codeText[i + 1] === '*') {
      const start = i
      const end = codeText.indexOf('*/', i + 2)
      i = end === -1 ? n : end + 2
      push(start, i, 'comment')
      continue
    }
    if (ch === '#') {
      const prev = codeText[i - 1] || ''
      if (
        (prev === '' || prev === '\n' || prev === '\r' || prev === ' ' || prev === '\t') &&
        codeText[i + 1] !== '>'
      ) {
        const start = i
        while (i < n && codeText[i] !== '\n' && codeText[i] !== '\r') i++
        push(start, i, 'comment')
        continue
      }
    }

    if (ch === "'") {
      const start = i
      i++
      while (i < n) {
        if (codeText[i] === '\\') {
          i += i + 1 < n ? 2 : 1
          continue
        }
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

    if (ch === '"' || ch === '`') {
      const q = ch
      const start = i
      i++
      while (i < n) {
        if (codeText[i] === '\\' && q === '`') {
          i += 2
          continue
        }
        if (codeText[i] === q) {
          if (codeText[i + 1] === q) {
            i += 2
            continue
          }
          i++
          break
        }
        if (codeText[i] === '\n' || codeText[i] === '\r') break
        i++
      }
      push(start, i, 'special')
      continue
    }

    if (/[A-Za-z_]/.test(ch)) {
      const start = i
      while (i < n && /[A-Za-z0-9_$]/.test(codeText[i])) i++
      const word = codeText.slice(start, i).toUpperCase()
      if (SQL_CONSTANTS.has(word)) push(start, i, 'constant')
      else if (SQL_KEYWORDS.has(word)) push(start, i, 'keyword')
      continue
    }

    if (/[0-9]/.test(ch)) {
      const start = i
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
