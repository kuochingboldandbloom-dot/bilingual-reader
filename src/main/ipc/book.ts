import { ipcMain } from 'electron'
import { IPC, type ChapterRequest } from '@shared/ipc-contract'
import type { BookService } from '../services/bookService'
import { wrap } from './wrap'

export function registerBookHandlers(books: Pick<BookService, 'getChapter'>): void {
  ipcMain.handle(IPC.BOOK_GET_CHAPTER, (_e, req: ChapterRequest) =>
    wrap(() => books.getChapter(req.bookId, req.chapterIndex))
  )
}
