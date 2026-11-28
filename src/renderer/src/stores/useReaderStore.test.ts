import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useReaderStore } from './useReaderStore'
import { bookApi, translateApi, settingsApi } from '@renderer/api'
import type { AppError, Translation } from '@shared/types'

vi.mock('@renderer/api', () => ({
  bookApi: { importBook: vi.fn(), getChapter: vi.fn() },
  translateApi: { paragraph: vi.fn() },
  settingsApi: { status: vi.fn() }
}))

const meta = {
  id: 'b1',
  title: 'Book',
  format: 'txt' as const,
  chapterCount: 2,
  chapters: [
    { index: 0, title: 'Ch1', paragraphCount: 3 },
    { index: 1, title: 'Ch2', paragraphCount: 1 }
  ]
}
const ch1 = {
  index: 0,
  title: 'Ch1',
  paragraphs: [
    { index: 0, text: 'p0' },
    { index: 1, text: 'p1' },
    { index: 2, text: 'p2' }
  ]
}
const ch2 = { index: 1, title: 'Ch2', paragraphs: [{ index: 0, text: 'q0' }] }
const configured = { configured: true, model: 'm', concurrency: 4, settingsPath: 'x' }
const serverError: AppError = { code: 'SERVER', message: 'boom', retryable: true }
const configError: AppError = { code: 'CONFIG', message: 'bad key', retryable: false }

const okTranslate = async (req: {
  text: string
}): Promise<Translation & { cached: boolean }> => ({
  translation: `译 ${req.text}`,
  notes: [],
  model: 'm',
  promptVersion: 3,
  cached: false
})

describe('useReaderStore', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    vi.mocked(settingsApi.status).mockResolvedValue(configured)
    vi.mocked(bookApi.importBook).mockResolvedValue({ meta, added: true, progress: null })
    vi.mocked(bookApi.getChapter).mockImplementation(async (req) =>
      req.chapterIndex === 0 ? ch1 : ch2
    )
    vi.mocked(translateApi.paragraph).mockImplementation(okTranslate)
  })

  it('打开带前言的 EPUB：初始章是第一个正文章，不进前言', async () => {
    vi.mocked(bookApi.importBook).mockResolvedValue({
      added: true,
      progress: null,
      meta: {
        ...meta,
        format: 'epub',
        chapterCount: 3,
        chapters: [
          { index: 0, title: '前言', paragraphCount: 2, kind: 'front' },
          { index: 1, title: 'Ch1', paragraphCount: 3 },
          { index: 2, title: 'Ch2', paragraphCount: 1 }
        ]
      }
    })
    vi.mocked(bookApi.getChapter).mockImplementation(async (req) =>
      req.chapterIndex === 1 ? ch1 : { ...ch2, index: req.chapterIndex, title: '前言' }
    )
    const s = useReaderStore()
    await s.openBook()
    expect(s.chapterIndex).toBe(1)
    expect(s.chapter?.title).toBe('Ch1')
    expect(bookApi.getChapter).toHaveBeenCalledTimes(1)
    expect(bookApi.getChapter).toHaveBeenCalledWith({ bookId: 'b1', chapterIndex: 1 })
    // 前言仍可从目录栏进入
    s.goTo(0)
    await vi.waitFor(() => expect(s.chapterIndex).toBe(0))
  })

  it('openBook：加载设置、打开书、从第 0 段顺序翻译全部段落', async () => {
    const s = useReaderStore()
    await s.openBook()
    expect(s.book?.id).toBe('b1')
    expect(s.chapter?.paragraphs.length).toBe(3)
    expect(s.settings?.configured).toBe(true)
    await vi.waitFor(() => expect(s.done).toBe(3))
    expect(translateApi.paragraph).toHaveBeenCalledTimes(3)
    expect(s.translations[0]?.translation).toBe('译 p0')
    expect(s.states[2]).toBe('ready')
    expect(s.queueBusy).toBe(false)
    const calls = vi.mocked(translateApi.paragraph).mock.calls
    expect(calls[0]?.[0].text).toBe('p0')
    expect(calls[0]?.[0].prevTail).toBe('')
    expect(calls[1]?.[0].prevTail).toBe('p0')
    expect(calls[0]?.[0]).toMatchObject({
      bookId: 'b1',
      bookTitle: 'Book',
      chapterTitle: 'Ch1',
      paragraphIndex: 0
    })
  })

  it('未配置模型时不发请求', async () => {
    vi.mocked(settingsApi.status).mockResolvedValue({ ...configured, configured: false })
    const s = useReaderStore()
    await s.openBook()
    expect(translateApi.paragraph).not.toHaveBeenCalled()
    expect(s.settings?.configured).toBe(false)
    expect(Object.values(s.states)).toEqual(['idle', 'idle', 'idle'])
  })

  it('取消打开书时不改变状态', async () => {
    vi.mocked(bookApi.importBook).mockResolvedValue(null)
    const s = useReaderStore()
    await s.openBook()
    expect(s.book).toBeNull()
    expect(translateApi.paragraph).not.toHaveBeenCalled()
  })

  it('单段失败只影响该段，可手动重试', async () => {
    vi.mocked(translateApi.paragraph).mockRejectedValueOnce(serverError)
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(2))
    expect(s.states[0]).toBe('error')
    expect(s.errors[0]?.code).toBe('SERVER')
    expect(s.banner).toBeNull()
    await s.retry(0)
    expect(s.states[0]).toBe('ready')
    expect(s.done).toBe(3)
  })

  it('CONFIG 错误停止队列并显示横幅；其余进行中的段回到 idle', async () => {
    vi.mocked(translateApi.paragraph).mockRejectedValue(configError)
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.banner?.code).toBe('CONFIG'))
    // 并发 4：三段同时发出后才收到 CONFIG
    expect(translateApi.paragraph).toHaveBeenCalledTimes(3)
    expect(s.states[0]).toBe('error')
    expect(s.states[1]).toBe('idle')
    expect(s.states[2]).toBe('idle')
    expect(s.queueBusy).toBe(false)
    await s.retry(1)
    expect(translateApi.paragraph).toHaveBeenCalledTimes(3)
  })

  it('切章后旧队列失效、译文清空', async () => {
    let release: (v: Translation & { cached: boolean }) => void = () => {}
    vi.mocked(translateApi.paragraph).mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r
        })
    )
    const s = useReaderStore()
    await s.openBook()
    await s.next()
    expect(s.chapterIndex).toBe(1)
    expect(s.chapter?.title).toBe('Ch2')
    release({ translation: '迟到的 p0', notes: [], model: 'm', promptVersion: 3, cached: false })
    await Promise.resolve()
    await vi.waitFor(() => expect(s.done).toBe(1))
    expect(Object.values(s.translations).map((t) => t.translation)).not.toContain('迟到的 p0')
    expect(s.translations[0]?.translation).toBe('译 q0')
    expect(s.canNext).toBe(false)
    s.prev()
    await vi.waitFor(() => expect(s.chapter?.title).toBe('Ch1'))
    expect(s.canPrev).toBe(false)
  })

  it('goTo 直接跳章；越界或当前章不动', async () => {
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(3))
    s.goTo(5)
    s.goTo(-1)
    s.goTo(0)
    expect(s.chapterIndex).toBe(0)
    expect(bookApi.getChapter).toHaveBeenCalledTimes(1)
    s.goTo(1)
    await vi.waitFor(() => expect(s.chapter?.title).toBe('Ch2'))
    expect(s.chapterIndex).toBe(1)
  })

  it('并发数不超过设置值；段落按顺序取用', async () => {
    vi.mocked(settingsApi.status).mockResolvedValue({ ...configured, concurrency: 2 })
    let inFlight = 0
    let max = 0
    const started: string[] = []
    vi.mocked(translateApi.paragraph).mockImplementation(async (req) => {
      inFlight++
      max = Math.max(max, inFlight)
      started.push(req.text)
      await new Promise((r) => setTimeout(r, 5))
      inFlight--
      return { translation: `译 ${req.text}`, notes: [], model: 'm', promptVersion: 3, cached: false }
    })
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(3))
    expect(max).toBe(2)
    expect(started).toEqual(['p0', 'p1', 'p2'])
  })

  it('缓存命中计入 cachedCount，换章后重新计数', async () => {
    vi.mocked(translateApi.paragraph).mockImplementation(async (req) => ({
      translation: `译 ${req.text}`,
      notes: [],
      model: 'm',
      promptVersion: 3,
      cached: true
    }))
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(3))
    expect(s.cachedCount).toBe(3)
    s.next()
    await vi.waitFor(() => expect(s.done).toBe(1))
    expect(s.cachedCount).toBe(1)
  })

  it('同一术语在书内只显示一次，与返回顺序无关', async () => {
    vi.mocked(translateApi.paragraph).mockImplementation(async (req) => {
      const notes =
        req.text === 'p0'
          ? [{ term: 'the Widow', note: '寡妇' }]
          : [{ term: 'The widow', note: '重复' }, { term: 'Pap', note: '爸爸' }]
      // p0 故意最后返回
      await new Promise((r) => setTimeout(r, req.text === 'p0' ? 15 : 1))
      return { translation: `译 ${req.text}`, notes, model: 'm', promptVersion: 3, cached: false }
    })
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(3))
    expect(s.visible[0]?.notes.map((n) => n.term)).toEqual(['the Widow'])
    expect(s.visible[1]?.notes.map((n) => n.term)).toEqual(['Pap'])
    // p2 的两条（the widow、Pap）都在前面出现过了 → 不显示
    expect(s.visible[2]?.notes).toEqual([])
  })

  it('换书后去重记录清空，只保留新书的译文', async () => {
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(3))
    expect(s.allTranslations[0]?.[0]?.translation).toBe('译 p0')
    vi.mocked(bookApi.importBook).mockResolvedValue({
      meta: { ...meta, id: 'b2' },
      added: true,
      progress: null
    })
    vi.mocked(translateApi.paragraph).mockImplementation(async (req) => ({
      translation: `新书 ${req.text}`,
      notes: [],
      model: 'm',
      promptVersion: 3,
      cached: false
    }))
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(3))
    expect(s.book?.id).toBe('b2')
    expect(s.allTranslations[0]?.[0]?.translation).toBe('新书 p0')
  })
})
