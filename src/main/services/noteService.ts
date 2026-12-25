// 业务层（纯 TS，不 import Electron、不直接调 fs）：文件名规则、路径边界、读写与增删改流程编排
import { basename, dirname, join, resolve, sep } from 'path'
import type {
  NoteContentResult,
  PasteClipboardResult,
  SaveNoteResult,
  VaultState
} from '../../shared/vault'
import {
  copyFileExclusive,
  createNewFile,
  createNewFolder,
  isDirectory,
  isFile,
  pathExists,
  readNoteText,
  renamePath,
  writeNoteAtomic
} from '../fs/vaultFs'
import { readClipboardFilePaths, writeClipboardFilePaths } from '../fs/clipboardFs'
import { getCurrentRootPath, getCurrentVaultState } from './vaultService'
import { markSelfContentInWatcher, markSelfWrittenInWatcher } from './watchService'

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
  markSelfContentInWatcher(target, content) // 写后立即登记正文快照，监听器靠精确比对内容过滤回声
  return { fullPath: target, savedAt: Date.now() }
}

export async function createNoteInVault(dirPath: string, rawName: string): Promise<string> {
  const dir = assertPathInVault(getCurrentRootPath(), dirPath, true)
  if (!(await isDirectory(dir))) throw new Error('目标文件夹不存在')
  const fileName = normalizeEntryName(rawName, false)
  try {
    const created = await createNewFile(dir, fileName)
    markSelfContentInWatcher(created, '') // 新建文件正文快照为空串；若外部立即写入非空内容不会被误吞
    return created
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
    const createdDir = await createNewFolder(dir, folderName)
    markSelfWrittenInWatcher(createdDir)
    return createdDir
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

  markSelfWrittenInWatcher(target)
  markSelfWrittenInWatcher(newFullPath)
  await renamePath(target, newFullPath)
  markSelfWrittenInWatcher(newFullPath)
  return newFullPath
}

/** 删除前的校验，返回校验后的绝对路径；真正的移入回收站由控制层调 shell.trashItem */
export async function validateDeleteTarget(targetPath: string): Promise<string> {
  const target = assertPathInVault(getCurrentRootPath(), targetPath, false)
  if (!(await pathExists(target))) throw new Error('要删除的项目已不存在')
  return target
}

export { getCurrentVaultState }

// ---------- 右键扩展：系统剪贴板复制文件 / 粘贴文件 / 在资源管理器显示 ----------

/** 生成不冲突副本名纯函数：index=0 原名，index=1 「原名 - 副本.md」，index>=2 「原名 - 副本 N.md」 */
export function buildCopyCandidateName(fileName: string, index: number): string {
  if (index <= 0) return fileName
  const stem = fileName.replace(/\.md$/i, '')
  return index === 1 ? `${stem} - 副本.md` : `${stem} - 副本 ${index}.md`
}

/** 把笔记文件本体写入 Windows 系统剪贴板（仅当前仓库内已存在的 .md 文件） */
export async function copyFileToSystemClipboardInVault(fullPath: string): Promise<string> {
  const target = assertPathInVault(getCurrentRootPath(), fullPath, false)
  assertMarkdownFileName(target)
  if (!(await isFile(target))) throw new Error('要复制的文件已不存在')
  await writeClipboardFilePaths([target])
  return basename(target)
}

/** 剪贴板里是否有文件路径列表（用于右键「粘贴」置灰/启用） */
export async function hasFilesInSystemClipboard(): Promise<boolean> {
  const paths = await readClipboardFilePaths()
  return paths.length > 0
}

/**
 * 从系统剪贴板把文件复制粘贴到目标目录（复制非剪切，源文件保留不动）。
 * 目标为文件夹则贴进该文件夹，目标为文件则贴到该文件同级目录；targetItemPath 为 null 贴到根目录。
 * 安全规则：只粘贴 .md 文件（跳过目录与非 md 文件计数）；同名自动生成 - 副本 序号绝不覆盖；字节级复制保留原编码。
 */
export async function pasteFilesFromSystemClipboard(
  targetItemPath: string | null
): Promise<PasteClipboardResult> {
  const root = getCurrentRootPath()
  if (!root) throw new Error('请先打开一个本地仓库')

  let targetDir: string
  if (targetItemPath === null) {
    targetDir = root
  } else {
    const safeItem = assertPathInVault(root, targetItemPath, true)
    if (await isDirectory(safeItem)) {
      targetDir = safeItem
    } else if (await isFile(safeItem)) {
      targetDir = dirname(safeItem)
    } else {
      throw new Error('粘贴的目标位置已不存在')
    }
  }
  targetDir = assertPathInVault(root, targetDir, true)

  const clipPaths = await readClipboardFilePaths()
  if (clipPaths.length === 0) {
    throw new Error('剪贴板里没有可粘贴的文件')
  }

  const uniquePaths = Array.from(new Set(clipPaths))
  let pastedCount = 0
  let renamedCount = 0
  let skippedCount = 0

  for (const rawSrc of uniquePaths) {
    const src = resolve(rawSrc)
    if ((await isDirectory(src)) || !(await isFile(src))) {
      skippedCount++
      continue
    }
    if (!src.toLowerCase().endsWith('.md')) {
      skippedCount++
      continue
    }

    let copiedDest: string | null = null
    for (let i = 0; i < 500; i++) {
      const candidateName = buildCopyCandidateName(basename(src), i)
      const candidatePath = join(targetDir, candidateName)
      // 源与目标路径相同则跳过原名强制用副本名（保证绝不覆盖源文件）
      if (resolve(candidatePath).toLowerCase() === src.toLowerCase()) continue
      if (await pathExists(candidatePath)) continue

      try {
        await copyFileExclusive(src, candidatePath)
        copiedDest = candidatePath
        if (candidateName.toLowerCase() !== basename(src).toLowerCase()) renamedCount++
        break
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') continue
        throw error
      }
    }
    if (copiedDest) pastedCount++
    else skippedCount++
  }

  let message: string
  if (pastedCount === 0) {
    message = `未粘贴任何笔记（剪贴板中没有可粘贴的 .md 文件，已跳过 ${skippedCount} 项）`
  } else {
    message = `已粘贴 ${pastedCount} 篇笔记`
    if (renamedCount > 0) message += `（${renamedCount} 篇因同名已存为副本）`
    if (skippedCount > 0) message += `（已跳过 ${skippedCount} 个非 .md 或目录项）`
  }

  const state: VaultState = await getCurrentVaultState()
  return { state, pastedCount, renamedCount, skippedCount, message }
}

/** 校验「在文件资源管理器中显示」的目标合法性（必须存在且在仓库内），返回给控制层调 shell */
export async function validateRevealTargetInVault(
  fullPath: string
): Promise<{ fullPath: string; isDirectory: boolean }> {
  const target = assertPathInVault(getCurrentRootPath(), fullPath, true)
  const targetIsDir = await isDirectory(target)
  if (!targetIsDir && !(await isFile(target))) {
    throw new Error('目标文件或文件夹已不存在')
  }
  return { fullPath: target, isDirectory: targetIsDir }
}

/** 校验并返回可复制到剪贴板的完整绝对路径（F-31，文件或文件夹均可；纯业务层不写剪贴板） */
export async function getCopyablePathInVault(fullPath: string): Promise<string> {
  const { fullPath: target } = await validateRevealTargetInVault(fullPath)
  return target
}
