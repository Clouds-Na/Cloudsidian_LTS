// 业务层：管「当前打开哪个仓库、怎么保存与恢复」，不 import Electron / Vue，也不直接用 fs
import { join, relative, resolve, isAbsolute } from 'path'
import type { VaultNode, VaultState } from '../../shared/vault'
import type { AppSettings } from '../../shared/settings'
import { isDirectory, isFile, readAppState, readVaultTree, updateAppState } from '../fs/vaultFs'
import { normalizeSettings, sanitizeSettingsPatch } from './settingsRules'

const STATE_FILE_NAME = 'vault-state.json'

// 业务层自己维护的运行时状态（只记路径，不在这里缓存文件列表，保证每次读的是磁盘最新内容）
let currentRootPath: string | null = null
let currentStateFilePath: string | null = null

/** 判断 child 是否位于 parent 目录内部或等于 parent（跨平台防 ../ 越界） */
function isPathInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child))
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** 软件启动时调用一次：从全局 userData 恢复上次打开的仓库（若文件夹已失效则安全置空） */
export async function restoreLastVault(userDataDir: string): Promise<void> {
  const stateFile = join(userDataDir, STATE_FILE_NAME)
  currentStateFilePath = stateFile
  const state = await readAppState(stateFile)
  const lastVaultPath = state.lastVaultPath
  if (
    typeof lastVaultPath === 'string' &&
    lastVaultPath.length > 0 &&
    (await isDirectory(lastVaultPath))
  ) {
    currentRootPath = lastVaultPath
  } else {
    currentRootPath = null
  }
}

/** 打开指定路径的仓库并持久化记忆（手动切仓库时清空上次笔记记忆，不自动弹开新仓库笔记） */
export async function openVault(vaultPath: string, userDataDir: string): Promise<VaultState> {
  if (!vaultPath || !(await isDirectory(vaultPath))) {
    throw new Error('所选路径不是一个有效的文件夹')
  }

  const stateFile = join(userDataDir, STATE_FILE_NAME)
  currentStateFilePath = stateFile
  await updateAppState(stateFile, { lastVaultPath: vaultPath, lastNotePath: null })
  currentRootPath = vaultPath
  return getCurrentVaultState()
}

/** 记录/清除上次打开的笔记路径（校验必须属于当前仓库内的 .md 文件） */
export async function rememberLastNote(
  fullPath: string | null,
  userDataDir: string
): Promise<void> {
  const stateFile = join(userDataDir, STATE_FILE_NAME)
  currentStateFilePath = stateFile
  if (fullPath === null) {
    await updateAppState(stateFile, { lastNotePath: null })
    return
  }
  if (
    !currentRootPath ||
    !isPathInside(currentRootPath, fullPath) ||
    !fullPath.toLowerCase().endsWith('.md')
  ) {
    throw new Error('只能记忆当前仓库内的 Markdown 笔记路径')
  }
  await updateAppState(stateFile, { lastNotePath: fullPath })
}

/**
 * 侧边栏宽度合法化：非有限数字回退默认 232（F-76 定稿参考宽度，F-75 时为 248），合法数字取整并夹紧在 160~600（纯函数，便于单测）。
 */
export function normalizeSidebarWidth(raw: unknown, fallback = 232): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback
  return Math.max(160, Math.min(600, Math.round(raw)))
}

/** 侧边栏收起状态合法化：仅布尔生效，非布尔回退 fallback（纯函数）。 */
export function normalizeSidebarCollapsed(raw: unknown, fallback = false): boolean {
  return typeof raw === 'boolean' ? raw : fallback
}

/** 记忆侧栏宽度：合并写入全局配置文件，绝不覆盖 lastVaultPath / lastNotePath 等兄弟字段 */
export async function rememberSidebarWidth(width: number, userDataDir: string): Promise<number> {
  const stateFile = join(userDataDir, STATE_FILE_NAME)
  currentStateFilePath = stateFile
  const normalized = normalizeSidebarWidth(width)
  await updateAppState(stateFile, { sidebarWidth: normalized })
  return normalized
}

/**
 * 记忆左侧栏收起状态：合并写入全局配置顶层 sidebarCollapsed（F-79），不动 sidebarWidth 等兄弟字段。
 */
export async function rememberSidebarCollapsed(
  collapsed: boolean,
  userDataDir: string
): Promise<boolean> {
  const stateFile = join(userDataDir, STATE_FILE_NAME)
  currentStateFilePath = stateFile
  const normalized = normalizeSidebarCollapsed(collapsed)
  await updateAppState(stateFile, { sidebarCollapsed: normalized })
  return normalized
}

/**
 * 合并规范化并持久化设置 patch（供控制层 IPC 调用）：返回写入后的完整最新设置。
 * 只把本次校验后的部分 patch 交给串行队列合并，并发写不同键不会互相携带旧快照覆盖。
 */
export async function saveSettingsInState(
  patch: unknown,
  userDataDir: string
): Promise<AppSettings> {
  const stateFile = join(userDataDir, STATE_FILE_NAME)
  currentStateFilePath = stateFile
  const cleanPatch = sanitizeSettingsPatch(patch)
  if (Object.keys(cleanPatch).length === 0) {
    const current = await readAppState(stateFile)
    return normalizeSettings(current.settings)
  }
  await updateAppState(stateFile, { settings: cleanPatch })
  const after = await readAppState(stateFile)
  return normalizeSettings(after.settings)
}

/**
 * 获取当前仓库最新文件树；若磁盘上的仓库已被移走/改名，优雅退回未打开状态。
 * 顺带返回校验过的 lastNotePath、侧栏宽度与应用设置 settings。
 */
export interface BuildVaultStateInput {
  rootPath: string | null
  nodes: VaultNode[]
  lastNotePath: string | null
  sidebarWidth: number
  sidebarCollapsed: boolean
  settings: AppSettings
}

/** 统一组装 VaultState 唯一出口：保证各分支字段与设置/侧栏记忆规范化口径一致（F-80-3） */
export function buildVaultState(input: BuildVaultStateInput): VaultState {
  return {
    rootPath: input.rootPath,
    nodes: input.nodes,
    lastNotePath: input.lastNotePath,
    sidebarWidth: input.sidebarWidth,
    sidebarCollapsed: input.sidebarCollapsed,
    settings: input.settings
  }
}

export async function getCurrentVaultState(): Promise<VaultState> {
  const appState = currentStateFilePath ? await readAppState(currentStateFilePath) : {}
  const sidebarWidth = normalizeSidebarWidth(appState.sidebarWidth)
  const sidebarCollapsed = normalizeSidebarCollapsed(appState.sidebarCollapsed)
  const settings = normalizeSettings(appState.settings)

  // 局部快照 rootPath 保证最终返回的 nodes 与 rootPath 同源（无并发切换时与原模块变量值一致）
  let rootPath = currentRootPath
  let nodes: VaultNode[] = []
  let lastNotePath: string | null = null

  if (!rootPath || !(await isDirectory(rootPath))) {
    currentRootPath = null
    rootPath = null
  } else {
    nodes = await readVaultTree(rootPath)
    const candidate = appState.lastNotePath
    if (
      typeof candidate === 'string' &&
      candidate.length > 0 &&
      isPathInside(rootPath, candidate) &&
      candidate.toLowerCase().endsWith('.md') &&
      (await isFile(candidate))
    ) {
      lastNotePath = candidate
    } else if (typeof candidate === 'string' && candidate.length > 0 && currentStateFilePath) {
      // 上次笔记已被删除/移动：静默清除失效记忆，不打扰用户
      await updateAppState(currentStateFilePath, { lastNotePath: null }).catch(() => undefined)
    }
  }

  return buildVaultState({
    rootPath,
    nodes,
    lastNotePath,
    sidebarWidth,
    sidebarCollapsed,
    settings
  })
}

/** 只读获取当前仓库根路径（供其他业务模块校验边界） */
export function getCurrentRootPath(): string | null {
  return currentRootPath
}
