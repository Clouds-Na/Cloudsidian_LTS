// 文件数据层 · Windows 系统文件剪贴板读写（通过系统 PowerShell STA 调 .NET Clipboard 原生 FileDropList）
// 路径通过环境变量 JSON 传递，绝不拼接进命令字符串（防命令注入 + 中文无乱码）；调用结果写临时 UTF-8 JSON 文件读回，避开 stdout 编码坑。
import { execFile } from 'child_process'
import { promises as fs } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const PS_EXE = join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe'
)

// 固定脚本模板（内部只读环境变量，没有任何用户输入拼接）
const READ_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '$paths = @(Get-Clipboard -Format FileDropList | ForEach-Object { $_.FullName })',
  '$json = ConvertTo-Json -InputObject ([string[]]$paths) -Compress',
  "if (-not $json) { $json = '[]' }",
  '[System.IO.File]::WriteAllText($env:CLIP_OUT_JSON, $json, (New-Object System.Text.UTF8Encoding($false)))'
].join('; ')

const WRITE_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '$paths = @($env:CLIP_PATHS_JSON | ConvertFrom-Json | ForEach-Object { [string]$_ })',
  'Set-Clipboard -Path ([string[]]$paths)'
].join('; ')

function runPowerShell(script: string, envExtra: Record<string, string>): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile(
      PS_EXE,
      ['-NoProfile', '-STA', '-NonInteractive', '-Command', script],
      {
        env: { ...process.env, ...envExtra },
        timeout: 10000,
        windowsHide: true,
        encoding: 'utf8'
      },
      (error) => {
        if (error) reject(error)
        else resolve()
      }
    )
  })
}

let seq = 0
function makeTempJsonPath(): string {
  seq += 1
  return join(tmpdir(), `cloudsdian-clip-${process.pid}-${Date.now()}-${seq}.json`)
}

// 串行队列执行剪贴板读写，防止连续点击时多个 PowerShell 子进程互相争抢覆盖剪贴板
let queue: Promise<unknown> = Promise.resolve()
function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task)
  queue = next.catch(() => undefined)
  return next
}

/** 读取系统剪贴板中的文件路径列表（仅路径字符串；无文件时为 []） */
export function readClipboardFilePaths(): Promise<string[]> {
  return enqueue(async () => {
    const outFile = makeTempJsonPath()
    try {
      await runPowerShell(READ_SCRIPT, { CLIP_OUT_JSON: outFile })
      const raw = await fs.readFile(outFile, 'utf8')
      const parsed = JSON.parse(raw || '[]') as unknown
      if (Array.isArray(parsed))
        return parsed.filter((p): p is string => typeof p === 'string' && p.length > 0)
      if (typeof parsed === 'string' && parsed.length > 0) return [parsed]
      return []
    } finally {
      await fs.unlink(outFile).catch(() => undefined)
    }
  })
}

/** 将文件路径列表写入系统剪贴板（Windows 原生 FileDropList，资源管理器可直接 Ctrl+V） */
export function writeClipboardFilePaths(paths: string[]): Promise<void> {
  return enqueue(async () => {
    const json = JSON.stringify(paths)
    await runPowerShell(WRITE_SCRIPT, { CLIP_PATHS_JSON: json })
  })
}
