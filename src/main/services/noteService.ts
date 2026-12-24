// 业务层（纯 TS，不 import Electron、不直接调 fs）：文件名规则、路径边界、读写与增删改流程编排
import { dirname, join, resolve, sep } from 'path'
import type { NoteContentResult, SaveNoteResult } from '../../shared/vault'
import {
  createNewFile,
  createNewFolder,
  isDirectory,
  isFile,
  pathExists,
  readNoteText,
  renamePath,
  writeNoteAtomic
} from '../fs/vaultFs'
import { getCurrentRootPath, getCurrentVaultState } from './vaultService'

// Windows 保留设备名（不区分大小写，不带扩展名匹配）
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/** 纯字符串校验：名称是否合法，并返回规范化后的名称（笔记自动补 .md） */
export function normalizeEntryName(rawName: string, isFolder: boolean): string {
  if (typeof rawName !== 'string') throw new Error('名称格式不正确')
  const trimmed = rawName.trim()
  if (!trimmed) throw new Error('名称不能为空')
  if (/[\\/:*?"<>|]/.test(trimmed)) {
    throw new Error('名称不能包含 \\ / : * ? " < > | 字符')
  }
  // 控制字符与结尾点号检查
  if (Array.from(trimmed).some((ch) => ch.charCodeAt(0) < 32)) {
    throw new Error('名称不能包含控制字符')
  }
  if (trimmed.endsWith('.')) throw new Error('名称不能以点号结尾')

  const stem = isFolder ? trimmed : trimmed.replace(/\.md$/i, '')
  if (!stem) throw new Error('名称不能只包含后缀名')
  if (WINDOWS_RESERVED.test(stem)) throw new Error(`名称「${stem}」是系统保留名，请换一个`)

  return isFolder ? stem : `${stem}.md`
}

/** 路径边界校验：必须位于当前仓库内（防 ../../ 越界）；allowRoot=false 时禁止把根目录本身当目标 */
export function assertPathInVault(
  rootPath: string | null,
  targetPath: string,
  allowRoot = true
): string {
  if (!rootPath) throw new Error('请先打开一个本地仓库')
  if (!targetPath || typeof targetPath !== 'string') throw new Error('文件路径不能为空')

  const rootResolved = resolve(rootPath)
  const targetResolved = resolve(targetPath)
  const normRoot = process.platform === 'win32' ? rootResolved.toLowerCase() : rootResolved
  const normTarget = process.platform === 'win32' ? targetResolved.toLowerCase() : targetResolved

  const prefix = normRoot.endsWith(sep) ? normRoot : normRoot + sep
  const isRoot = normTarget === normRoot
  const isChild = normTarget.startsWith(prefix)

  if (!isRoot && !isChild) throw new Error('不允许操作当前仓库以外的路径')
  if (isRoot && !allowRoot) throw new Error('不能对仓库根目录本身执行此操作')

  return targetResolved
}

function assertMarkdownFileName(fullPath: string): void {
  if (!fullPath.toLowerCase().endsWith('.md')) {
    throw new Error('只能操作 Markdown（.md）笔记文件')
  }
}

export async function readNoteInVault(fullPath: string): Promise<NoteContentResult> {
  const target = assertPathInVault(getCurrentRootPath(), fullPath, false)
  assertMarkdownFileName(target)
  if (!(await isFile(target))) throw new Error('笔记文件不存在或已被移动')
  const content = await readNoteText(target)
  return { fullPath: target, content }
}

/**
 * 保存已有笔记（只允许覆盖已存在的文件）。
 * 若文件已不存在则抛错——防止已删除笔记被自动保存"复活"。新建只能走 createNoteInVault。
 */
export async function saveNoteInVault(fullPath: string, content: string): Promise<SaveNoteResult> {
  const target = assertPathInVault(getCurrentRootPath(), fullPath, false)
  assertMarkdownFileName(target)
  if (!(await isFile(target))) {
    throw new Error('笔记文件已不存在（可能已被删除或移动），已停止写入以防误恢复')
  }
  await writeNoteAtomic(target, content)
  return { fullPath: target, savedAt: Date.now() }
}

export async function createNoteInVault(dirPath: string, rawName: string): Promise<string> {
  const dir = assertPathInVault(getCurrentRootPath(), dirPath, true)
  if (!(await isDirectory(dir))) throw new Error('目标文件夹不存在')
  const fileName = normalizeEntryName(rawName, false)
  try {
    return await createNewFile(dir, fileName)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(`同名笔记「${fileName}」已存在，请换一个名字`, { cause: error })
    }
    throw error
  }
}

export async function createFolderInVault(dirPath: string, rawName: string): Promise<string> {
  const dir = assertPathInVault(getCurrentRootPath(), dirPath, true)
  if (!(await isDirectory(dir))) throw new Error('目标文件夹不存在')
  const folderName = normalizeEntryName(rawName, true)
  try {
    return await createNewFolder(dir, folderName)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error(`同名文件夹「${folderName}」已存在`, { cause: error })
    }
    throw error
  }
}

export async function renameEntryInVault(targetPath: string, rawNewName: string): Promise<string> {
  const target = assertPathInVault(getCurrentRootPath(), targetPath, false)
  const targetIsDir = await isDirectory(target)
  if (!targetIsDir && !(await isFile(target))) throw new Error('要重命名的文件不存在')
  if (!targetIsDir) assertMarkdownFileName(target)

  const newName = normalizeEntryName(rawNewName, targetIsDir)
  const newFullPath = join(dirname(target), newName)
  if (newFullPath === target) throw new Error('新名称与原名称相同')

  // 仅大小写不同的改名（Windows 支持）跳过同名存在检查
  const onlyCaseDiffers = newFullPath.toLowerCase() === target.toLowerCase()
  if (!onlyCaseDiffers && (await pathExists(newFullPath))) {
    throw new Error(`已存在同名项目「${newName}」，无法重命名`)
  }

  await renamePath(target, newFullPath)
  return newFullPath
}

/** 删除前的校验，返回校验后的绝对路径；真正的移入回收站由控制层调 shell.trashItem */
export async function validateDeleteTarget(targetPath: string): Promise<string> {
  const target = assertPathInVault(getCurrentRootPath(), targetPath, false)
  if (!(await pathExists(target))) throw new Error('要删除的项目已不存在')
  return target
}

export { getCurrentVaultState }
