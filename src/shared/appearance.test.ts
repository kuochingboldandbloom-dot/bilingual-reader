import { describe, it, expect } from 'vitest'
import { clampFontSize, lineHeightOf, resolveTheme, PALETTES } from './appearance'

describe('appearance', () => {
  it('字号夹在 14–22，非法值回默认', () => {
    expect(clampFontSize(10)).toBe(14)
    expect(clampFontSize(22.6)).toBe(22)
    expect(clampFontSize(NaN)).toBe(17)
  })
  it('行距三档取值', () => {
    expect(lineHeightOf('compact')).toBe(1.5)
    expect(lineHeightOf('normal')).toBe(1.75)
    expect(lineHeightOf('loose')).toBe(2.05)
  })
  it('跟随系统时按系统深浅解析', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
  it('三套色卡', () => {
    expect(PALETTES.map((p) => p.id)).toEqual(['paper', 'indigo', 'pine'])
  })
})
