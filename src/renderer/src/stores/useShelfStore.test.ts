import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useShelfStore } from './useShelfStore'
import { useReaderStore } from './useReaderStore'
import { shelfApi } from '@renderer/api'
import type { AppError, ShelfEntry } from '@shared/types'

vi.mock('@renderer/api', () => ({
  shelfApi: {
    list: vi.fn(),
    info: vi.fn(),
    open: vi.fn(),
    relocate: vi.fn(),
    remove: vi.fn(),
    saveProgress: vi.fn()
  },
  bookApi: { importBook: vi.fn(), getChapter: vi.fn() },
  translateApi: { paragraph: vi.fn() },
  settingsApi: { status: vi.fn() }
}))

const entry = (over: Partial<ShelfEntry> = {}): ShelfEntry => ({
  id: 'b1',
  title: 'Book',
  format: 'epub',
  chapterCount: 2,
  addedAt: 1,
  lastOpenedAt: 2,
  progress: null,
  exists: true,
  ...over
})
const notFound: AppError = {
  code: 'FILE_NOT_FOUND',
  message: '无法读取文件：x',
  retryable: false
}

describe('useShelfStore', () => {
  let reader: ReturnType<typeof useReaderStore>
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    vi.mocked(shelfApi.list).mockResolvedValue([entry()])
    vi.mocked(shelfApi.info).mockResolvedValue({
      libraryDir: 'C:/Users/me/Documents/Bilingual Reader Library'
    })
    vi.mocked(shelfApi.remove).mockResolvedValue([])
    vi.mocked(shelfApi.relocate).mockResolvedValue(null)
    reader = useReaderStore()
    vi.spyOn(reader, 'openFromShelf').mockResolvedValue(undefined)
  })

  it('load：拉书架与书库位置', async () => {
    const s = useShelfStore()
    await s.load()
    expect(s.books.map((b) => b.id)).toEqual(['b1'])
    expect(s.libraryDir).toBe('C:/Users/me/Documents/Bilingual Reader Library')
  })

  it('open：文件在 → 交给阅读 store 打开', async () => {
    const s = useShelfStore()
    await s.load()
    await s.open('b1')
    expect(reader.openFromShelf).toHaveBeenCalledWith(entry())
    expect(shelfApi.relocate).not.toHaveBeenCalled()
  })

  it('open：文件不在 → 走重新找到，不直接打开', async () => {
    vi.mocked(shelfApi.list).mockResolvedValue([entry({ exists: false })])
    const s = useShelfStore()
    await s.load()
    await s.open('b1')
    expect(shelfApi.relocate).toHaveBeenCalledWith('b1')
    expect(reader.openFromShelf).not.toHaveBeenCalled()
  })

  it('open：主进程报错 → 显示在横幅', async () => {
    vi.spyOn(reader, 'openFromShelf').mockRejectedValue(notFound)
    const s = useShelfStore()
    s.books = [entry()]
    s.notice = { code: 'FILE_UNREADABLE', message: '旧提示', retryable: false }
    await s.open('b1')
    expect(s.notice).toEqual(notFound)
  })

  it('relocate：取消 → 什么都不变', async () => {
    const s = useShelfStore()
    s.books = [entry({ exists: false })]
    await s.relocate('b1')
    expect(reader.openFromShelf).not.toHaveBeenCalled()
    expect(shelfApi.list).not.toHaveBeenCalled()
  })

  it('relocate：成功 → 刷新列表，打开返回的条目（带保留下来的进度）', async () => {
    const moved = entry({
      progress: { chapterIndex: 1, paragraphIndex: 0, chapterTitle: 'Ch2' }
    })
    vi.mocked(shelfApi.relocate).mockResolvedValue(moved)
    vi.mocked(shelfApi.list).mockResolvedValue([moved])
    const s = useShelfStore()
    s.books = [entry({ exists: false })]
    await s.relocate('b1')
    expect(s.books).toEqual([moved])
    expect(reader.openFromShelf).toHaveBeenCalledWith(moved)
  })

  it('relocate：选了坏文件 → 横幅，书架不动', async () => {
    vi.mocked(shelfApi.relocate).mockRejectedValue(notFound)
    const s = useShelfStore()
    s.books = [entry({ exists: false })]
    await s.relocate('b1')
    expect(s.notice).toEqual(notFound)
    // Pinia 暴露的是响应式代理，不能比引用；比内容 + 确认没有重新拉列表
    expect(s.books).toEqual([entry({ exists: false })])
    expect(shelfApi.list).not.toHaveBeenCalled()
  })

  it('remove', async () => {
    const s = useShelfStore()
    s.books = [entry()]
    await s.remove('b1')
    expect(s.books).toEqual([])
    expect(shelfApi.remove).toHaveBeenCalledWith('b1')
  })
})
