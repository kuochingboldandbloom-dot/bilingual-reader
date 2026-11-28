// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { applyAppearance } from './appearance'
import { DEFAULT_READER } from '@shared/types'

describe('applyAppearance', () => {
  it('写 data-palette / data-theme 与字号、行距变量', () => {
    const el = document.documentElement
    applyAppearance(
      el,
      { ...DEFAULT_READER, palette: 'indigo', theme: 'system', fontSize: 20, lineSpacing: 'loose' },
      true
    )
    expect(el.dataset.palette).toBe('indigo')
    expect(el.dataset.theme).toBe('dark')
    expect(el.style.getPropertyValue('--font-size-body')).toBe('20px')
    expect(el.style.getPropertyValue('--line-height-body')).toBe('2.05')
  })
  it('显式深色不受系统影响', () => {
    const el = document.createElement('div')
    applyAppearance(el, { ...DEFAULT_READER, theme: 'dark' }, false)
    expect(el.dataset.theme).toBe('dark')
  })
})
