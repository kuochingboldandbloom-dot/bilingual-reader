import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import type { Book, BookMeta, Chapter } from '@shared/types'
import { appError } from '@shared/errors'
import { decodeBuffer } from '@shared/core/encoding'
import { parsePlainText } from '@shared/core/parsePlainText'

export interface BookServiceDeps {
  /** 返回用户选中的文件路径；取消返回 undefined。由 ipc 层注入系统对话框 */
  pickFile: () => Promise<string | undefined>
  readBytes?: (path: string) => Promise<Uint8Array>
}

const SUPPORTED: ReadonlySet<string> = new Set(['.txt', '.md'])

const metaOf = (book: Book): BookMeta => ({
  id: book.id,
  title: book.title,
  format: book.format,
  chapterCount: book.chapterCount,
  chapters: book.chapters
})

export interface BookService {
  openByDialog: () => Promise<BookMeta | null>
  openFile: (filePath: string) => Promise<BookMeta>
  getChapter: (bookId: string, chapterIndex: number) => Chapter
}

/** 书只放在主进程内存；渲染进程通过 IPC 按章取正文，永远拿不到完整文本 */
export function createBookService(deps: BookServiceDeps): BookService {
  const books = new Map<string, Book>()
  const readBytes = deps.readBytes ?? ((p: string) => readFile(p))

  async function openFile(filePath: string): Promise<BookMeta> {
    const ext = extname(filePath).toLowerCase()
    if (!SUPPORTED.has(ext))
      throw appError('FILE_UNREADABLE', `暂不支持 ${ext || '无扩展名'} 文件，请选择 .txt 或 .md`)
    let bytes: Uint8Array
    try {
      bytes = await readBytes(filePath)
    } catch {
      throw appError('FILE_NOT_FOUND', `无法读取文件：${filePath}`)
    }
    const format = ext.slice(1) as 'txt' | 'md'
    const chapters = parsePlainText(decodeBuffer(bytes), format)
    if (!chapters.length) throw appError('FILE_EMPTY', '文件里没有可读的段落')
    const id = createHash('sha256').update(filePath).digest('hex').slice(0, 16)
    const book: Book = {
      id,
      title: basename(filePath, extname(filePath)),
      format,
      filePath,
      chapterCount: chapters.length,
      chapters: chapters.map((c) => ({
        index: c.index,
        title: c.title,
        paragraphCount: c.paragraphs.length
      })),
      chapterBodies: chapters.map((c) => c.paragraphs)
    }
    books.set(id, book)
    return metaOf(book)
  }

  async function openByDialog(): Promise<BookMeta | null> {
    const picked = await deps.pickFile()
    return picked ? openFile(picked) : null
  }

  function getChapter(bookId: string, chapterIndex: number): Chapter {
    const book = books.get(bookId)
    const paragraphs = book?.chapterBodies[chapterIndex]
    if (!book || !paragraphs) throw appError('FILE_UNREADABLE', '找不到该章节')
    return { index: chapterIndex, title: book.chapters[chapterIndex].title, paragraphs }
  }

  return { openByDialog, openFile, getChapter }
}
