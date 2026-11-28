import { describe, it, expect } from 'vitest'
import { unzip, findOpfPath, hasDrm, joinPath } from './zip'
import { buildEpub, containerXml, encryption } from './buildEpubForTest'

const enc = (s: string): Uint8Array => new TextEncoder().encode(s)

describe('zip', () => {
  it('unzip：路径 → 字节，目录项不要；非 zip 抛 FILE_UNREADABLE', () => {
    const files = unzip(
      buildEpub([
        { path: 'a/', text: '' },
        { path: 'a/b.txt', text: 'hi' },
        { path: 'mimetype', text: 'x' }
      ])
    )
    expect(new TextDecoder().decode(files.get('a/b.txt'))).toBe('hi')
    expect(files.size).toBe(2)
    expect(() => unzip(enc('not a zip at all'))).toThrow(
      expect.objectContaining({ code: 'FILE_UNREADABLE', message: '不是有效的 EPUB 文件' })
    )
  })

  it('findOpfPath：取 container.xml 的 rootfile；都没有 → 抛', () => {
    const files = unzip(buildEpub([{ path: 'META-INF/container.xml', text: containerXml('PKG/book.opf') }]))
    expect(findOpfPath(files)).toBe('PKG/book.opf')
    expect(findOpfPath(new Map([['x/book.opf', enc('<package/>')]]))).toBe('x/book.opf')
    expect(() => findOpfPath(new Map())).toThrow(expect.objectContaining({ code: 'FILE_UNREADABLE' }))
  })

  it('hasDrm：只加密字体不算 DRM；加密了正文就算', () => {
    const mk = (uris: string[]): Map<string, Uint8Array> =>
      unzip(buildEpub([{ path: 'META-INF/encryption.xml', text: encryption(uris) }]))
    expect(hasDrm(mk(['OEBPS/Fonts/a.otf', 'Fonts/b.ttf', 'OEBPS/font.woff2']))).toBe(false)
    expect(hasDrm(mk(['OEBPS/Fonts/a.otf', 'OEBPS/Text/ch1.xhtml']))).toBe(true)
    expect(hasDrm(new Map())).toBe(false)
  })

  it('joinPath：处理 ../ 与 %20', () => {
    expect(joinPath('OEBPS/', 'Text/ch1.xhtml')).toBe('OEBPS/Text/ch1.xhtml')
    expect(joinPath('OEBPS/', '../Text/ch1.xhtml')).toBe('Text/ch1.xhtml')
    expect(joinPath('OEBPS/', 'Text/a%20b.xhtml')).toBe('OEBPS/Text/a b.xhtml')
    expect(joinPath('', 'x.opf')).toBe('x.opf')
  })
})
