import { ipcMain } from 'electron'
import { IPC, type ChapterRequest } from '@shared/ipc-contract'
import type { BookService } from '../services/bookService'
import { wrap } from './wrap'

export function registerBookHandlers(
  books: Pick<BookService, 'openByDialog' | 'getChapter'>
): void {
  ipcMain.handle(IPC.DIALOG_OPEN_BOOK, () => wrap(() => books.openByDialog()))
  ipcMain.handle(IPC.BOOK_GET_CHAPTER, (_e, req: ChapterRequest) =>
    wrap(() => books.getChapter(req.bookId, req.chapterIndex))
  )
}
