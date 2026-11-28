// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useSettingsStore } from './useSettingsStore'
import { settingsApi, cacheApi } from '@renderer/api'

vi.mock('@renderer/api', () => ({
  settingsApi: { get: vi.fn(), save: vi.fn(), test: vi.fn(), status: vi.fn() },
  cacheApi: { stats: vi.fn(), clear: vi.fn() },
  shellApi: { openUserData: vi.fn() },
  bookApi: { open: vi.fn(), getChapter: vi.fn() },
  translateApi: { paragraph: vi.fn() }
}))

const view = {
  llm: {
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    temperature: 0.3,
    timeoutMs: 30000,
    concurrency: 4
  },
  hasApiKey: true,
  apiKeyMasked: 'sk-****1234',
  reader: { fontSize: 17, lineSpacing: 'normal' as const, theme: 'system' as const, palette: 'paper' as const },
  settingsPath: 'x',
  secureStorage: true
}

describe('useSettingsStore', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    vi.mocked(settingsApi.get).mockResolvedValue(view)
    vi.mocked(settingsApi.save).mockImplementation(async (p) => ({
      ...view,
      reader: { ...view.reader, ...p.reader }
    }))
    vi.mocked(cacheApi.stats).mockResolvedValue({ count: 12, bytes: 2048 })
  })

  it('load 拉取配置与缓存并应用到 <html>', async () => {
    const s = useSettingsStore()
    await s.load()
    expect(s.configured).toBe(true)
    expect(s.cache?.count).toBe(12)
    expect(document.documentElement.dataset.palette).toBe('paper')
    expect(document.documentElement.dataset.theme).toBe('light')
  })

  it('字号加减有边界，走保存', async () => {
    const s = useSettingsStore()
    await s.load()
    await s.zoom(-1)
    await s.zoom(5)
    await s.zoom(99)
    expect(settingsApi.save).toHaveBeenLastCalledWith({ reader: { fontSize: 22 } })
  })

  it('toggleTheme 在浅深间切换', async () => {
    const s = useSettingsStore()
    await s.load()
    await s.toggleTheme()
    expect(settingsApi.save).toHaveBeenLastCalledWith({ reader: { theme: 'dark' } })
  })

  it('保存失败把原因放进 error 并继续抛', async () => {
    vi.mocked(settingsApi.save).mockRejectedValueOnce({ code: 'CONFIG', message: 'bad url', retryable: false })
    const s = useSettingsStore()
    await s.load()
    await expect(s.save({ llm: { baseUrl: 'x' } })).rejects.toBeTruthy()
    expect(s.error).toBe('bad url')
    expect(s.saving).toBe(false)
  })

  it('测试连接成功 / 失败', async () => {
    const s = useSettingsStore()
    await s.load()
    vi.mocked(settingsApi.test).mockResolvedValueOnce({ model: 'm', ms: 12 })
    await s.test({ baseUrl: 'https://x', model: 'm', temperature: 0.3, timeoutMs: 3000 })
    expect(s.testState).toBe('ok')
    expect(s.testMessage).toContain('12 ms')
    vi.mocked(settingsApi.test).mockRejectedValueOnce({ code: 'CONFIG', message: 'bad key', retryable: false })
    await s.test({ baseUrl: 'https://x', model: 'm', temperature: 0.3, timeoutMs: 3000 })
    expect(s.testState).toBe('error')
    expect(s.testMessage).toContain('bad key')
  })

  it('清空缓存后重新统计', async () => {
    const s = useSettingsStore()
    await s.load()
    vi.mocked(cacheApi.stats).mockResolvedValueOnce({ count: 0, bytes: 26 })
    await s.clearCache()
    expect(cacheApi.clear).toHaveBeenCalledTimes(1)
    expect(s.cache?.count).toBe(0)
  })
})
