// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import type { DOMWrapper, VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import Bookshelf from './Bookshelf.vue'
import { useShelfStore } from '@renderer/stores/useShelfStore'
import { useReaderStore } from '@renderer/stores/useReaderStore'
import { shellApi } from '@renderer/api'
import type { ShelfEntry } from '@shared/types'

vi.mock('@renderer/api', () => ({
  shelfApi: {
    list: vi.fn(),
    info: vi.fn(),
    open: vi.fn(),
    relocate: vi.fn(),
    remove: vi.fn(),
    saveProgress: vi.fn()
  },
  shellApi: { openUserData: vi.fn(), openLibrary: vi.fn() },
  bookApi: { importBook: vi.fn(), getChapter: vi.fn() },
  translateApi: { paragraph: vi.fn() },
  settingsApi: {
    status: vi.fn(),
    get: vi.fn(),
    save: vi.fn(),
    test: vi.fn(),
    listModels: vi.fn()
  }
}))

const LIB = 'C:/Users/me/Documents/Bilingual Reader Library'
const entry = (over: Partial<ShelfEntry> = {}): ShelfEntry => ({
  id: 'a',
  title: 'Huck Finn',
  format: 'epub',
  chapterCount: 46,
  addedAt: 1,
  lastOpenedAt: Date.now(),
  progress: { chapterIndex: 11, paragraphIndex: 34, chapterTitle: 'Chapter XII' },
  exists: true,
  ...over
})

interface Mounted {
  w: VueWrapper
  shelf: ReturnType<typeof useShelfStore>
  reader: ReturnType<typeof useReaderStore>
}

async function mountShelf(books: ShelfEntry[]): Promise<Mounted> {
  setActivePinia(createPinia())
  const shelf = useShelfStore()
  const reader = useReaderStore()
  vi.spyOn(shelf, 'load').mockResolvedValue(undefined)
  vi.spyOn(shelf, 'open').mockResolvedValue(undefined)
  vi.spyOn(shelf, 'remove').mockResolvedValue(undefined)
  vi.spyOn(reader, 'importBook').mockResolvedValue(undefined)
  shelf.books = books
  shelf.libraryDir = LIB
  const w = mount(Bookshelf)
  await flushPromises()
  return { w, shelf, reader }
}
const rows = (w: VueWrapper): DOMWrapper<Element>[] => w.findAll('[data-testid="shelf-row"]')
const removes = (w: VueWrapper): DOMWrapper<Element>[] =>
  w.findAll('[data-testid="shelf-remove"]')

describe('Bookshelf', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('挂载时加载书架', async () => {
    const { shelf } = await mountShelf([])
    expect(shelf.load).toHaveBeenCalledTimes(1)
  })

  it('空书架：导入引导，写明会复制进书库、原文件不动；没有行', async () => {
    const { w, reader } = await mountShelf([])
    const empty = w.get('[data-testid="empty"]')
    expect(empty.text()).toContain('原文件不动')
    expect(rows(w)).toHaveLength(0)
    await w.get('[data-testid="import"]').trigger('click')
    expect(reader.importBook).toHaveBeenCalledTimes(1)
  })

  it('一行一本书：书名、格式、章数、读到的章、相对时间', async () => {
    const { w } = await mountShelf([entry()])
    const text = rows(w)[0].text()
    expect(text).toContain('Huck Finn')
    expect(text).toContain('EPUB · 46 章')
    expect(text).toContain('读到 Chapter XII')
    expect(text).toContain('刚刚')
    expect(w.get('[data-testid="library-dir"]').text()).toContain(LIB)
  })

  it('没读过的书不显示「读到」', async () => {
    const { w } = await mountShelf([entry({ progress: null })])
    expect(rows(w)[0].text()).not.toContain('读到')
  })

  it('点行 → 打开这本书', async () => {
    const { w, shelf } = await mountShelf([entry()])
    await rows(w)[0].trigger('click')
    expect(shelf.open).toHaveBeenCalledWith('a')
  })

  it('文件不在了：整行标灰，提示重新找到；点击仍交给 store（由它走重新找到）', async () => {
    const { w, shelf } = await mountShelf([entry({ exists: false })])
    const row = rows(w)[0]
    // missing 标在外层 .row 上（整行标灰）；shelf-row 是内层的点击按钮，点「移除」不会误触打开
    expect(row.element.closest('.row')?.classList.contains('missing')).toBe(true)
    expect(row.text()).toContain('文件不在书库里')
    expect(row.text()).toContain('重新找到它')
    await row.trigger('click')
    expect(shelf.open).toHaveBeenCalledWith('a')
  })

  it('移除要两步：先变「确认移除？」并说明后果，再点才删', async () => {
    const { w, shelf } = await mountShelf([entry()])
    const btn = removes(w)[0]
    await btn.trigger('click')
    expect(shelf.remove).not.toHaveBeenCalled()
    expect(btn.text()).toContain('确认移除')
    expect(w.text()).toContain('不删书库里的副本')
    await btn.trigger('click')
    expect(shelf.remove).toHaveBeenCalledWith('a')
  })

  it('确认态 5 秒后复原；同一时刻只有一行在确认', async () => {
    vi.useFakeTimers()
    try {
      const { w, shelf } = await mountShelf([entry(), entry({ id: 'b', title: 'Other' })])
      const [a, b] = removes(w)
      await a.trigger('click')
      expect(a.text()).toContain('确认移除')
      await b.trigger('click')
      expect(a.text()).toBe('移除')
      expect(b.text()).toContain('确认移除')
      expect(shelf.remove).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(5000)
      await nextTick()
      expect(b.text()).toBe('移除')
    } finally {
      vi.useRealTimers()
    }
  })

  it('底部：打开书库文件夹', async () => {
    vi.mocked(shellApi.openLibrary).mockResolvedValue(undefined)
    const { w } = await mountShelf([entry()])
    await w.get('[data-testid="open-library"]').trigger('click')
    expect(shellApi.openLibrary).toHaveBeenCalledTimes(1)
  })
})
