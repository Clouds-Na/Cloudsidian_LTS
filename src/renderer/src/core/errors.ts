// 纯错误消息工具（F-80-2）
export function errMsg(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  const idx = raw.lastIndexOf('Error: ')
  return idx >= 0 ? raw.slice(idx + 7) : raw
}
