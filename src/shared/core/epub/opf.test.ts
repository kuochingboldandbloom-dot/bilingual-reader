import { describe, it, expect } from 'vitest'
import { unzip } from './zip'
import { parseOpf } from './opf'
import { buildEpub, containerXml, opf } from './buildEpubForTest'

const filesOf = (opfXml: string, opfPath = 'OEBPS/content.opf'): Map<string, Uint8Array> =>
  unzip(
    buildEpub([
      { path: 'META-INF/container.xml', text: containerXml(opfPath) },
      { path: opfPath, text: opfXml }
    ])
  )

describe('parseOpf', () => {
  it('书名压空白；spine 按 itemref 顺序；itemref 指向不存在的 item 跳过；NCX 路径按 OPF 目录拼', () => {
    const xml = opf({
      title: 'My  Book ',
      docs: [
        { id: 'ncx', href: 'toc.ncx', role: 'ncx' },
        { id: 'c1', href: 'Text/c1.xhtml' },
        { id: 'c2', href: 'Text/c2.xhtml' }
      ]
    }).replace('<spine>', '<spine><itemref idref="ghost"/>')
    expect(parseOpf(filesOf(xml), 'OEBPS/content.opf')).toEqual({
      title: 'My Book',
      spine: [{ path: 'OEBPS/Text/c1.xhtml' }, { path: 'OEBPS/Text/c2.xhtml' }],
      tocPath: 'OEBPS/toc.ncx'
    })
  })

  it('EPUB 3：没有 NCX 时取 properties="nav" 的文档当目录；两者都没有 → null', () => {
    const withNav = filesOf(
      opf({ docs: [{ id: 'nav', href: 'nav.xhtml', role: 'nav' }, { id: 'c1', href: 'c1.xhtml' }] }),
      'PKG/book.opf'
    )
    expect(parseOpf(withNav, 'PKG/book.opf')).toEqual({
      title: '',
      spine: [{ path: 'PKG/nav.xhtml' }, { path: 'PKG/c1.xhtml' }],
      tocPath: 'PKG/nav.xhtml'
    })
    expect(parseOpf(filesOf(opf({ docs: [{ id: 'c1', href: 'c1.xhtml' }] })), 'OEBPS/content.opf').tocPath).toBeNull()
  })

  it('spine 为空 / 没有 OPF 文件 → FILE_UNREADABLE', () => {
    expect(() =>
      parseOpf(filesOf(opf({ docs: [{ id: 'ncx', href: 't.ncx', role: 'ncx' }] })), 'OEBPS/content.opf')
    ).toThrow(expect.objectContaining({ code: 'FILE_UNREADABLE' }))
    expect(() => parseOpf(new Map(), 'OEBPS/content.opf')).toThrow(
      expect.objectContaining({ code: 'FILE_UNREADABLE', message: '不是有效的 EPUB 文件' })
    )
  })
})
