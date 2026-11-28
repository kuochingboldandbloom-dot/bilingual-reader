import { ipcMain, shell } from 'electron'
import { appError } from '@shared/errors'
import { IPC, type SaveProgressRequest, type ShelfIdRequest } from '@shared/ipc-contract'
import type { BookMeta, ShelfEntry } from '@shared/types'
import type { BookService } from '../services/bookService'
import type { Library } from '../services/library'
import type { ShelfService } from '../services/shelfService'
import { wrap } from './wrap'

export interface ShelfHandlersDeps {
  books: Pick<BookService, 'openFile'>
  library: Library
  shelf: ShelfService
  /** 返回用户选中的文件路径；取消返回 undefined。由 index.ts 注入系统对话框 */
  pickFile: () => Promise<string | undefined>
}

/** 把一本书弄进书库：解析源文件 → 定目标 → 需要才复制 → 以书库路径打开。坏文件在第一步就被拒，不会进书库 */
async function bringIntoLibrary(
  deps: ShelfHandlersDeps,
  src: string
): Promise<{ destPath: string; meta: BookMeta }> {
  await deps.books.openFile(src)
  const { destPath, reused } = await deps.library.planTarget(src)
  if (!reused) await deps.library.copy(src, destPath)
  const meta = await deps.books.openFile(destPath)
  return { destPath, meta }
}

const count = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0

export function registerShelfHandlers(deps: ShelfHandlersDeps): void {
  ipcMain.handle(IPC.DIALOG_IMPORT_BOOK, () =>
    wrap(async () => {
      const src = await deps.pickFile()
      if (!src) return null
      const { destPath, meta } = await bringIntoLibrary(deps, src)
      const added = deps.shelf.touch(meta, destPath)
      const progress = deps.shelf.list().find((e) => e.id === meta.id)?.progress ?? null
      return { meta, added, progress }
    })
  )

  ipcMain.handle(IPC.SHELF_LIST, () => wrap(() => deps.shelf.list()))
  ipcMain.handle(IPC.SHELF_INFO, () => wrap(() => ({ libraryDir: deps.library.dir })))

  ipcMain.handle(IPC.SHELF_OPEN, (_e, req: ShelfIdRequest) =>
    wrap(async () => {
      const filePath = deps.shelf.pathOf(req.bookId)
      if (!filePath) throw appError('FILE_NOT_FOUND', '这本书不在书架里')
      const meta = await deps.books.openFile(filePath)
      deps.shelf.touch(meta, filePath)
      return meta
    })
  )

  ipcMain.handle(IPC.SHELF_RELOCATE, (_e, req: ShelfIdRequest) =>
    wrap(async (): Promise<ShelfEntry | null> => {
      if (!deps.shelf.pathOf(req.bookId)) throw appError('FILE_NOT_FOUND', '这本书不在书架里')
      const src = await deps.pickFile()
      if (!src) return null
      const { destPath, meta } = await bringIntoLibrary(deps, src)
      deps.shelf.updatePath(req.bookId, meta.id, destPath)
      deps.shelf.touch(meta, destPath)
      return deps.shelf.list().find((e) => e.id === meta.id) ?? null
    })
  )

  ipcMain.handle(IPC.SHELF_REMOVE, (_e, req: ShelfIdRequest) =>
    wrap(() => deps.shelf.remove(req.bookId))
  )

  ipcMain.handle(IPC.SHELF_SAVE_PROGRESS, (_e, req: SaveProgressRequest) =>
    wrap(() => {
      const p = req?.progress
      if (
        typeof req?.bookId !== 'string' ||
        !p ||
        !count(p.chapterIndex) ||
        !count(p.paragraphIndex) ||
        typeof p.chapterTitle !== 'string'
      )
        return
      deps.shelf.saveProgress(req.bookId, {
        chapterIndex: p.chapterIndex,
        paragraphIndex: p.paragraphIndex,
        chapterTitle: p.chapterTitle
      })
    })
  )

  ipcMain.handle(IPC.SHELL_OPEN_LIBRARY, () => wrap(() => shell.openPath(deps.library.dir)))
}
