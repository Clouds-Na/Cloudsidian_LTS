import type { ThemePack } from './themeTypes'
import { buildBuiltinVariantPacks } from './themes/builtinVariantPacks'

const registry = new Map<string, ThemePack>()

export function validateThemePack(pack: unknown): pack is ThemePack {
  if (!pack || typeof pack !== 'object') return false
  const p = pack as Partial<ThemePack>
  if (typeof p.id !== 'string' || p.id.trim().length === 0) return false
  if (typeof p.name !== 'string' || p.name.trim().length === 0) return false
  if (p.kind !== 'builtin' && p.kind !== 'external-css') return false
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

/** 原子替换全部外部 CSS 主题：先清掉旧 external-css 注册项，再批量注册最新列表（内置 4 套永不受影响） */
export function replaceExternalThemes(packs: ThemePack[]): void {
  for (const [id, pack] of Array.from(registry.entries())) {
    if (pack.kind === 'external-css') registry.delete(id)
  }
  for (const pack of packs) {
    if (pack.kind === 'external-css') registerTheme(pack)
  }
}

// 内置 4 套主题自举注册（F-60：Claude 暖纸 + 紫霄星环经典 + 墨玉护眼 + 海盐雾蓝）
for (const pack of buildBuiltinVariantPacks()) {
  registerTheme(pack)
}
