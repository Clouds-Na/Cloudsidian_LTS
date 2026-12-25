// 业务层 · 全局正文搜索服务（F-09）：纯 TS 不 import Electron、不直接调 fs
import { relative, sep } from 'path'
import type { VaultNode } from '../../shared/vault'
import type { SearchFileGroup, SearchInVaultResult } from '../../shared/search'
import {
  SEARCH_BATCH_SIZE,
  SEARCH_MAX_FILE_BYTES,
  SEARCH_MAX_MATCHES,
  SEARCH_MAX_QUERY_LENGTH,
  SEARCH_PER_FILE_MAX,
  capSearchResult,
  createEmptySearchResult,
  isFileNameMatched,
  searchContentInText
} from '../../shared/search'
import { getFileSizeBytes, readNoteText, readVaultTree } from '../fs/vaultFs'
import { getCurrentRootPath } from './vaultService'

interface FileEntry {
  fullPath: string
  name: string
  relativeDir: string
}

function collectMarkdownFiles(nodes: VaultNode[], rootPath: string, out: FileEntry[]): void {
  for (const n of nodes) {
    if (n.isDirectory) {
      if (n.children && n.children.length > 0) collectMarkdownFiles(n.children, rootPath, out)
      continue
    }
    if (!n.name.toLowerCase().endsWith('.md')) continue
    const rel = relative(rootPath, n.fullPath)
    const idx = rel.lastIndexOf(sep)
    const dir = idx >= 0 ? rel.slice(0, idx).split(sep).join('/') : ''
    out.push({ fullPath: n.fullPath, name: n.name, relativeDir: dir })
  }
}

interface OneFileScanOutcome {
  group: SearchFileGroup | null
  skippedLarge: boolean
  scanned: boolean
}

async function scanOneFile(
  entry: FileEntry,
  query: string,
  caseSensitive: boolean
): Promise<OneFileScanOutcome> {
  try {
    const size = await getFileSizeBytes(entry.fullPath)
    // 文件在搜索过程中被外部删除时 size 为 null，安静跳过即可
    if (size === null) return { group: null, skippedLarge: false, scanned: false }
    if (size > SEARCH_MAX_FILE_BYTES) return { group: null, skippedLarge: true, scanned: false }

    const text = await readNoteText(entry.fullPath)
    const out = searchContentInText(text, query, {
      caseSensitive,
      maxMatches: SEARCH_PER_FILE_MAX
    })
    const nameMatched = isFileNameMatched(entry.name, query, caseSensitive)
    if (out.matches.length === 0 && !nameMatched) {
      return { group: null, skippedLarge: false, scanned: true }
    }
    return {
      group: {
        fullPath: entry.fullPath,
        name: entry.name,
        relativeDir: entry.relativeDir,
        nameMatched,
        matches: out.matches,
        truncatedInFile: out.truncated
      },
      skippedLarge: false,
      scanned: true
    }
  } catch {
    // 单文件读取异常（被占用/权限变化等）不影响整次搜索
    return { group: null, skippedLarge: false, scanned: false }
  }
}

/** 在当前打开仓库中执行全局正文与文件名搜索（分批并发、大小与数量上限保护） */
export async function searchInCurrentVault(
  rawQuery: unknown,
  caseSensitiveInput: unknown
): Promise<SearchInVaultResult> {
  if (typeof rawQuery !== 'string') throw new Error('搜索关键词必须是字符串')
  if (caseSensitiveInput !== undefined && typeof caseSensitiveInput !== 'boolean') {
    throw new Error('区分大小写参数必须是布尔值')
  }
  const query = rawQuery.trim().slice(0, SEARCH_MAX_QUERY_LENGTH)
  const caseSensitive = Boolean(caseSensitiveInput)
  if (!query) return createEmptySearchResult('', caseSensitive)

  const rootPath = getCurrentRootPath()
  if (!rootPath) return createEmptySearchResult(query, caseSensitive)

  const tree = await readVaultTree(rootPath)
  const entries: FileEntry[] = []
  collectMarkdownFiles(tree, rootPath, entries)

  const groups: SearchFileGroup[] = []
  let skippedLargeFiles = 0
  let scannedFiles = 0
  let collectedMatches = 0
  let limitReached = false

  for (let i = 0; i < entries.length; i += SEARCH_BATCH_SIZE) {
    if (limitReached) break
    // 若已收集数接近上限，缩小本批处理量避免无谓读取
    const slice = entries.slice(i, i + SEARCH_BATCH_SIZE)
    const outcomes = await Promise.all(
      slice.map((entry) => scanOneFile(entry, query, caseSensitive))
    )

    for (const outcome of outcomes) {
      if (outcome.skippedLarge) skippedLargeFiles++
      if (outcome.scanned) scannedFiles++
      if (!outcome.group) continue
      if (groups.length >= 100 || collectedMatches >= SEARCH_MAX_MATCHES) {
        limitReached = true
        break
      }
      groups.push(outcome.group)
      collectedMatches += outcome.group.matches.length
    }
  }

  // 文件名命中的组排前面（Array.prototype.sort 在现代 JS 中稳定，不打乱同类相对顺序）
  const sortedGroups = [...groups].sort((a, b) => {
    if (a.nameMatched !== b.nameMatched) return a.nameMatched ? -1 : 1
    return 0
  })

  return capSearchResult({
    query,
    caseSensitive,
    groups: sortedGroups,
    totalMatches: collectedMatches,
    totalFiles: sortedGroups.length,
    truncated: limitReached,
    skippedLargeFiles,
    scannedFiles
  })
}
