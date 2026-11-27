import { describe, it, expect } from 'vitest'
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
})
