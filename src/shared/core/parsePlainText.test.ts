import { describe, it, expect } from 'vitest'
import { parsePlainText } from './parsePlainText'

describe('parsePlainText · TXT', () => {
  it('按 Chapter 标题分章，处理 BOM 与 CRLF，空行切段', () => {
    const raw =
      '\uFEFFCHAPTER I\r\n\r\nPara one.\r\n\r\nPara two.\r\n\r\nChapter 2\r\n\r\nPara three.\r\n'
    const chapters = parsePlainText(raw, 'txt')
    expect(chapters.map((c) => c.title)).toEqual(['CHAPTER I', 'Chapter 2'])
    expect(chapters[0].paragraphs.map((p) => p.text)).toEqual(['Para one.', 'Para two.'])
    expect(chapters[1].paragraphs).toEqual([{ index: 0, text: 'Para three.' }])
    expect(chapters[1].index).toBe(1)
  })

  it('首章标题之前的内容归入「前言」', () => {
    const raw = 'Copyright 2020\n\nSomeone\n\nChapter 1\n\nBody.'
    const chapters = parsePlainText(raw, 'txt')
    expect(chapters.map((c) => c.title)).toEqual(['前言', 'Chapter 1'])
    expect(chapters[0].paragraphs.map((p) => p.text)).toEqual(['Copyright 2020', 'Someone'])
  })

  it('正文中以 book/part 开头的普通句子不会被当成标题', () => {
    const raw =
      'Chapter 1\n\nBook by the name of Tom Sawyer was written by Mr. Mark Twain.\n\nPart of it was true.'
    const chapters = parsePlainText(raw, 'txt')
    expect(chapters).toHaveLength(1)
    expect(chapters[0].paragraphs).toHaveLength(2)
  })

  it('没有标题但有 3 个以上连续空行时按空行分节', () => {
    const raw = 'first section\n\n\n\n\nsecond section'
    const chapters = parsePlainText(raw, 'txt')
    expect(chapters.map((c) => c.title)).toEqual(['第 1 节', '第 2 节'])
    expect(chapters[0].paragraphs[0].text).toBe('first section')
  })

  it('完全没有结构时归为单章「全文」', () => {
    const chapters = parsePlainText('just one paragraph\n\nand another', 'txt')
    expect(chapters.map((c) => c.title)).toEqual(['全文'])
    expect(chapters[0].paragraphs).toHaveLength(2)
  })

  it('超长段落被切成多段并重新编号', () => {
    const raw = 'Chapter 1\n\n' + 'A very long sentence goes here. '.repeat(40) + '\n\nshort.'
    const chapters = parsePlainText(raw, 'txt')
    const texts = chapters[0].paragraphs.map((p) => p.text)
    expect(texts.length).toBeGreaterThan(2)
    expect(chapters[0].paragraphs.map((p) => p.index)).toEqual(texts.map((_, i) => i))
    expect(texts.every((t) => t.length <= 700)).toBe(true)
  })
})

describe('parsePlainText · MD', () => {
  it('按 # 标题分章，去除行内 Markdown，代码块整体保留', () => {
    const raw = [
      '# Title',
      '',
      '> quote line',
      '',
      '- item one',
      '',
      '```js',
      'const a = 1',
      'const b = 2',
      '```',
      '',
      '## Next',
      '',
      'text with **bold** and `code`'
    ].join('\n')
    const chapters = parsePlainText(raw, 'md')
    expect(chapters.map((c) => c.title)).toEqual(['Title', 'Next'])
    expect(chapters[0].paragraphs.map((p) => p.text)).toEqual([
      'quote line',
      'item one',
      'const a = 1\nconst b = 2'
    ])
    expect(chapters[1].paragraphs[0].text).toBe('text with bold and code')
  })
})
