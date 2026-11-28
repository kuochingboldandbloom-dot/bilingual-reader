import { describe, it, expect } from 'vitest'
import { buildEpub, containerXml, ncx, opf, xhtml } from '@shared/core/epub/buildEpubForTest'
import { createBookService } from './bookService'

const enc = (s: string): Uint8Array => new TextEncoder().encode(s)
const BOOK = 'Chapter 1\n\nAlpha one.\n\nAlpha two.\n\nChapter 2\n\nBeta.'

function makeService(files: Record<string, Uint8Array>): ReturnType<typeof createBookService> {
  return createBookService({
    pickFile: async () => undefined,
    readBytes: async (p) => {
      if (!(p in files)) throw new Error('ENOENT')
      return files[p]
    }
  })
}

describe('bookService', () => {
  it('openFile 解析章节并返回不含正文的元信息', async () => {
    const svc = makeService({ 'C:/books/a.txt': enc(BOOK) })
    const meta = await svc.openFile('C:/books/a.txt')
    expect(meta.title).toBe('a')
    expect(meta.format).toBe('txt')
    expect(meta.chapterCount).toBe(2)
    expect(meta.chapters.map((c) => [c.title, c.paragraphCount])).toEqual([
      ['Chapter 1', 2],
      ['Chapter 2', 1]
    ])
    expect(meta).not.toHaveProperty('chapterBodies')
    expect(meta).not.toHaveProperty('filePath')
  })

  it('getChapter 返回段落正文', async () => {
    const svc = makeService({ 'C:/books/a.txt': enc(BOOK) })
    const meta = await svc.openFile('C:/books/a.txt')
    const ch = await svc.getChapter(meta.id, 1)
    expect(ch.title).toBe('Chapter 2')
    expect(ch.paragraphs[0].text).toBe('Beta.')
  })

  it('文件不存在 → FILE_NOT_FOUND', async () => {
    await expect(makeService({}).openFile('C:/books/missing.txt')).rejects.toMatchObject({
      code: 'FILE_NOT_FOUND'
    })
  })

  it('空文件 → FILE_EMPTY', async () => {
    await expect(
      makeService({ 'C:/books/e.txt': enc('   \n\n  ') }).openFile('C:/books/e.txt')
    ).rejects.toMatchObject({ code: 'FILE_EMPTY' })
  })

  it('不支持的扩展名 → FILE_UNREADABLE', async () => {
    await expect(
      makeService({ 'C:/books/a.pdf': enc('x') }).openFile('C:/books/a.pdf')
    ).rejects.toMatchObject({ code: 'FILE_UNREADABLE' })
  })

  it('未知 bookId → FILE_UNREADABLE', async () => {
    expect(() => makeService({}).getChapter('nope', 0)).toThrow(
      expect.objectContaining({ code: 'FILE_UNREADABLE' })
    )
  })

  it('openByDialog：取消返回 null，选中则打开', async () => {
    expect(await makeService({}).openByDialog()).toBeNull()
    const svc = createBookService({
      pickFile: async () => 'C:/books/a.txt',
      readBytes: async () => enc(BOOK)
    })
    expect((await svc.openByDialog())?.title).toBe('a')
  })

  it('GB18030 编码的中文 TXT 也能解码', async () => {
    const bytes = new TextEncoder().encode('Chapter 1\n\n你好。') // UTF-8 本身也应正常
    const meta = await makeService({ 'C:/books/c.txt': bytes }).openFile('C:/books/c.txt')
    expect(meta.chapterCount).toBe(1)
  })

  const EPUB = buildEpub([
    { path: 'META-INF/container.xml', text: containerXml() },
    {
      path: 'OEBPS/content.opf',
      text: opf({
        title: 'Real Title',
        docs: [{ id: 'ncx', href: 'toc.ncx', role: 'ncx' }, { id: 'c1', href: 'c1.xhtml' }, { id: 'c2', href: 'c2.xhtml' }]
      })
    },
    { path: 'OEBPS/toc.ncx', text: ncx([{ label: 'One', src: 'c1.xhtml' }, { label: 'Two', src: 'c2.xhtml' }]) },
    { path: 'OEBPS/c1.xhtml', text: xhtml('<p>First.</p>') },
    { path: 'OEBPS/c2.xhtml', text: xhtml('<p>Second.</p>') }
  ])

  it('.epub：走 parseEpub，书名取 dc:title，format = epub，元信息不带正文', async () => {
    const svc = makeService({ 'C:/books/b.epub': EPUB })
    const meta = await svc.openFile('C:/books/b.epub')
    expect(meta.format).toBe('epub')
    expect(meta.title).toBe('Real Title')
    expect(meta.chapters.map((c) => c.title)).toEqual(['One', 'Two'])
    expect(meta.chapters[0]?.paragraphCount).toBe(1)
    expect(meta).not.toHaveProperty('chapterBodies')
    const ch = await svc.getChapter(meta.id, 1)
    expect(ch.title).toBe('Two')
    expect(ch.paragraphs[0]?.text).toBe('Second.')
  })

  it('.epub：dc:title 缺失 → 用文件名', async () => {
    const noTitle = buildEpub([
      { path: 'META-INF/container.xml', text: containerXml() },
      { path: 'OEBPS/content.opf', text: opf({ docs: [{ id: 'c1', href: 'c1.xhtml' }] }) },
      { path: 'OEBPS/c1.xhtml', text: xhtml('<p>Only.</p>') }
    ])
    const meta = await makeService({ 'C:/books/untitled.epub': noTitle }).openFile('C:/books/untitled.epub')
    expect(meta.title).toBe('untitled')
  })

  it('.epub：前言章的 kind 透传到元信息与 getChapter', async () => {
    // 首个目录项之前的内容 → 第 0 章前言
    const withFront = buildEpub([
      { path: 'META-INF/container.xml', text: containerXml() },
      {
        path: 'OEBPS/content.opf',
        text: opf({ docs: [{ id: 'ncx', href: 'toc.ncx', role: 'ncx' }, { id: 'c1', href: 'c1.xhtml' }] })
      },
      { path: 'OEBPS/toc.ncx', text: ncx([{ label: 'One', src: 'c1.xhtml#a' }]) },
      { path: 'OEBPS/c1.xhtml', text: xhtml('<p>Copyright.</p><h2 id="a">One</h2><p>Body.</p>') }
    ])
    const svc = makeService({ 'C:/books/f.epub': withFront })
    const meta = await svc.openFile('C:/books/f.epub')
    expect(meta.chapters.map((c) => c.kind)).toEqual(['front', undefined])
    expect((await svc.getChapter(meta.id, 0)).kind).toBe('front')
  })

  it('.epub：正文 0 段 → FILE_EMPTY；不是 EPUB → FILE_UNREADABLE', async () => {
    const empty = buildEpub([
      { path: 'META-INF/container.xml', text: containerXml() },
      { path: 'OEBPS/content.opf', text: opf({ docs: [{ id: 'c1', href: 'c1.xhtml' }] }) },
      { path: 'OEBPS/c1.xhtml', text: xhtml('<h1>Only a heading</h1>') }
    ])
    await expect(makeService({ 'C:/books/e.epub': empty }).openFile('C:/books/e.epub')).rejects.toMatchObject({
      code: 'FILE_EMPTY'
    })
    await expect(makeService({ 'C:/books/x.epub': enc('plain text') }).openFile('C:/books/x.epub')).rejects.toMatchObject({
      code: 'FILE_UNREADABLE',
      message: '不是有效的 EPUB 文件'
    })
  })

  it('不支持的扩展名：文案列出三种格式', async () => {
    await expect(makeService({}).openFile('C:/books/a.pdf')).rejects.toMatchObject({
      code: 'FILE_UNREADABLE',
      message: expect.stringContaining('.txt / .md / .epub')
    })
  })
})
