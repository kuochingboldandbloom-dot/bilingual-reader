import { describe, it, expect, vi, beforeEach } from 'vitest'
import { translateWithCache } from './translate'
import { cacheKey, type CacheEntry, type TranslationCache } from '../services/translationCache'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
vi.mock('../services/llmClient', () => ({ translateParagraph: vi.fn() }))

import { translateParagraph } from '../services/llmClient'

const req = {
  bookId: 'b1',
  bookTitle: 'Book',
  chapterIndex: 0,
  chapterTitle: 'Ch1',
  paragraphIndex: 0,
  text: 'Hello.',
  prevTail: ''
}
const settings = {
  baseUrl: 'x',
  apiKey: 'sk-test',
  model: 'deepseek-flash',
  temperature: 0.3,
  timeoutMs: 1000,
  concurrency: 4
}
const fresh = { translation: '你好。', notes: [], model: 'deepseek-flash', promptVersion: 3 }

function fakeCache(): TranslationCache & { map: Map<string, CacheEntry> } {
  const map = new Map<string, CacheEntry>()
  return {
    map,
    get: (k) => map.get(k),
    set: (k, e) => {
      map.set(k, e)
    },
    flush: () => {},
    clear: () => {
      map.clear()
    },
    stats: () => ({ count: map.size, bytes: 0 })
  }
}

describe('translateWithCache', () => {
  beforeEach(() => vi.clearAllMocks())

  it('未配置 key → CONFIG，不查缓存不调模型', async () => {
    await expect(
      translateWithCache(req, { ...settings, apiKey: ' ' }, fakeCache())
    ).rejects.toMatchObject({ code: 'CONFIG' })
    expect(translateParagraph).not.toHaveBeenCalled()
  })

  it('未命中 → 调模型 → 写缓存，cached=false', async () => {
    vi.mocked(translateParagraph).mockResolvedValue(fresh)
    const cache = fakeCache()
    const r = await translateWithCache(req, settings, cache)
    expect(r).toEqual({ ...fresh, cached: false })
    expect(cache.map.get(cacheKey(req, settings.model))).toEqual(fresh)
  })

  it('命中 → 直接返回，不调模型，cached=true', async () => {
    const cache = fakeCache()
    cache.set(cacheKey(req, settings.model), fresh)
    const r = await translateWithCache(req, settings, cache)
    expect(r).toEqual({ ...fresh, cached: true })
    expect(translateParagraph).not.toHaveBeenCalled()
  })
})
