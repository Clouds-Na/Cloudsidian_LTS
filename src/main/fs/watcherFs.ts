// 文件数据层 · 外部文件监听哨兵封装（只包装 chokidar 收集原始事件，不做业务判定、不 import Electron）
import { watch } from 'chokidar'
import type { FSWatcher } from 'chokidar'

export interface VaultWatcherHandle {
  close: () => Promise<void>
}

/** 字符串级忽略规则：隐藏目录/文件（.git 等）、node_modules、临时文件 .tmp */
export function shouldIgnoreWatchPath(p: string): boolean {
  const normalized = p.replace(/\\/g, '/')
  if (normalized.endsWith('.tmp')) return true
  const segments = normalized.split('/')
  for (const seg of segments) {
    if (!seg) continue
    // 跳过盘符段如 D:
    if (/^[a-zA-Z]:$/.test(seg)) continue
    if (seg.startsWith('.')) return true
    if (seg === 'node_modules') return true
  }
  return false
}

export function startWatcherOnDir(
  dirPath: string,
  onRawEvent: (eventName: string, path: string) => void
): Promise<VaultWatcherHandle> {
  return new Promise((resolve) => {
    const watcher: FSWatcher = watch(dirPath, {
      ignoreInitial: true,
      ignorePermissionErrors: true,
      ignored: (p: string) => shouldIgnoreWatchPath(p)
    })

    watcher.on('all', (eventName: string, path: string) => {
      onRawEvent(eventName, path)
    })

    // ready 后再返回 handle，保证调用方拿到 watcher 时监听已就绪
    watcher.on('ready', () => {
      resolve({ close: () => watcher.close() })
    })

    watcher.on('error', (err: unknown) => {
      console.warn('[watcherFs] 文件监听异常:', err)
    })
  })
}
