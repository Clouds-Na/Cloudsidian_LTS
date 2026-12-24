// 界面层 · 快速找文件的纯过滤与排序逻辑（不 import Vue，可在纯 Node 中单测）
import type { VaultNode } from '../../shared/vault'

export interface FlatNoteItem {
  fullPath: string
  name: string
  /** 相对仓库根目录的路径（统一 '/' 分隔），用于界面展示与路径匹配 */
  relativePath: string
}

/** 递归拍平文件树，仅收集 .md 文件 */
export function collectMarkdownFiles(
  nodes: readonly VaultNode[],
  rootPath: string | null
): FlatNoteItem[] {
  const result: FlatNoteItem[] = []

  function walk(list: readonly VaultNode[]): void {
    for (const node of list) {
      if (node.isDirectory) {
        if (node.children) walk(node.children)
        continue
      }
      if (!node.name.toLowerCase().endsWith('.md')) continue

      let rel = node.name
      if (rootPath && node.fullPath.startsWith(rootPath)) {
        rel = node.fullPath
          .slice(rootPath.length)
          .replace(/^[\\/]+/, '')
          .replace(/\\/g, '/')
      }
      result.push({ fullPath: node.fullPath, name: node.name, relativePath: rel || node.name })
    }
  }

  walk(nodes)
  result.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  return result
}

function scoreKeywordForItem(item: FlatNoteItem, keyword: string): number {
  const nameLower = item.name.toLowerCase()
  const stemLower = nameLower.replace(/\.md$/, '')
  const relLower = item.relativePath.toLowerCase()

  if (stemLower === keyword || nameLower === keyword) return 1000
  if (stemLower.startsWith(keyword)) return 300
  if (nameLower.includes(keyword)) return 150
  if (relLower.includes(keyword)) return 50
  return 0
}

/**
 * 按查询关键词过滤并排序笔记列表（返回新数组，不修改入参）。
 * 规则：查询按空格分词，所有词都必须命中（文件名或相对路径）；按相关度分数降序，同分相对路径短的靠前。
 */
export function rankMarkdownFiles(files: readonly FlatNoteItem[], query: string): FlatNoteItem[] {
  const keywords = query.trim().toLowerCase().split(/\s+/).filter(Boolean)

  if (keywords.length === 0) return files.slice()

  const scored: Array<{ item: FlatNoteItem; score: number }> = []
  for (const item of files) {
    let total = 0
    let allHit = true
    for (const kw of keywords) {
      const s = scoreKeywordForItem(item, kw)
      if (s <= 0) {
        allHit = false
        break
      }
      total += s
    }
    if (allHit) scored.push({ item, score: total })
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (a.item.relativePath.length !== b.item.relativePath.length) {
      return a.item.relativePath.length - b.item.relativePath.length
    }
    return a.item.name.localeCompare(b.item.name, 'zh-CN')
  })

  return scored.map((s) => s.item)
}
