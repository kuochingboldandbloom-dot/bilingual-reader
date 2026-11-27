import { describe, it, expect } from 'vitest'
import { splitLong } from './splitLong'

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()

describe('splitLong', () => {
  it('不超过上限的段落原样返回', () => {
    expect(splitLong('short text', 700)).toEqual(['short text'])
  })

  it('按句末标点合并成不超过上限的片段，且不丢字', () => {
    const sentence =
      'Such were the extremes of emotion that Mr. Ramsay excited in his children’s breasts (James thought), but also with some secret conceit. '
    const text = sentence.repeat(6)
    const pieces = splitLong(text, 700)
    expect(pieces.length).toBeGreaterThan(1)
    for (const p of pieces) expect(p.length).toBeLessThanOrEqual(700)
    expect(squash(pieces.join(' '))).toBe(squash(text))
  })

  it('700 字内没有句末标点时在空格处硬切，仍不丢字', () => {
    const text = Array.from({ length: 150 }, (_, i) => `word${i}`).join(' ')
    const pieces = splitLong(text, 700)
    expect(pieces.length).toBeGreaterThan(1)
    for (const p of pieces) expect(p.length).toBeLessThanOrEqual(700)
    expect(squash(pieces.join(' '))).toBe(squash(text))
  })

  it('含引号与右括号的句子不会被整句吞掉（spike 期间的真实 bug）', () => {
    const text =
      '“The atheist,” they called him; “the little atheist.” Rose mocked him; Prue mocked him. ' +
      'x'.repeat(700) +
      '.'
    const pieces = splitLong(text, 700)
    expect(squash(pieces.join(' '))).toBe(squash(text))
    expect(pieces.join(' ')).toContain('Rose mocked him')
  })
})
