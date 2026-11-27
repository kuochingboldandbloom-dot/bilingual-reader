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
import { bookApi, settingsApi, translateApi } from '@renderer/api'

/**
 * 阅读页状态。bet① 队列为顺序、并发 1；bet② 换成并发 4 + 缓存，state 形状不变。
 * 规则：切章或遇到不可重试错误时 runToken+1，所有旧队列的异步结果因 token 不匹配而被丢弃。
 */
export const useReaderStore = defineStore('reader', () => {
  const book = ref<BookMeta | null>(null)
  const chapterIndex = ref(0)
  const chapter = ref<Chapter | null>(null)
  const translations = ref<Record<number, Translation>>({})
  const states = ref<Record<number, ParaState>>({})
  const errors = ref<Record<number, AppError>>({})
  const settings = ref<SettingsStatus | null>(null)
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

  const setState = (i: number, s: ParaState): void => {
    states.value = { ...states.value, [i]: s }
  }

  async function loadSettings(): Promise<void> {
    settings.value = await settingsApi.status()
  }

  async function openBook(): Promise<void> {
    notice.value = null
    if (!settings.value) await loadSettings()
    const meta = await bookApi.open()
    if (!meta) return
    book.value = meta
    await loadChapter(0)
  }

  async function loadChapter(i: number): Promise<void> {
    if (!book.value) return
    const token = ++runToken
    chapterIndex.value = i
    chapter.value = null
    translations.value = {}
    states.value = {}
    errors.value = {}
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

  /** 从 start 起：先向后再向前；并发 1 */
  async function translateAll(start: number, token = ++runToken): Promise<void> {
    const ch = chapter.value
    if (!ch || !book.value || !settings.value?.configured) return
    const n = ch.paragraphs.length
    const order = [
      ...Array.from({ length: n - start }, (_, k) => start + k),
      ...Array.from({ length: start }, (_, k) => k)
    ]
    queueBusy.value = true
    try {
      for (const i of order) {
        if (token !== runToken) return
        await translateOne(i, token)
      }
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
      const t = await translateApi.paragraph({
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
    states,
    errors,
    settings,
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
