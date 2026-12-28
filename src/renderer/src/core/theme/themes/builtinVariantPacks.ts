// 内置主题包集合（F-60）：4 套内置主题（Claude 暖纸 + 3 套由 Claude 249 Token 基座派生的变体）
// 纯数据模块：只 import BUILTIN_CLAUDE_PACK 与派生器，绝不 import themeRegistry（防循环依赖）
import { buildVariantTokens, BUILTIN_VARIANT_SEEDS } from '../builtinVariantThemes'
import type { ThemePack } from '../themeTypes'
import { BUILTIN_CLAUDE_PACK } from './builtinClaude'

export function buildBuiltinVariantPacks(): ThemePack[] {
  const packs: ThemePack[] = [
    {
      id: BUILTIN_CLAUDE_PACK.id,
      name: BUILTIN_CLAUDE_PACK.name,
      kind: 'builtin',
      baseMode: 'light',
      tokens: {
        light: { ...BUILTIN_CLAUDE_PACK.tokens.light },
        dark: { ...BUILTIN_CLAUDE_PACK.tokens.dark }
      }
    }
  ]
  for (const seed of BUILTIN_VARIANT_SEEDS) {
    packs.push({
      id: seed.id,
      name: seed.name,
      kind: 'builtin',
      baseMode: 'light',
      tokens: {
        light: buildVariantTokens(BUILTIN_CLAUDE_PACK.tokens.light, seed.light, seed.accentHue),
        dark: buildVariantTokens(BUILTIN_CLAUDE_PACK.tokens.dark, seed.dark, seed.accentHue)
      }
    })
  }
  return packs
}
