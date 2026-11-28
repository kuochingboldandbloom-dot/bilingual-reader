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

  it('700 字内没有句末标点、也没有分句标点：整句保留，不在句子中间硬切', () => {
    const text = Array.from({ length: 150 }, (_, i) => `word${i}`).join(' ')
    expect(splitLong(text, 700)).toEqual([text])
  })

  it('单句超长：在最靠近中间的破折号处切，而不是在句子中间的空格处', () => {
    // 伍尔芙式长句：逗号很多，中间一个破折号。切逗号 / 切空格都会把一句话拦腰斩断
    const text =
      'She thought of the Bank of England and the Indian Empire, of ringed fingers and lace, '.repeat(
        5
      ) +
      '—' +
      'though to them all there was something in this of the essence of beauty, '.repeat(5) +
      '.'
    expect(text.split('—')).toHaveLength(2)
    expect(text.length).toBeGreaterThan(700)
    const pieces = splitLong(text, 700)
    expect(pieces.length).toBeGreaterThan(1)
    expect(squash(pieces.join(' '))).toBe(squash(text))
    for (const p of pieces) expect(p.length).toBeLessThanOrEqual(700)
    // 破折号紧贴下一个词：切口落在破折号之前，后半段以 — 开头，拼回去和原文一字不差
    expect(pieces).toHaveLength(2)
    expect(pieces[0]?.endsWith('lace,')).toBe(true)
    expect(pieces[1]?.startsWith('—though')).toBe(true)
  })

  it('单句超长：破折号两侧有空格 → 切在破折号之后', () => {
    const text = 'a'.repeat(600) + ' — ' + 'b'.repeat(600) + '.'
    const pieces = splitLong(text, 700)
    expect(pieces).toHaveLength(2)
    expect(pieces[0]?.endsWith('—')).toBe(true)
    expect(pieces[1]).toBe('b'.repeat(600) + '.')
    expect(squash(pieces.join(' '))).toBe(squash(text))
  })

  it('单句超长：分号同样是切口，取最靠近中间的那个', () => {
    const text =
      'a'.repeat(600) + ', and she went on; ' + 'b'.repeat(200) + '; ' + 'c'.repeat(300) + '.'
    const pieces = splitLong(text, 700)
    expect(pieces).toHaveLength(2)
    expect(pieces[0]?.endsWith(';')).toBe(true)
    expect(pieces[1]?.startsWith('bbb')).toBe(true)
    expect(squash(pieces.join(' '))).toBe(squash(text))
  })

  it('分句标点太贴边（不足 40 字）不算切口：不切出碎片', () => {
    const text = 'Yes; ' + 'c'.repeat(900) + '.'
    expect(splitLong(text, 700)).toEqual([text])
  })

  it('?! 后面紧跟小写词不是句末（"? she asked" / "Cam!" a second time），不在那里断开', () => {
    const text = 'x'.repeat(650) + '? she asked him. ' + 'Y'.repeat(650) + '.'
    const pieces = splitLong(text, 700)
    expect(pieces[0]?.endsWith('she asked him.')).toBe(true)
    expect(squash(pieces.join(' '))).toBe(squash(text))
  })

  it('缩写里的点（Mr. Ramsay）不是句末', () => {
    const text = 'x'.repeat(640) + ' Mr. Ramsay said so. ' + 'Y'.repeat(650) + '.'
    const pieces = splitLong(text, 700)
    expect(pieces[0]?.endsWith('said so.')).toBe(true)
    expect(squash(pieces.join(' '))).toBe(squash(text))
  })

  it('超过硬上限且无从下手：才在空格处硬切，不切在词中间、不丢字', () => {
    const text = Array.from({ length: 500 }, (_, i) => `word${i}`).join(' ')
    const pieces = splitLong(text, 700)
    expect(pieces.length).toBeGreaterThan(1)
    for (const p of pieces) {
      expect(p.length).toBeLessThanOrEqual(2000)
      expect(p).toMatch(/^word\d+/)
      expect(p).not.toMatch(/\s$/)
    }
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
