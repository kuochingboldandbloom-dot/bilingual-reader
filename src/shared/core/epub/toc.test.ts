import { describe, it, expect } from 'vitest'
import { unzip } from './zip'
import { parseNcx, parseNav } from './toc'
import { buildEpub, nav, ncx } from './buildEpubForTest'

const filesOf = (path: string, content: string): Map<string, Uint8Array> => unzip(buildEpub([{ path, text: content }]))

describe('toc', () => {
  it('parseNcx：只取没有子 navPoint 的叶子；路径按 NCX 目录拼；空 label / src 丢弃；文件不存在 → []', () => {
    const files = filesOf(
      'OEBPS/toc.ncx',
      ncx([
        {
          label: 'Part I',
          src: 'part1.xhtml',
          children: [
            { label: 'Chapter 1', src: 'Text/c1.xhtml#c1' },
            { label: 'Chapter 2', src: 'Text/c2.xhtml' }
          ]
        },
        { label: 'Chapter 3', src: 'Text/c3.xhtml' },
        { label: '  ', src: 'Text/c4.xhtml' }
      ])
    )
    expect(parseNcx(files, 'OEBPS/toc.ncx')).toEqual([
      { label: 'Chapter 1', src: 'OEBPS/Text/c1.xhtml#c1' },
      { label: 'Chapter 2', src: 'OEBPS/Text/c2.xhtml' },
      { label: 'Chapter 3', src: 'OEBPS/Text/c3.xhtml' }
    ])
    expect(parseNcx(files, 'OEBPS/none.ncx')).toEqual([])
  })

  it('parseNav：取 epub:type="toc" 的 nav；有子 ol 的 li 不是叶子', () => {
    const files = filesOf(
      'OEBPS/nav.xhtml',
      nav([
        { label: 'Front', href: 'front.xhtml' },
        {
          label: 'Part I',
          href: 'part1.xhtml',
          children: [
            { label: 'Chapter 1', href: 'Text/c1.xhtml#c1' },
            { label: 'Chapter 2', href: 'Text/c2.xhtml' }
          ]
        }
      ])
    )
    expect(parseNav(files, 'OEBPS/nav.xhtml')).toEqual([
      { label: 'Front', src: 'OEBPS/front.xhtml' },
      { label: 'Chapter 1', src: 'OEBPS/Text/c1.xhtml#c1' },
      { label: 'Chapter 2', src: 'OEBPS/Text/c2.xhtml' }
    ])
    expect(parseNav(files, 'OEBPS/none.xhtml')).toEqual([])
  })
})
