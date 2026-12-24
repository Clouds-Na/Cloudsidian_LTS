// 业务层：管「当前打开哪个仓库、怎么保存与恢复」，不 import Electron / Vue，也不直接用 fs
import { join } from 'path'
import type { VaultState } from '../../shared/vault'
import {
  isDirectory,
  readLastVaultPath,
  readVaultTree,
  writeLastVaultPathAtomic
} from '../fs/vaultFs'

const STATE_FILE_NAME = 'vault-state.json'

// 业务层自己维护的运行时状态（只记路径，不在这里缓存文件列表，保证每次读的是磁盘最新内容）
let currentRootPath: string | null = null

/** 软件启动时调用一次：从全局 userData 恢复上次打开的仓库（若文件夹已失效则安全置空） */
export async function restoreLastVault(userDataDir: string): Promise<void> {
  const stateFile = join(userDataDir, STATE_FILE_NAME)
  const lastPath = await readLastVaultPath(stateFile)
  if (lastPath && (await isDirectory(lastPath))) {
    currentRootPath = lastPath
  } else {
    currentRootPath = null
  }
}

/** 打开指定路径的仓库并持久化记忆（供选目录成功后或测试恢复调用） */
export async function openVault(vaultPath: string, userDataDir: string): Promise<VaultState> {
  if (!vaultPath || !(await isDirectory(vaultPath))) {
    throw new Error('所选路径不是一个有效的文件夹')
  }

  await writeLastVaultPathAtomic(join(userDataDir, STATE_FILE_NAME), vaultPath)
  currentRootPath = vaultPath
  return getCurrentVaultState()
}

/** 获取当前仓库最新文件树；若磁盘上的仓库已被移走/改名，优雅退回未打开状态 */
export async function getCurrentVaultState(): Promise<VaultState> {
  if (!currentRootPath) {
    return { rootPath: null, nodes: [] }
  }
  if (!(await isDirectory(currentRootPath))) {
    currentRootPath = null
    return { rootPath: null, nodes: [] }
  }
  const nodes = await readVaultTree(currentRootPath)
  return { rootPath: currentRootPath, nodes }
}

/** 只读获取当前仓库根路径（供其他业务模块校验边界） */
export function getCurrentRootPath(): string | null {
  return currentRootPath
}
