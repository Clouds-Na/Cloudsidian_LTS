// 共享契约层 · 全局正文搜索类型、常量与纯匹配规则（F-09）
// 纯 TS 零运行时依赖：主进程搜磁盘、前端合并内存脏草稿共用同一份 searchContentInText，保证偏移与片段算法一致

export const SEARCH_MAX_FILES = 100
export const SEARCH_MAX_MATCHES = 300
export const SEARCH_PER_FILE_MAX = 50
export const SEARCH_BATCH_SIZE = 16
export const SEARCH_MAX_FILE_BYTES = 2 * 1024 * 1024
export const SEARCH_MAX_QUERY_LENGTH = 200
export const SEARCH_SNIPPET_RADIUS = 20

/** 单个正文命中片段（纯文本分段，前端用文本插值渲染高亮，严禁 v-html） */
export interface ContentMatchItem {
  /** 在整篇文档中的绝对起始字符偏移（含换行符，可直接作为 CM 选区 anchor/from） */
  absFrom: number
  /** 在整篇文档中的绝对结束字符偏移（可直接作为 CM 选区 head/to） */
  absTo: number
  /** 1-based 行号 */
  lineNumber: number
  /** 0-based 行内字符列偏移 */
  columnFrom: number
  /** 片段开头前是否还有未截入文本（界面显示前省略号 …） */
  ellipsisBefore: boolean
  /** 片段结尾后是否还有未截入文本（界面显示后省略号 …） */
  ellipsisAfter: boolean
  /** 片段分段序列：按顺序拼接即完整片段文本；hit=true 段由界面加高亮样式 */
  segments: Array<{ text: string; hit: boolean }>
  /** 在该文件内唯一的键（基于绝对起始偏移） */
  key: string
}

export interface SearchContentOptions {
  caseSensitive?: boolean
  snippetRadius?: number
  maxMatches?: number
}

export interface SearchContentOutput {
  matches: ContentMatchItem[]
  /** 当前文件实际匹配总数（可能大于 matches.length，当触发 maxMatches 截断时） */
  totalFound: number
  truncated: boolean
}

export interface SearchFileGroup {
  fullPath: string
  name: string
  /** 相对仓库根目录的目录路径（根目录下为空串），用 / 分隔显示 */
  relativeDir: string
  /** 文件名本身是否包含关键词 */
  nameMatched: boolean
  matches: ContentMatchItem[]
  truncatedInFile: boolean
}

export interface SearchInVaultResult {
  query: string
  caseSensitive: boolean
  groups: SearchFileGroup[]
  /** 已收录进 groups 的正文片段总数 */
  totalMatches: number
  /** 分组总数（含仅文件名命中的组） */
  totalFiles: number
  /** 是否因全局结果上限发生截断 */
  truncated: boolean
  /** 因超过单文件大小上限跳过的文件数 */
  skippedLargeFiles: number
  /** 实际扫描过的 .md 文件数 */
  scannedFiles: number
}

export function createEmptySearchResult(query = '', caseSensitive = false): SearchInVaultResult {
  return {
    query,
    caseSensitive,
    groups: [],
    totalMatches: 0,
    totalFiles: 0,
    truncated: false,
    skippedLargeFiles: 0,
    scannedFiles: 0
  }
}

/** 统一全局上限裁剪：文件组按传入顺序保留，超出部分裁掉；片段总数严格不超过 maxMatches */
export function capSearchResult(result: SearchInVaultResult): SearchInVaultResult {
  const groups: SearchFileGroup[] = []
  let totalMatches = 0
  let truncated = result.truncated

  for (const g of result.groups) {
    if (groups.length >= SEARCH_MAX_FILES || totalMatches >= SEARCH_MAX_MATCHES) {
      // 若后续还有组或剩余片段，标记截断
      truncated = true
      break
    }
    const remaining = SEARCH_MAX_MATCHES - totalMatches
    if (g.matches.length > remaining) {
      truncated = true
      groups.push({ ...g, matches: g.matches.slice(0, remaining) })
      totalMatches += remaining
    } else {
      groups.push({ ...g })
      totalMatches += g.matches.length
    }
  }

  return { ...result, groups, totalMatches, totalFiles: groups.length, truncated }
}

/** 判断文件名是否包含查询串（区分大小写开关） */
export function isFileNameMatched(name: string, query: string, caseSensitive: boolean): boolean {
  const q = query.trim()
  if (!q) return false
  return caseSensitive ? name.includes(q) : name.toLowerCase().includes(q.toLowerCase())
}

/** 在单行内查找所有非重叠匹配列位置 */
function findMatchesInLine(line: string, query: string, caseSensitive: boolean): number[] {
  const positions: number[] = []
  if (!query) return positions
  const hay = caseSensitive ? line : line.toLowerCase()
  const needle = caseSensitive ? query : query.toLowerCase()
  const step = needle.length
  let from = 0
  while (from <= hay.length - step) {
    const idx = hay.indexOf(needle, from)
    if (idx === -1) break
    positions.push(idx)
    from = idx + step
  }
  return positions
}

/** 用窗口内所有匹配区间切出纯文本分段（窗口外的部分用 ellipsis 布尔标记，不拼 HTML） */
function buildSegments(
  line: string,
  winStart: number,
  winEnd: number,
  matchColumns: number[],
  queryLength: number
): Array<{ text: string; hit: boolean }> {
  const segments: Array<{ text: string; hit: boolean }> = []
  const pushText = (text: string, hit: boolean): void => {
    if (!text) return
    const last = segments[segments.length - 1]
    if (last && last.hit === hit) last.text += text
    else segments.push({ text, hit })
  }

  let cur = winStart
  for (const col of matchColumns) {
    if (col + queryLength <= winStart || col >= winEnd) continue
    const s = Math.max(cur, winStart, col)
    const e = Math.min(winEnd, col + queryLength)
    if (s > cur) pushText(line.slice(cur, s), false)
    if (e > s) pushText(line.slice(s, e), true)
    cur = Math.max(cur, e)
  }
  if (cur < winEnd) pushText(line.slice(cur, winEnd), false)
  return segments
}

/**
 * 在单篇文本中搜索正文关键词（前后端共用纯函数）：
 * 返回每个匹配一条片段记录，含精确绝对偏移 absFrom/absTo 与高亮分段 segments。
 */
export function searchContentInText(
  text: string,
  rawQuery: string,
  options: SearchContentOptions = {}
): SearchContentOutput {
  const query = rawQuery.trim().slice(0, SEARCH_MAX_QUERY_LENGTH)
  const caseSensitive = Boolean(options.caseSensitive)
  const radius =
    typeof options.snippetRadius === 'number' && options.snippetRadius >= 0
      ? Math.floor(options.snippetRadius)
      : SEARCH_SNIPPET_RADIUS
  const maxMatches =
    typeof options.maxMatches === 'number' && options.maxMatches > 0
      ? Math.floor(options.maxMatches)
      : SEARCH_PER_FILE_MAX

  const matches: ContentMatchItem[] = []
  let totalFound = 0
  if (!query) return { matches, totalFound: 0, truncated: false }

  const needleLower = caseSensitive ? query : query.toLowerCase()
  let lineStart = 0
  let lineNumber = 1
  const textLen = text.length

  while (lineStart <= textLen) {
    let nl = text.indexOf('\n', lineStart)
    if (nl === -1) nl = textLen
    let lineEnd = nl
    if (lineEnd > lineStart && text.charCodeAt(lineEnd - 1) === 13) lineEnd-- // 剥掉 CRLF 的 \r 仅用于显示
    const line = text.slice(lineStart, lineEnd)
    // 匹配基于原始有效行（不含 \r），absFrom = lineStart + col 天然正确
    const columns =
      line.toLowerCase().indexOf(needleLower) === -1
        ? []
        : findMatchesInLine(line, query, caseSensitive)

    if (columns.length > 0) {
      // 一次统计全部匹配数（用于 totalFound 准确展示）
      totalFound += columns.length
      if (matches.length < maxMatches) {
        for (const col of columns) {
          if (matches.length >= maxMatches) break
          const winStart = Math.max(0, col - radius)
          const winEnd = Math.min(line.length, col + query.length + radius)
          matches.push({
            absFrom: lineStart + col,
            absTo: lineStart + col + query.length,
            lineNumber,
            columnFrom: col,
            ellipsisBefore: winStart > 0,
            ellipsisAfter: winEnd < line.length,
            segments: buildSegments(line, winStart, winEnd, columns, query.length),
            key: `${lineNumber}:${col}:${lineStart + col}`
          })
        }
      }
    }

    if (nl >= textLen) break
    lineStart = nl + 1
    lineNumber++
  }

  return { matches, totalFound, truncated: totalFound > matches.length }
}

/**
 * 将前端未保存草稿（脏标签）合并进磁盘搜索结果（纯函数，不修改传入对象）：
 * - 脏标签正文有匹配 → 替换/新增该文件分组；
 * - 磁盘原本有正文匹配但草稿里已经删掉、且文件名也不匹配 → 移除该组；
 * - 文件名匹配始终保留。
 */
export function mergeDraftOverridesIntoResult(
  diskResult: SearchInVaultResult,
  overrides: Array<{ fullPath: string; content: string; name: string }>,
  query: string,
  caseSensitive: boolean
): SearchInVaultResult {
  const q = query.trim()
  if (!q) return createEmptySearchResult('', caseSensitive)

  const overrideMap = new Map<string, { fullPath: string; content: string; name: string }>()
  for (const o of overrides) {
    overrideMap.set(processPathKey(o.fullPath), o)
  }

  const nextGroups: SearchFileGroup[] = []
  const seen = new Set<string>()

  // 先按原磁盘顺序更新或移除
  for (const g of diskResult.groups) {
    const pk = processPathKey(g.fullPath)
    const ov = overrideMap.get(pk)
    seen.add(pk)
    if (!ov) {
      nextGroups.push({ ...g, matches: [...g.matches] })
      continue
    }
    const nameMatched = isFileNameMatched(g.name, q, caseSensitive)
    const out = searchContentInText(ov.content, q, {
      caseSensitive,
      maxMatches: SEARCH_PER_FILE_MAX
    })
    if (out.matches.length === 0 && !nameMatched) continue
    nextGroups.push({
      fullPath: g.fullPath,
      name: g.name,
      relativeDir: g.relativeDir,
      nameMatched,
      matches: out.matches,
      truncatedInFile: out.truncated
    })
  }

  // 再补磁盘结果里原本没有、但内存草稿新增命中的文件组
  const extraGroups: SearchFileGroup[] = []
  for (const ov of overrideMap.values()) {
    const pk = processPathKey(ov.fullPath)
    if (seen.has(pk)) continue
    const nameMatched = isFileNameMatched(ov.name, q, caseSensitive)
    const out = searchContentInText(ov.content, q, {
      caseSensitive,
      maxMatches: SEARCH_PER_FILE_MAX
    })
    if (out.matches.length === 0 && !nameMatched) continue
    // 计算相对目录：优先截取磁盘根路径（若可用），否则仅取所在目录名
    const dirPart = getRelativeDirFromDisk(diskResult, ov.fullPath)
    extraGroups.push({
      fullPath: ov.fullPath,
      name: ov.name,
      relativeDir: dirPart,
      nameMatched,
      matches: out.matches,
      truncatedInFile: out.truncated
    })
  }

  // 文件名命中的组排在前面（稳定排序）
  const combined = [...extraGroups, ...nextGroups].sort((a, b) => {
    if (a.nameMatched !== b.nameMatched) return a.nameMatched ? -1 : 1
    return 0
  })

  return capSearchResult({
    ...diskResult,
    query: q,
    caseSensitive,
    groups: combined
  })
}

function processPathKey(p: string): string {
  return p.replace(/\//g, '\\').toLowerCase()
}

function getRelativeDirFromDisk(diskResult: SearchInVaultResult, fullPath: string): string {
  // 若磁盘结果里有同目录的兄弟分组，直接复用它的 relativeDir
  const idx = fullPath.lastIndexOf('\\')
  const idx2 = fullPath.lastIndexOf('/')
  const cut = Math.max(idx, idx2)
  const parent = cut >= 0 ? fullPath.slice(0, cut).toLowerCase() : ''
  for (const g of diskResult.groups) {
    const gi = Math.max(g.fullPath.lastIndexOf('\\'), g.fullPath.lastIndexOf('/'))
    const gParent = gi >= 0 ? g.fullPath.slice(0, gi).toLowerCase() : ''
    if (parent && parent === gParent) return g.relativeDir
  }
  return ''
}
