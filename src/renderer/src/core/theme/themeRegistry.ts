import type { ThemePack } from './themeTypes'
import { BUILTIN_CLAUDE_PACK } from './themes/builtinClaude'

const registry = new Map<string, ThemePack>()

export function validateThemePack(pack: unknown): pack is ThemePack {
  if (!pack || typeof pack !== 'object') return false
  const p = pack as Partial<ThemePack>
  if (typeof p.id !== 'string' || p.id.trim().length === 0) return false
  if (!p.tokens || typeof p.tokens !== 'object') return false
  const t = p.tokens as ThemePack['tokens']
  return !!t.light && typeof t.light === 'object' && !!t.dark && typeof t.dark === 'object'
}

export function registerTheme(pack: ThemePack): void {
  if (!validateThemePack(pack)) {
    throw new Error('非法主题包 ThemePack')
  }
  registry.set(pack.id, pack)
}

export function getTheme(id: string): ThemePack | undefined {
  return registry.get(id)
}

export function listThemes(): ThemePack[] {
  return Array.from(registry.values())
}

// 内置默认 Claude 主题自举注册（内置主题与未来外部主题走同一注册表）
registerTheme(BUILTIN_CLAUDE_PACK)
