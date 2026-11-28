import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type {
  AppError,
  BookMeta,
  Chapter,
  ParaState,
  ReadingProgress,
  SettingsStatus,
  ShelfEntry,
  Translation
} from '@shared/types'
import { clampConcurrency } from '@shared/core/concurrency'
import { filterNewNotes } from '@shared/core/notes'
import { bookApi, settingsApi, translateApi, shelfApi } from '@renderer/api'

/**
 * 阅读页状态。bet②：worker 池并发翻译 + 缓存计数 + 注释按阅读顺序去重；bet④b：当前段落、恢复位置、进度写盘。
 * 规则：切章或遇到不可重试错误时 runToken+1，所有旧队列的异步结果因 token 不匹配而被丢弃
 *（主进程那边照常把结果写进缓存，所以切换章节不浪费已发出的请求）。
 */
export const useReaderStore = defineStore('reader', () => {
  const book = ref<BookMeta | null>(null)
  const chapterIndex = ref(0)
  const chapter = ref<Chapter | null>(null)
  const translations = ref<Record<number, Translation>>({})
  const states = ref<Record<number, ParaState>>({})
  const errors = ref<Record<number, AppError>>({})
  const settings = ref<SettingsStatus | null>(null)
  /** 本章缓存命中数 */
  const cachedCount = ref(0)
  /** 本书本次会话翻过的全部译文：章号 → 段号 → Translation。去重按它的顺序算 */
  const allTranslations = ref<Record<number, Record<number, Translation>>>({})
  /** 不可重试的错误：显示横幅并停止整条队列 */
  const banner = ref<AppError | null>(null)
  /** 打开书 / 加载章节失败的一次性提示 */
  const notice = ref<AppError | null>(null)
  /** 一次性提示（不是错误），如「这本书已在书架中」 */
  const hint = ref<string | null>(null)
  /** 顶部第一个还没滚出视口的段落；进度按它存 */
  const currentParagraph = ref(0)
  /** 恢复位置 / 切章后要滚到的段；ReaderView 滚完调 clearScrollTarget */
  const scrollTarget = ref<{ para: number } | null>(null)
  /** 进度节流：滚动时最多每秒写一次 */
  const PROGRESS_INTERVAL = 1000
  let progressTimer: ReturnType<typeof setTimeout> | undefined
  let progressDirty = false
  const queueBusy = ref(false)
  let runToken = 0

  const canPrev = computed(() => chapterIndex.value > 0)
  const canNext = computed(() => !!book.value && chapterIndex.value < book.value.chapterCount - 1)
  const total = computed(() => chapter.value?.paragraphs.length ?? 0)
  const done = computed(() => Object.values(states.value).filter((s) => s === 'ready').length)

  /**
   * 当前章实际显示的译文：注释按「章 → 段」顺序去过重。
   * 早段的译文晚到时，后段里同术语的注释会自动消失——这是正确行为，不是 bug。
   */
  const visible = computed<Record<number, Translation>>(() => {
    const seen = new Set<string>()
    const out: Record<number, Translation> = {}
    const chapterNos = Object.keys(allTranslations.value)
      .map(Number)
      .sort((a, b) => a - b)
    for (const ci of chapterNos) {
      const paras = allTranslations.value[ci] ?? {}
      const paraNos = Object.keys(paras)
        .map(Number)
        .sort((a, b) => a - b)
      for (const pi of paraNos) {
        const t = paras[pi]
        if (!t) continue
        const notes = filterNewNotes(seen, t.notes)
        if (ci === chapterIndex.value)
          out[pi] = notes.length === t.notes.length ? t : { ...t, notes }
      }
    }
    return out
  })

  const setState = (i: number, s: ParaState): void => {
    states.value = { ...states.value, [i]: s }
  }

  async function loadSettings(): Promise<void> {
    settings.value = await settingsApi.status()
  }

  /** 进度写盘：书与章都就绪才有意义；失败静默（丢一次不影响阅读） */
  function saveProgress(): void {
    const meta = book.value
    const ch = chapter.value
    if (!meta || !ch) return
    void shelfApi
      .saveProgress(meta.id, {
        chapterIndex: ch.index,
        paragraphIndex: currentParagraph.value,
        chapterTitle: ch.title
      })
      .catch(() => {})
  }

  function markProgressDirty(): void {
    progressDirty = true
    if (progressTimer) return
    progressTimer = setTimeout(() => {
      progressTimer = undefined
      if (!progressDirty) return
      progressDirty = false
      saveProgress()
    }, PROGRESS_INTERVAL)
  }

  function flushProgress(): void {
    if (progressTimer) {
      clearTimeout(progressTimer)
      progressTimer = undefined
    }
    progressDirty = false
    saveProgress()
  }

  function setCurrentParagraph(i: number): void {
    if (i === currentParagraph.value) return
    currentParagraph.value = i
    markProgressDirty()
  }

  function clearScrollTarget(): void {
    scrollTarget.value = null
  }

  /** 对话框导入：复制进书库并登记。已在书架的书直接打开并回到它的进度 */
  async function importBook(): Promise<void> {
    notice.value = null
    hint.value = null
    if (!settings.value) await loadSettings()
    const result = await bookApi.importBook()
    if (!result) return
    if (!result.added) hint.value = '这本书已在书架中，直接打开'
    await openBook(result.meta, result.progress)
  }

  /** 从书架打开：路径由主进程从书架取 */
  async function openFromShelf(entry: ShelfEntry): Promise<void> {
    notice.value = null
    hint.value = null
    if (!settings.value) await loadSettings()
    const meta = await shelfApi.open(entry.id)
    await openBook(meta, entry.progress)
  }

  /**
   * 打开一本书。progress = 上次读到的位置（新导入为 null）。
   * 有进度且章号有效就回那一章那一段；否则从第一个正文章第 0 段开始。
   * EPUB 的第 0 章可能是版权页 / 献词合成的前言——但存的位置在前言也照回，那是用户自己点进去的。
   */
  async function openBook(meta: BookMeta, progress: ReadingProgress | null): Promise<void> {
    if (meta.id !== book.value?.id) allTranslations.value = {}
    book.value = meta
    let ci = meta.chapters.find((c) => c.kind !== 'front')?.index ?? 0
    let pi = 0
    if (progress && progress.chapterIndex >= 0 && progress.chapterIndex < meta.chapterCount) {
      ci = progress.chapterIndex
      const last = meta.chapters[ci].paragraphCount - 1
      pi = Math.min(Math.max(progress.paragraphIndex, 0), last)
    }
    await loadChapter(ci, pi)
  }

  /** scrollTo = 加载完要滚到的段；切章是 0，恢复位置是存下的段 */
  async function loadChapter(i: number, scrollTo = 0): Promise<void> {
    if (!book.value) return
    const token = ++runToken
    chapterIndex.value = i
    chapter.value = null
    translations.value = {}
    states.value = {}
    errors.value = {}
    cachedCount.value = 0
    banner.value = null
    queueBusy.value = false
    try {
      const next = await bookApi.getChapter({ bookId: book.value.id, chapterIndex: i })
      if (token !== runToken) return
      chapter.value = next
      states.value = Object.fromEntries(next.paragraphs.map((p) => [p.index, 'idle']))
      currentParagraph.value = scrollTo
      scrollTarget.value = { para: scrollTo }
      saveProgress()
    } catch (e) {
      if (token !== runToken) return
      notice.value = e as AppError
      return
    }
    void translateAll(scrollTo, token)
  }

  /** 回书架：进度先落盘，在途队列作废 */
  function backToShelf(): void {
    flushProgress()
    runToken++
    book.value = null
    chapter.value = null
    queueBusy.value = false
  }

  /** 从 start 起：先向后再向前；开 N 个 worker 轮流从队列取段，N = 设置的并发数（1–8） */
  async function translateAll(start: number, token = ++runToken): Promise<void> {
    const ch = chapter.value
    const meta = book.value
    if (!ch || !meta || !settings.value?.configured) return
    const n = ch.paragraphs.length
    const queue = [
      ...Array.from({ length: n - start }, (_, k) => start + k),
      ...Array.from({ length: start }, (_, k) => k)
    ]
    queueBusy.value = true
    const workerCount = Math.min(clampConcurrency(settings.value.concurrency), queue.length)
    const worker = async (): Promise<void> => {
      while (queue.length) {
        if (token !== runToken) return
        const i = queue.shift()
        if (i === undefined) return
        await translateOne(i, token)
      }
    }
    try {
      await Promise.all(Array.from({ length: workerCount }, worker))
    } finally {
      if (token === runToken) queueBusy.value = false
    }
  }

  async function translateOne(i: number, token = runToken): Promise<void> {
    const ch = chapter.value
    const meta = book.value
    if (!ch || !meta || translations.value[i] || states.value[i] === 'loading') return
    setState(i, 'loading')
    try {
      const { cached, ...t } = await translateApi.paragraph({
        bookId: meta.id,
        bookTitle: meta.title,
        chapterIndex: ch.index,
        chapterTitle: ch.title,
        paragraphIndex: i,
        text: ch.paragraphs[i].text,
        prevTail: ch.paragraphs[i - 1]?.text.slice(-200) ?? ''
      })
      if (token !== runToken) return
      translations.value = { ...translations.value, [i]: t }
      allTranslations.value = {
        ...allTranslations.value,
        [ch.index]: { ...(allTranslations.value[ch.index] ?? {}), [i]: t }
      }
      if (cached) cachedCount.value++
      setState(i, 'ready')
    } catch (e) {
      if (token !== runToken) return
      const err = e as AppError
      errors.value = { ...errors.value, [i]: err }
      setState(i, 'error')
      if (!err.retryable) {
        banner.value = err
        runToken++
        queueBusy.value = false
        // 其他 worker 的结果会被 token 挡掉，这里把它们脚下的 loading 收回 idle
        const reset: Record<number, ParaState> = {}
        for (const [k, s] of Object.entries(states.value)) reset[+k] = s === 'loading' ? 'idle' : s
        states.value = reset
      }
    }
  }

  async function retry(i: number): Promise<void> {
    if (banner.value || states.value[i] !== 'error') return
    await translateOne(i)
  }

  function prev(): void {
    if (canPrev.value) void loadChapter(chapterIndex.value - 1)
  }

  function next(): void {
    if (canNext.value) void loadChapter(chapterIndex.value + 1)
  }

  /** 跳到任意章；越界或已在当前章则不动 */
  function goTo(i: number): void {
    const n = book.value?.chapterCount ?? 0
    if (i < 0 || i >= n || i === chapterIndex.value) return
    void loadChapter(i)
  }

  return {
    book,
    chapterIndex,
    chapter,
    translations,
    visible,
    allTranslations,
    states,
    errors,
    settings,
    cachedCount,
    banner,
    notice,
    hint,
    currentParagraph,
    scrollTarget,
    queueBusy,
    canPrev,
    canNext,
    total,
    done,
    loadSettings,
    importBook,
    openFromShelf,
    setCurrentParagraph,
    clearScrollTarget,
    backToShelf,
    retry,
    prev,
    next,
    goTo
  }
})
