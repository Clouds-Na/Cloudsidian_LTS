// 界面层核心 · 内置变体主题色票与陶土色相旋转纯规则（F-60：249 Token 基座派生，保证键名对称与状态色零误伤）
export interface VariantSeed {
  id: string
  name: string
  /** 目标强调色主色相（度）：紫霄 247、墨玉 152、海盐 206 */
  accentHue: number
  light: Record<string, string>
  dark: Record<string, string>
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h: number
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return [h * 60, s, l]
}

function hslToRgb(hDeg: number, s: number, l: number): [number, number, number] {
  const h = (((hDeg % 360) + 360) % 360) / 360
  if (s === 0) {
    const v = Math.round(l * 255)
    return [v, v, v]
  }
  const hue2rgb = (p: number, q: number, tRaw: number): number => {
    let t = tRaw
    if (t < 0) t += 1
    if (t > 1) t -= 1
    if (t < 1 / 6) return p + (q - p) * 6 * t
    if (t < 1 / 2) return q
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
    return p
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
  ]
}

function toHex2(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, '0')
}

/**
 * 仅旋转「陶土橙主色族」：HSL 色相在 [10°, 32°] 且饱和度 >= 0.25。
 * 精确避开危险红（~1.4°）、警告琥珀黄（~38°）、成功绿（~133°）与低饱和米灰底色。
 * 用全局正则逐个处理字符串内所有颜色片段，复合阴影（如 --drag-float-shadow 的光晕 rgba）也能覆盖。
 */
export function rotateClayHueOnly(value: string, targetHueDeg: number): string {
  if (typeof value !== 'string' || value.length === 0) return value
  const colorPattern =
    /#[0-9a-fA-F]{6}\b|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*[\d.]+)?\s*\)/g
  return value.replace(colorPattern, (token) => {
    let r: number
    let g: number
    let b: number
    let alpha: string | null = null
    const isHex = token.startsWith('#')
    if (isHex) {
      const n = parseInt(token.slice(1), 16)
      r = (n >> 16) & 255
      g = (n >> 8) & 255
      b = n & 255
    } else {
      const m = token.match(
        /rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*([\d.]+))?\s*\)/
      )
      if (!m) return token
      r = Number(m[1])
      g = Number(m[2])
      b = Number(m[3])
      alpha = m[4] !== undefined ? m[4] : null
    }
    const [h, s, l] = rgbToHsl(r, g, b)
    if (h < 10 || h > 32 || s < 0.25) return token
    const nextHue = targetHueDeg + (h - 15)
    const [nr, ng, nb] = hslToRgb(nextHue, s, l)
    if (isHex) return '#' + toHex2(nr) + toHex2(ng) + toHex2(nb)
    return alpha !== null ? `rgba(${nr}, ${ng}, ${nb}, ${alpha})` : `rgb(${nr}, ${ng}, ${nb})`
  })
}

/** 基座 249 Token 先跑陶土色相旋转，再用显式种子色票覆盖（显式色票 100% 与预览稿定稿值一致） */
export function buildVariantTokens(
  baseTokens: Record<string, string>,
  seedTokens: Record<string, string>,
  accentHue: number
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(baseTokens)) {
    if (!k.startsWith('--')) continue
    out[k] = typeof seedTokens[k] === 'string' ? seedTokens[k] : rotateClayHueOnly(v, accentHue)
  }
  return out
}

/** 用户在预览稿「试穿」确认的 3 套显式种子色票（每套浅/深各 29 个主色票键） */
export const BUILTIN_VARIANT_SEEDS: readonly VariantSeed[] = [
  {
    id: 'builtin-obsidian',
    name: '紫霄星环经典',
    accentHue: 247,
    light: {
      '--bg-window': '#f6f5fa',
      '--bg-titlebar': '#ebe8f5',
      '--bg-sidebar': '#f3f2f9',
      '--bg-subbar': '#ffffff',
      '--bg-editor': '#ffffff',
      '--bg-elev': '#ffffff',
      '--bg-input': '#ffffff',
      '--bg-btn': '#efedf7',
      '--bg-btn-hover': '#e5e1f4',
      '--bg-footer': '#eae7f5',
      '--bg-menu': '#ffffff',
      '--bg-modal': '#fbfaff',
      '--bg-modal-nav': '#f1eff8',
      '--bg-modal-footer': '#f2f0f9',
      '--text-1': '#272436',
      '--text-2': '#5f5a73',
      '--text-3': '#8d87a1',
      '--accent': '#7c68ee',
      '--accent-fg': '#6347d8',
      '--accent-hover': '#6b56e3',
      '--accent-soft': 'rgba(124,104,238,0.12)',
      '--accent-soft-strong': 'rgba(124,104,238,0.22)',
      '--accent-border': 'rgba(124,104,238,0.42)',
      '--bg-active-soft': 'rgba(124,104,238,0.12)',
      '--border': '#e3e0ef',
      '--border-subtle': '#eae8f5',
      '--border-strong': '#cfc9e2',
      '--border-input': '#cfc9e2',
      '--vault-name-fg': '#2b2545'
    },
    dark: {
      '--bg-window': '#19191d',
      '--bg-titlebar': '#151519',
      '--bg-sidebar': '#19191d',
      '--bg-subbar': '#212126',
      '--bg-editor': '#1e1e22',
      '--bg-elev': '#2a2a31',
      '--bg-input': '#18181c',
      '--bg-btn': '#26262e',
      '--bg-btn-hover': '#32323c',
      '--bg-footer': '#151519',
      '--bg-menu': '#282830',
      '--bg-modal': '#222228',
      '--bg-modal-nav': '#19191d',
      '--bg-modal-footer': '#1c1c21',
      '--text-1': '#efedf8',
      '--text-2': '#b2adc7',
      '--text-3': '#837d9b',
      '--accent': '#8b7cf6',
      '--accent-fg': '#b5a8ff',
      '--accent-hover': '#9d8fff',
      '--accent-soft': 'rgba(139,124,246,0.16)',
      '--accent-soft-strong': 'rgba(139,124,246,0.28)',
      '--accent-border': 'rgba(139,124,246,0.48)',
      '--bg-active-soft': 'rgba(139,124,246,0.16)',
      '--border': '#32323d',
      '--border-subtle': '#2a2a34',
      '--border-strong': '#4b4961',
      '--border-input': '#4b4961',
      '--vault-name-fg': '#efedf8'
    }
  },
  {
    id: 'builtin-mint',
    name: '墨玉护眼',
    accentHue: 152,
    light: {
      '--bg-window': '#e9f1ea',
      '--bg-titlebar': '#dfeae0',
      '--bg-sidebar': '#e9f1ea',
      '--bg-subbar': '#f4f8f4',
      '--bg-editor': '#f5faf5',
      '--bg-elev': '#ffffff',
      '--bg-input': '#ffffff',
      '--bg-btn': '#e6f0e7',
      '--bg-btn-hover': '#dceadd',
      '--bg-footer': '#e2ede3',
      '--bg-menu': '#ffffff',
      '--bg-modal': '#f8fcf8',
      '--bg-modal-nav': '#eaf2ea',
      '--bg-modal-footer': '#eef5ee',
      '--text-1': '#213028',
      '--text-2': '#53665a',
      '--text-3': '#809185',
      '--accent': '#3d8f68',
      '--accent-fg': '#28744f',
      '--accent-hover': '#327d5b',
      '--accent-soft': 'rgba(61,143,104,0.12)',
      '--accent-soft-strong': 'rgba(61,143,104,0.22)',
      '--accent-border': 'rgba(61,143,104,0.4)',
      '--bg-active-soft': 'rgba(61,143,104,0.12)',
      '--border': '#d8e4d9',
      '--border-subtle': '#e2ece3',
      '--border-strong': '#c0d2c2',
      '--border-input': '#c0d2c2',
      '--vault-name-fg': '#1f3528'
    },
    dark: {
      '--bg-window': '#151d18',
      '--bg-titlebar': '#111813',
      '--bg-sidebar': '#151d18',
      '--bg-subbar': '#1b251f',
      '--bg-editor': '#1b251f',
      '--bg-elev': '#25322b',
      '--bg-input': '#131b16',
      '--bg-btn': '#212d26',
      '--bg-btn-hover': '#2b3a31',
      '--bg-footer': '#121914',
      '--bg-menu': '#222e27',
      '--bg-modal': '#1e2922',
      '--bg-modal-nav': '#151d18',
      '--bg-modal-footer': '#18211b',
      '--text-1': '#e4efe7',
      '--text-2': '#a8bdae',
      '--text-3': '#7c9382',
      '--accent': '#62c294',
      '--accent-fg': '#8adbb0',
      '--accent-hover': '#78cfa2',
      '--accent-soft': 'rgba(98,194,148,0.15)',
      '--accent-soft-strong': 'rgba(98,194,148,0.26)',
      '--accent-border': 'rgba(98,194,148,0.42)',
      '--bg-active-soft': 'rgba(98,194,148,0.15)',
      '--border': '#2f4035',
      '--border-subtle': '#28382e',
      '--border-strong': '#455d4e',
      '--border-input': '#455d4e',
      '--vault-name-fg': '#e4efe7'
    }
  },
  {
    id: 'builtin-ocean',
    name: '海盐雾蓝',
    accentHue: 206,
    light: {
      '--bg-window': '#e9eff5',
      '--bg-titlebar': '#dfe8f2',
      '--bg-sidebar': '#e9eff5',
      '--bg-subbar': '#f6f9fc',
      '--bg-editor': '#f8fbfe',
      '--bg-elev': '#ffffff',
      '--bg-input': '#ffffff',
      '--bg-btn': '#e8f0f8',
      '--bg-btn-hover': '#dce8f5',
      '--bg-footer': '#e2ebf4',
      '--bg-menu': '#ffffff',
      '--bg-modal': '#fbfdff',
      '--bg-modal-nav': '#eaf1f8',
      '--bg-modal-footer': '#eff4fa',
      '--text-1': '#1f2c3a',
      '--text-2': '#516477',
      '--text-3': '#8193a5',
      '--accent': '#3b82c4',
      '--accent-fg': '#2569aa',
      '--accent-hover': '#2e74b2',
      '--accent-soft': 'rgba(59,130,196,0.12)',
      '--accent-soft-strong': 'rgba(59,130,196,0.22)',
      '--accent-border': 'rgba(59,130,196,0.4)',
      '--bg-active-soft': 'rgba(59,130,196,0.11)',
      '--border': '#d8e3ee',
      '--border-subtle': '#e4ecf4',
      '--border-strong': '#bfcfdf',
      '--border-input': '#bfcfdf',
      '--vault-name-fg': '#1c2d40'
    },
    dark: {
      '--bg-window': '#141d28',
      '--bg-titlebar': '#101822',
      '--bg-sidebar': '#141d28',
      '--bg-subbar': '#1a2533',
      '--bg-editor': '#1a2533',
      '--bg-elev': '#243244',
      '--bg-input': '#131c27',
      '--bg-btn': '#1f2d3d',
      '--bg-btn-hover': '#2a3b50',
      '--bg-footer': '#111924',
      '--bg-menu': '#202d3d',
      '--bg-modal': '#1c2736',
      '--bg-modal-nav': '#141d28',
      '--bg-modal-footer': '#17202c',
      '--text-1': '#e6eff8',
      '--text-2': '#a7bbcf',
      '--text-3': '#7b91a8',
      '--accent': '#5ea3e8',
      '--accent-fg': '#8bc2f5',
      '--accent-hover': '#77b4ef',
      '--accent-soft': 'rgba(94,163,232,0.16)',
      '--accent-soft-strong': 'rgba(94,163,232,0.27)',
      '--accent-border': 'rgba(94,163,232,0.44)',
      '--bg-active-soft': 'rgba(94,163,232,0.15)',
      '--border': '#2c3d52',
      '--border-subtle': '#253548',
      '--border-strong': '#435974',
      '--border-input': '#435974',
      '--vault-name-fg': '#e6eff8'
    }
  }
]
