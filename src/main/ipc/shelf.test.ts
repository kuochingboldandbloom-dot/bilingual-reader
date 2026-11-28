import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipcMain, shell } from 'electron'
import type { Result } from '@shared/types'
import { appError } from '@shared/errors'
import { IPC } from '@shared/ipc-contract'
import { bookIdOf } from '../services/bookId'
import { registerShelfHandlers, type ShelfHandlersDeps } from './shelf'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, shell: { openPath: vi.fn() } }))

type Listener = (e: unknown, ...args: unknown[]) => Promise<Result<unknown>>
const call = async (channel: string, ...args: unknown[]): Promise<Result<unknown>> => {
  const hit = vi.mocked(ipcMain.handle).mock.calls.find((c) => c[0] === channel)
  if (!hit) throw new Error(`没有注册 ${channel}`)
  return (hit[1] as unknown as Listener)({}, ...args)
}

const DIR = 'C:/Users/me/Documents/Bilingual Reader Library'
const SRC = 'C:/dl/a.txt'
const DEST = `${DIR}/a.txt`
const meta = {
  id: bookIdOf(DEST),
  title: 'a',
  format: 'txt' as const,
  chapterCount: 2,
  chapters: []
}
const progress = { chapterIndex: 1, paragraphIndex: 0, chapterTitle: 'Ch2' }
const entry = { ...meta, addedAt: 1, lastOpenedAt: 2, progress, exists: true }

const deps = {
  books: { openFile: vi.fn() },
  library: { dir: DIR, planTarget: vi.fn(), copy: vi.fn() },
  shelf: {
    list: vi.fn(),
    pathOf: vi.fn(),
    touch: vi.fn(),
    saveProgress: vi.fn(),
    updatePath: vi.fn(),
    remove: vi.fn()
  },
  pickFile: vi.fn()
}

beforeEach(() => {
  vi.clearAllMocks()
  registerShelfHandlers(deps as unknown as ShelfHandlersDeps)
  deps.pickFile.mockResolvedValue(SRC)
  deps.books.openFile.mockImplementation(async (p: string) => ({ ...meta, id: bookIdOf(p) }))
  deps.library.planTarget.mockResolvedValue({ destPath: DEST, reused: false })
  deps.library.copy.mockResolvedValue(undefined)
  deps.shelf.list.mockReturnValue([])
  deps.shelf.touch.mockReturnValue(true)
})

describe('导入 dialog:importBook', () => {
  it('取消 → null，什么都不做', async () => {
    deps.pickFile.mockResolvedValue(undefined)
    expect(await call(IPC.DIALOG_IMPORT_BOOK)).toEqual({ ok: true, value: null })
    expect(deps.books.openFile).not.toHaveBeenCalled()
  })

  it('新书：解析源文件 → 定目标 → 复制 → 以书库路径打开 → 登记', async () => {
    expect(await call(IPC.DIALOG_IMPORT_BOOK)).toEqual({
      ok: true,
      value: { meta, added: true, progress: null }
    })
    expect(deps.books.openFile.mock.calls.map((c) => c[0])).toEqual([SRC, DEST])
    expect(deps.library.planTarget).toHaveBeenCalledWith(SRC)
    expect(deps.library.copy).toHaveBeenCalledWith(SRC, DEST)
    expect(deps.shelf.touch).toHaveBeenCalledWith(meta, DEST)
  })

  it('书库里已有同一份：不复制', async () => {
    deps.library.planTarget.mockResolvedValue({ destPath: DEST, reused: true })
    await call(IPC.DIALOG_IMPORT_BOOK)
    expect(deps.library.copy).not.toHaveBeenCalled()
    expect(deps.shelf.touch).toHaveBeenCalled()
  })

  it('已在书架：added=false，并带回它的进度', async () => {
    deps.shelf.touch.mockReturnValue(false)
    deps.shelf.list.mockReturnValue([entry])
    expect(await call(IPC.DIALOG_IMPORT_BOOK)).toEqual({
      ok: true,
      value: { meta, added: false, progress }
    })
  })

  it('源文件解析失败：不定目标、不复制、不登记', async () => {
    deps.books.openFile.mockRejectedValueOnce(appError('FILE_UNREADABLE', '坏文件'))
    expect(await call(IPC.DIALOG_IMPORT_BOOK)).toEqual({
      ok: false,
      error: { code: 'FILE_UNREADABLE', message: '坏文件', retryable: false }
    })
    expect(deps.library.planTarget).not.toHaveBeenCalled()
    expect(deps.shelf.touch).not.toHaveBeenCalled()
  })

  it('复制失败：不以书库路径打开、不登记', async () => {
    deps.library.copy.mockRejectedValueOnce(appError('FILE_UNREADABLE', '复制到书库失败：x'))
    expect(await call(IPC.DIALOG_IMPORT_BOOK)).toMatchObject({ ok: false })
    expect(deps.books.openFile).toHaveBeenCalledTimes(1)
    expect(deps.shelf.touch).not.toHaveBeenCalled()
  })
})

describe('shelf:*', () => {
  it('list / info', async () => {
    deps.shelf.list.mockReturnValue([entry])
    expect(await call(IPC.SHELF_LIST)).toEqual({ ok: true, value: [entry] })
    expect(await call(IPC.SHELF_INFO)).toEqual({ ok: true, value: { libraryDir: DIR } })
  })

  it('open：路径由主进程从书架取，成功后 touch', async () => {
    deps.shelf.pathOf.mockReturnValue(DEST)
    expect(await call(IPC.SHELF_OPEN, { bookId: meta.id })).toEqual({ ok: true, value: meta })
    expect(deps.books.openFile).toHaveBeenCalledWith(DEST)
    expect(deps.shelf.touch).toHaveBeenCalledWith(meta, DEST)
  })

  it('open：不在书架 → FILE_NOT_FOUND，不去读盘', async () => {
    deps.shelf.pathOf.mockReturnValue(undefined)
    expect(await call(IPC.SHELF_OPEN, { bookId: 'nope' })).toMatchObject({
      ok: false,
      error: { code: 'FILE_NOT_FOUND', message: '这本书不在书架里' }
    })
    expect(deps.books.openFile).not.toHaveBeenCalled()
  })

  it('relocate：取消 → null，书架不动', async () => {
    deps.shelf.pathOf.mockReturnValue(DEST)
    deps.pickFile.mockResolvedValue(undefined)
    expect(await call(IPC.SHELF_RELOCATE, { bookId: 'old' })).toEqual({ ok: true, value: null })
    expect(deps.shelf.updatePath).not.toHaveBeenCalled()
  })

  it('relocate：成功 → 进书库、updatePath、touch、返回带进度的条目', async () => {
    deps.shelf.pathOf.mockReturnValue(DEST)
    deps.shelf.list.mockReturnValue([entry])
    expect(await call(IPC.SHELF_RELOCATE, { bookId: 'old' })).toEqual({ ok: true, value: entry })
    expect(deps.library.copy).toHaveBeenCalledWith(SRC, DEST)
    expect(deps.shelf.updatePath).toHaveBeenCalledWith('old', meta.id, DEST)
    expect(deps.shelf.touch).toHaveBeenCalledWith(meta, DEST)
  })

  it('relocate：选了坏文件 → 错误原样返回，书架不动', async () => {
    deps.shelf.pathOf.mockReturnValue(DEST)
    deps.books.openFile.mockRejectedValueOnce(appError('FILE_EMPTY', '文件里没有可读的段落'))
    expect(await call(IPC.SHELF_RELOCATE, { bookId: 'old' })).toMatchObject({ ok: false })
    expect(deps.shelf.updatePath).not.toHaveBeenCalled()
  })

  it('remove', async () => {
    deps.shelf.remove.mockReturnValue([entry])
    expect(await call(IPC.SHELF_REMOVE, { bookId: 'x' })).toEqual({ ok: true, value: [entry] })
    expect(deps.shelf.remove).toHaveBeenCalledWith('x')
  })

  it('saveProgress：合法就存，形状不对直接忽略', async () => {
    expect(await call(IPC.SHELF_SAVE_PROGRESS, { bookId: 'b1', progress })).toEqual({
      ok: true,
      value: undefined
    })
    expect(deps.shelf.saveProgress).toHaveBeenCalledWith('b1', progress)
    expect(
      await call(IPC.SHELF_SAVE_PROGRESS, {
        bookId: 'b1',
        progress: { chapterIndex: -1, paragraphIndex: 0, chapterTitle: '' }
      })
    ).toEqual({ ok: true, value: undefined })
    expect(await call(IPC.SHELF_SAVE_PROGRESS, { bookId: 'b1' })).toEqual({
      ok: true,
      value: undefined
    })
    expect(deps.shelf.saveProgress).toHaveBeenCalledTimes(1)
  })

  it('shell:openLibrary → 打开书库文件夹', async () => {
    vi.mocked(shell.openPath).mockResolvedValue('')
    await call(IPC.SHELL_OPEN_LIBRARY)
    expect(shell.openPath).toHaveBeenCalledWith(DIR)
  })
})
