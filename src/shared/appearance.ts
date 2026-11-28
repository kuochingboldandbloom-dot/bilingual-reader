import type { LineSpacing, PaletteId, ThemeMode } from './types'

export const FONT_MIN = 14
export const FONT_MAX = 22
export const FONT_DEFAULT = 17

export const PALETTES: ReadonlyArray<{ id: PaletteId; label: string; hint: string }> = [
  { id: 'paper', label: '纸上书房', hint: '暖纸 · 铜棕' },
  { id: 'indigo', label: '青黛', hint: '冷灰 · 靛蓝' },
  { id: 'pine', label: '松烟', hint: '灰绿 · 松绿' }
]

export const THEMES: ReadonlyArray<{ id: ThemeMode; label: string }> = [
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
  { id: 'system', label: '跟随系统' }
]

export const LINE_SPACINGS: ReadonlyArray<{ id: LineSpacing; label: string; value: number }> = [
  { id: 'compact', label: '紧凑', value: 1.5 },
  { id: 'normal', label: '标准', value: 1.75 },
  { id: 'loose', label: '宽松', value: 2.05 }
]

export function clampFontSize(n: unknown): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return FONT_DEFAULT
  return Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(n)))
}

export function lineHeightOf(id: LineSpacing): number {
  return LINE_SPACINGS.find((s) => s.id === id)?.value ?? 1.75
}

export function resolveTheme(mode: ThemeMode, systemDark: boolean): 'light' | 'dark' {
  return mode === 'system' ? (systemDark ? 'dark' : 'light') : mode
}
