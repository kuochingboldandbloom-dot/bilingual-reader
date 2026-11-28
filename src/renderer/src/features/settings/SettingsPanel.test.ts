// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import SettingsPanel from './SettingsPanel.vue'
import { useSettingsStore } from '@renderer/stores/useSettingsStore'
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
  reader: {
    fontSize: 17,
    lineSpacing: 'normal' as const,
    theme: 'system' as const,
    palette: 'paper' as const
  },
  settingsPath: 'C:/x/settings.json',
  secureStorage: true
}

describe('SettingsPanel', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    vi.mocked(settingsApi.get).mockResolvedValue(view)
    vi.mocked(settingsApi.save).mockResolvedValue(view)
    vi.mocked(cacheApi.stats).mockResolvedValue({ count: 3, bytes: 1024 })
    const s = useSettingsStore()
    s.open = true
    await s.load()
  })

  it('渲染三组设置，密钥只显示掩码', () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    expect(w.text()).toContain('模型')
    expect(w.text()).toContain('阅读')
    expect(w.text()).toContain('数据')
    expect(w.text()).toContain('sk-****1234')
    expect(w.text()).toContain('1.0 KB')
    expect(w.html()).not.toContain('sk-abcdef1234')
    w.unmount()
  })

  it('保存：带表单值，key 留空则不传；成功后关闭', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    await w.find('[data-testid="save"]').trigger('click')
    await flushPromises()
    const patch = vi.mocked(settingsApi.save).mock.calls[0]?.[0]
    expect(patch?.apiKey).toBeUndefined()
    expect(patch?.llm).toMatchObject({ model: 'deepseek-flash', concurrency: 4 })
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })

  it('填了新 key 才随保存一起提交', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    await w.find('[data-testid="apikey"]').setValue('sk-brand-new-9999')
    await w.find('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(vi.mocked(settingsApi.save).mock.calls[0]?.[0].apiKey).toBe('sk-brand-new-9999')
    w.unmount()
  })

  it('保存失败不关闭，显示原因', async () => {
    vi.mocked(settingsApi.save).mockRejectedValueOnce({
      code: 'CONFIG',
      message: '接口地址必须以 http:// 或 https:// 开头',
      retryable: false
    })
    const w = mount(SettingsPanel, { attachTo: document.body })
    await w.find('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(w.emitted('close')).toBeUndefined()
    expect(w.text()).toContain('接口地址必须')
    w.unmount()
  })

  it('切预设：地址与预设默认模型名一起换，并显示该预设的填写提示', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    await w.find('select').setValue('doubao')
    expect((w.find('[data-testid="baseurl"]').element as HTMLInputElement).value).toBe(
      'https://ark.cn-beijing.volces.com/api/v3'
    )
    expect((w.find('[data-testid="model"]').element as HTMLInputElement).value).toBe('')
    expect(w.text()).toContain('接入点')
  })

  it('清空缓存需要点两次', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    await w.find('[data-testid="clear-cache"]').trigger('click')
    expect(cacheApi.clear).not.toHaveBeenCalled()
    expect(w.find('[data-testid="clear-cache"]').text()).toContain('确认')
    await w.find('[data-testid="clear-cache"]').trigger('click')
    await flushPromises()
    expect(cacheApi.clear).toHaveBeenCalledTimes(1)
    w.unmount()
  })
})
