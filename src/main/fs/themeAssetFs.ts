// 文件层 · 外观主题与片段文件读写（F-60）：唯一使用 fs/promises 的一层，不 import Electron
import { constants as fsConstants } from 'node:fs'
import { copyFile, mkdir, readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

export async function ensureDir(dirPath: string): Promise<void> {
  await mkdir(dirPath, { recursive: true })
}

/** 列出目录顶层普通文件（自动建目录；跳过子目录与符号链接，避免越界跟随） */
export async function listTopLevelFileNames(dirPath: string): Promise<string[]> {
  await ensureDir(dirPath)
  const entries = await readdir(dirPath, { withFileTypes: true })
  return entries.filter((e) => e.isFile() && !e.isSymbolicLink()).map((e) => e.name)
}

/** 先 stat 校验字节大小上限，超限立即抛错不读入内存，通过后再读 UTF-8 文本 */
export async function readUtf8FileWithLimit(fullPath: string, maxBytes: number): Promise<string> {
  const st = await stat(fullPath)
  if (!st.isFile()) throw new Error('目标不是普通文件')
  if (st.size > maxBytes) {
    throw new Error(`文件超过大小上限（${Math.round(maxBytes / 1024)}KB）`)
  }
  return readFile(fullPath, 'utf8')
}

/** OS 级排他复制（COPYFILE_EXCL）：目标已存在时抛 EEXIST，绝不覆盖已有文件 */
export async function copyFileExclusiveNoOverwrite(src: string, dst: string): Promise<void> {
  await copyFile(src, dst, fsConstants.COPYFILE_EXCL)
}

export async function pathIsFile(fullPath: string): Promise<boolean> {
  try {
    const st = await stat(join(fullPath))
    return st.isFile()
  } catch {
    return false
  }
}
