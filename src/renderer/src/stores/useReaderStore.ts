import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type {
  AppError,
  BookMeta,
  Chapter,
  ParaState,
  SettingsStatus,
  Translation
} from '@shared/types'
import { clampConcurrency } from '@shared/core/concurrency'
import { filterNewNotes } from '@shared/core/notes'
import { bookApi, settingsApi, translateApi } from '@renderer/api'

/**
 * 阅读页状态。bet②：worker 池并发翻译 + 缓存计数 + 注释按阅读顺序去重。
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
      const paraNos = Object.keys(paras).map(Number).sort((a, b) => a - b)
      for (const pi of paraNos) {
        const t = paras[pi]
        if (!t) continue
        const notes = filterNewNotes(seen, t.notes)
        if (ci === chapterIndex.value) out[pi] = notes.length === t.notes.length ? t : { ...t, notes }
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

  async function openBook(): Promise<void> {
    notice.value = null
    if (!settings.value) await loadSettings()
    const result = await bookApi.importBook()
    if (!result) return
    const meta = result.meta
    if (!meta) return
    if (meta.id !== book.value?.id) allTranslations.value = {}
    book.value = meta
    // EPUB 的第 0 章可能是版权页 / 献词合成的前言，打开书直接进第一个正文章
    await loadChapter(meta.chapters.find((c) => c.kind !== 'front')?.index ?? 0)
  }

  async function loadChapter(i: number): Promise<void> {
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
    } catch (e) {
      if (token !== runToken) return
      notice.value = e as AppError
      return
    }
    void translateAll(0, token)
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
    queueBusy,
    canPrev,
    canNext,
    total,
    done,
    loadSettings,
    openBook,
    retry,
    prev,
    next,
    goTo
  }
})
