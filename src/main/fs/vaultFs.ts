// 文件数据层：唯一在本模块内直接使用 fs/promises 的地方
import { promises as fs, constants as fsConstants } from 'fs'
import { dirname, join } from 'path'
import type { VaultNode } from '../../shared/vault'
import type { AppSettings } from '../../shared/settings'

/**
 * 递归读取目录树（只读）。
 * 规则：跳过 . 开头的隐藏项；跳过符号链接防死循环；单个目录无权限时跳过不崩溃。
 */
export async function readVaultTree(rootDir: string): Promise<VaultNode[]> {
  return walkDirectory(rootDir)
}

async function walkDirectory(dir: string): Promise<VaultNode[]> {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch (error) {
    console.warn(`[vaultFs] 无法读取目录，已跳过: ${dir}`, error)
    return []
  }

  const nodes: VaultNode[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue

    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      const children = await walkDirectory(fullPath)
      nodes.push({ name: entry.name, fullPath, isDirectory: true, children })
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
      nodes.push({ name: entry.name, fullPath, isDirectory: false })
    }
  }

  return nodes.sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1
    return a.name.localeCompare(b.name, 'zh-CN')
  })
}

export async function isDirectory(targetPath: string): Promise<boolean> {
  try {
    return (await fs.stat(targetPath)).isDirectory()
  } catch {
    return false
  }
}

export async function isFile(targetPath: string): Promise<boolean> {
  try {
    return (await fs.stat(targetPath)).isFile()
  } catch {
    return false
  }
}

/** 获取文件字节大小（供全局正文搜索跳过超大文件；文件不存在或不可读时返回 null） */
export async function getFileSizeBytes(targetPath: string): Promise<number | null> {
  try {
    const st = await fs.stat(targetPath)
    if (!st.isFile()) return null
    return st.size
  } catch {
    return null
  }
}

export async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath)
    return true
  } catch {
    return false
  }
}

/** 读取文本正文并剥掉 UTF-8 BOM（首字符编码 0xFEFF） */
export async function readNoteText(fullPath: string): Promise<string> {
  const raw = await fs.readFile(fullPath, 'utf-8')
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
}

let tmpSeq = 0

function createTmpPath(fullPath: string): string {
  tmpSeq += 1
  return `${fullPath}.${process.pid}.${Date.now()}.${tmpSeq}.tmp`
}

const RENAME_RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES'])

/**
 * Windows 下杀毒实时扫描/索引器会短暂锁住目标文件，导致 rename 偶发 EPERM/EBUSY/EACCES。
 * 做短退避重试（最多约 310ms）；重试期间若目标已被删除则立即中止，防"复活"。
 */
async function renameWithRetry(tmpPath: string, fullPath: string, maxAttempts = 6): Promise<void> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await fs.rename(tmpPath, fullPath)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''
      if (!RENAME_RETRY_CODES.has(code) || attempt === maxAttempts) throw error
      await new Promise((resolve) => setTimeout(resolve, 10 * 2 ** (attempt - 1)))
      if (!(await pathExists(fullPath))) {
        throw new Error('目标笔记已不存在，已取消写入', { cause: error })
      }
    }
  }
}

/**
 * 原子写入笔记正文：先写同目录唯一临时文件，再带重试 rename 覆盖。
 * 刻意【不自动创建父目录】：若父目录已被删除，写临时文件直接失败，防已删除笔记被"复活"。
 */
export async function writeNoteAtomic(fullPath: string, content: string): Promise<void> {
  const tmpPath = createTmpPath(fullPath)
  try {
    await fs.writeFile(tmpPath, content, 'utf-8')
    // rename 前再确认一次目标文件仍存在，防删除过程中并发写把文件重建出来
    if (!(await pathExists(fullPath))) {
      throw new Error('目标笔记已不存在，已取消写入')
    }
    await renameWithRetry(tmpPath, fullPath)
  } catch (error) {
    await fs.unlink(tmpPath).catch(() => undefined)
    throw error
  }
}

/** 新建文件：flag 'wx' 表示若已存在则直接失败，绝不覆盖旧文件 */
export async function createNewFile(dirPath: string, fileName: string): Promise<string> {
  const target = join(dirPath, fileName)
  await fs.writeFile(target, '', { encoding: 'utf-8', flag: 'wx' })
  return target
}

/** 新建文件夹：不递归创建，已存在则报错 */
export async function createNewFolder(dirPath: string, folderName: string): Promise<string> {
  const target = join(dirPath, folderName)
  await fs.mkdir(target)
  return target
}

export async function renamePath(oldPath: string, newPath: string): Promise<void> {
  await fs.rename(oldPath, newPath)
}

/** 字节级独占复制文件：COPYFILE_EXCL 保证绝不覆盖已存在目标，原编码与二进制字节原封不动 */
export async function copyFileExclusive(srcPath: string, destPath: string): Promise<void> {
  await fs.copyFile(srcPath, destPath, fsConstants.COPYFILE_EXCL)
}

export interface AppStateFile {
  lastVaultPath?: string | null
  lastNotePath?: string | null
  /** 左侧栏宽度（像素，用户拖拽松手时持久化） */
  sidebarWidth?: number
  /** 左侧栏是否收起（F-79，布尔） */
  sidebarCollapsed?: boolean
  /** 应用设置（独立子对象存储，合并写不触碰兄弟顶层字段） */
  settings?: Partial<AppSettings>
  /** 窗口普通状态安全位置与尺寸 + 最大化标记（F-37，独立字段合并写） */
  windowBounds?: WindowBoundsState
}

export interface WindowBoundsState {
  x: number
  y: number
  width: number
  height: number
  isMaximized: boolean
}

/** 读取全局状态 JSON（自动剥 BOM；文件不存在或损坏时安全回退空对象） */
export async function readAppState(stateFilePath: string): Promise<AppStateFile> {
  try {
    const raw = await fs.readFile(stateFilePath, 'utf-8')
    const cleanRaw = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw
    const parsed = JSON.parse(cleanRaw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as AppStateFile
    }
    return {}
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn('[vaultFs] 读取全局状态配置失败，回退为默认空状态:', error)
    }
    return {}
  }
}

// 串行写队列（与 clipboardFs 同模式）：保证「读旧 JSON → 合并 → 原子写」严格一个接一个执行，
// 防止并发保存设置、lastNotePath、sidebarWidth 时两次同时读到旧 JSON 后写者覆盖先写者字段。
let appStateQueue: Promise<unknown> = Promise.resolve()

/**
 * 合并式更新全局配置字段：串行执行读旧 → 合并 patch → 原子写入。
 * 若传入 patch.settings 子对象，则与磁盘现有 settings 再做一层浅合并，绝不丢掉未传的兄弟设置项。
 */
export function updateAppState(stateFilePath: string, patch: Partial<AppStateFile>): Promise<void> {
  const run = (): Promise<void> => doUpdateAppState(stateFilePath, patch)
  const next = appStateQueue.then(run, run)
  appStateQueue = next.catch(() => undefined)
  return next
}

async function doUpdateAppState(
  stateFilePath: string,
  patch: Partial<AppStateFile>
): Promise<void> {
  const current = await readAppState(stateFilePath)
  const next: AppStateFile = { ...current, ...patch }
  if (patch.settings) {
    next.settings = { ...current.settings, ...patch.settings }
  }
  await fs.mkdir(dirname(stateFilePath), { recursive: true })
  const tmpPath = createTmpPath(stateFilePath)
  try {
    await fs.writeFile(tmpPath, JSON.stringify(next, null, 2), 'utf-8')
    await renameWithRetry(tmpPath, stateFilePath)
  } catch (error) {
    await fs.unlink(tmpPath).catch(() => undefined)
    throw error
  }
}
