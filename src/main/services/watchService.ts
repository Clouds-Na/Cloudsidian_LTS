// 业务层 · 外部文件事件判定与合并（纯 TS 核心逻辑不 import Electron，依赖注入便于 Node 单测）
import { isFile, readNoteText } from '../fs/vaultFs'
import { shouldIgnoreWatchPath, startWatcherOnDir } from '../fs/watcherFs'
import type { VaultWatcherHandle } from '../fs/watcherFs'
import type { ExternalVaultEvent } from '../../shared/vault'

export interface WatchClassifierDeps {
  isFile: (p: string) => Promise<boolean>
  /** 读取磁盘文本（已剥 BOM），用于跟自写内容快照精确比对 */
  readText: (p: string) => Promise<string>
  onEmit: (ev: ExternalVaultEvent) => void
  debounceMs?: number
  /** 自写记录防常驻的保留上限（默认 10 秒），只用于清理内存，绝不用作“窗口内一律忽略”的判断 */
  selfRecordTtlMs?: number
  now?: () => number
}

export interface WatchClassifier {
  /** 登记「我们刚写入了这段正文内容」（保存/新建空文件用） */
  markSelfContent: (fullPath: string, content: string) => void
  /** 登记「我们刚做了删除/移动/建目录等无正文操作」（content 记为 null） */
  markSelfWritten: (fullPath: string) => void
  pushRaw: (eventName: string, path: string) => void
  dispose: () => void
}

interface SelfRecord {
  content: string | null
  time: number
}

/**
 * 创建外部事件判定器（纯逻辑，可单测）：
 * 1. 防抖合并连续事件；
 * 2. 自写回声精确识别（不靠时间窗口猜）：只有磁盘当前文本【等于】我们刚写入的内容快照时才忽略；
 *    一旦磁盘内容 != 我们快照（哪怕刚写完 10ms 被外部改了），立即识别为外部真实修改，绝不吞掉；
 * 3. 磁盘 isFile 真实复查：存在但非自写快照 → note-changed；确实不存在且非自写删除 → note-removed（防原子保存假删除）；
 * 4. 有外部事件才发 tree-changed，纯自写回声完全静默。
 */
export function createWatchClassifier(deps: WatchClassifierDeps): WatchClassifier {
  const debounceMs = deps.debounceMs ?? 200
  const ttlMs = deps.selfRecordTtlMs ?? 10000
  const now = deps.now ?? (() => Date.now())

  const selfWrites = new Map<string, SelfRecord>()
  let fileBatch = new Map<string, string>()
  let dirBatch = new Map<string, string>()
  let timer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  function normKey(p: string): string {
    return p.toLowerCase()
  }

  function pruneSelfWrites(): void {
    const cutoff = now() - ttlMs
    for (const [k, rec] of selfWrites) {
      if (rec.time < cutoff) selfWrites.delete(k)
    }
  }

  async function classifyFile(p: string): Promise<ExternalVaultEvent | null> {
    pruneSelfWrites()
    const record = selfWrites.get(normKey(p))
    const exists = await deps.isFile(p)

    if (!exists) {
      // 磁盘已不存在：只有我们主动删除/移动（content === null 标记）的才算自写回声忽略；我们刚写过正文但现已被外部删则照实报删除
      if (record && record.content === null) return null
      return { type: 'note-removed', fullPath: p }
    }

    // 文件存在：若有正文快照，精确比对磁盘当前文本是否与我们的写入快照一致
    if (record && typeof record.content === 'string') {
      const diskText = await deps.readText(p).catch(() => null)
      // 内容一模一样：自写回声（或外部保存了完全一致的内容），屏幕无需刷新
      if (diskText !== null && diskText === record.content) {
        return null
      }
    }

    return { type: 'note-changed', fullPath: p }
  }

  async function flush(): Promise<void> {
    if (disposed) return
    timer = null
    const files = fileBatch
    const dirs = dirBatch
    fileBatch = new Map()
    dirBatch = new Map()

    pruneSelfWrites()

    const results = await Promise.all(Array.from(files.values()).map((p) => classifyFile(p)))
    if (disposed) return

    // 目录自写过滤：近期由软件自建的目录不发多余 tree-changed
    const hasExternalDirEvent = Array.from(dirs.keys()).some((k) => {
      const rec = selfWrites.get(k)
      return !(rec && rec.content === null)
    })

    const validEvents = results.filter((e): e is ExternalVaultEvent => e !== null)
    if (validEvents.length === 0 && !hasExternalDirEvent) {
      return // 全部是自写回声，静默不推
    }

    deps.onEmit({ type: 'tree-changed' })
    for (const ev of validEvents) {
      deps.onEmit(ev)
    }
  }

  return {
    pushRaw(eventName: string, path: string) {
      if (disposed || shouldIgnoreWatchPath(path)) return

      if (eventName === 'addDir' || eventName === 'unlinkDir') {
        dirBatch.set(normKey(path), path)
      } else if (eventName === 'add' || eventName === 'change' || eventName === 'unlink') {
        if (!path.toLowerCase().endsWith('.md')) return
        fileBatch.set(normKey(path), path)
      } else {
        return
      }

      pruneSelfWrites()
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        void flush()
      }, debounceMs)
    },

    markSelfContent(fullPath: string, content: string) {
      if (disposed) return
      selfWrites.set(normKey(fullPath), { content, time: now() })
      pruneSelfWrites()
    },

    markSelfWritten(fullPath: string) {
      if (disposed) return
      selfWrites.set(normKey(fullPath), { content: null, time: now() })
      pruneSelfWrites()
    },

    dispose() {
      disposed = true
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      fileBatch.clear()
      dirBatch.clear()
      selfWrites.clear()
    }
  }
}

// ---------- 运行态单例（供 noteService 自写登记与控制层启停调用） ----------
let activeClassifier: WatchClassifier | null = null
let activeWatcher: VaultWatcherHandle | null = null

/** 保存/新建文件写盘后登记正文快照（精确防回声） */
export function markSelfContentInWatcher(fullPath: string, content: string): void {
  activeClassifier?.markSelfContent(fullPath, content)
}

/** 删除/重命名/建目录等无正文操作前后登记（监听未开启时为安全 no-op） */
export function markSelfWrittenInWatcher(fullPath: string): void {
  activeClassifier?.markSelfWritten(fullPath)
}

export async function startWatchService(
  rootDir: string | null,
  onEmit: (ev: ExternalVaultEvent) => void
): Promise<void> {
  await stopWatchService()
  if (!rootDir) return

  const classifier = createWatchClassifier({
    isFile,
    readText: readNoteText,
    onEmit
  })
  activeClassifier = classifier
  activeWatcher = await startWatcherOnDir(rootDir, (eventName, path) => {
    classifier.pushRaw(eventName, path)
  })
}

export async function stopWatchService(): Promise<void> {
  activeClassifier?.dispose()
  activeClassifier = null
  const w = activeWatcher
  activeWatcher = null
  if (w) {
    await w.close().catch(() => undefined)
  }
}
