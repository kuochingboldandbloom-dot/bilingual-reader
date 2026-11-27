import { describe, it, expect } from 'vitest'
import { stripBom, normalizeNewlines } from './text'

describe('stripBom', () => {
  it('去掉开头的 UTF-8 BOM', () => {
    expect(stripBom('\uFEFFHello')).toBe('Hello')
  })
  it('中间的 BOM 不动，无 BOM 原样返回', () => {
    expect(stripBom('a\uFEFFb')).toBe('a\uFEFFb')
    expect(stripBom('plain')).toBe('plain')
  })
})

describe('normalizeNewlines', () => {
  it('CRLF 与 CR 都变成 LF', () => {
    expect(normalizeNewlines('a\r\nb\rc\nd')).toBe('a\nb\nc\nd')
  })
})
