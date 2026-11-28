// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import SettingsPanel from './SettingsPanel.vue'
import { useSettingsStore } from '@renderer/stores/useSettingsStore'
import { settingsApi, cacheApi } from '@renderer/api'

vi.mock('@renderer/api', () => ({
  settingsApi: {
    get: vi.fn(),
    save: vi.fn(),
    test: vi.fn(),
    status: vi.fn(),
    listModels: vi.fn()
  },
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
  reader: {
    fontSize: 17,
    lineSpacing: 'normal' as const,
    theme: 'system' as const,
    palette: 'paper' as const
  },
  settingsPath: 'C:/x/settings.json',
  secureStorage: true,
  keyMasks: { 'api.deepseek.com': 'sk-****1234' } as Record<string, string>
}

const optionValues = (w: ReturnType<typeof mount>): string[] =>
  w
    .find('[data-testid="model-select"]')
    .findAll('option')
    .map((o) => o.attributes('value') ?? '')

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
    await w.find('[data-testid="preset"]').setValue('doubao')
    expect((w.find('[data-testid="baseurl"]').element as HTMLInputElement).value).toBe(
      'https://ark.cn-beijing.volces.com/api/v3'
    )
    expect((w.find('[data-testid="model"]').element as HTMLInputElement).value).toBe('')
    expect(w.text()).toContain('接入点')
    w.unmount()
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

  it('模型下拉：静态候选 + 手动输入；选手动输入才露出文本框', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    expect(optionValues(w)).toEqual(['deepseek-flash', 'deepseek-v4-pro', '__manual__'])
    expect(w.find('[data-testid="model"]').exists()).toBe(false)
    await w.find('[data-testid="model-select"]').setValue('deepseek-v4-pro')
    expect(w.find('[data-testid="model"]').exists()).toBe(false)
    await w.find('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(vi.mocked(settingsApi.save).mock.calls[0]?.[0].llm?.model).toBe('deepseek-v4-pro')
    w.unmount()
  })

  it('手动输入：选「手动输入…」后文本框预填当前值，改了随保存提交', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    await w.find('[data-testid="model-select"]').setValue('deepseek-v4-pro')
    await w.find('[data-testid="model-select"]').setValue('__manual__')
    const input = w.find('[data-testid="model"]')
    expect(input.exists()).toBe(true)
    expect((input.element as HTMLInputElement).value).toBe('deepseek-v4-pro')
    await input.setValue('my-ep-123')
    await w.find('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(vi.mocked(settingsApi.save).mock.calls[0]?.[0].llm?.model).toBe('my-ep-123')
    w.unmount()
  })

  it('当前模型不在候选里（如方舟接入点）→ 下拉显示手动输入，文本框预填', async () => {
    vi.mocked(settingsApi.get).mockResolvedValueOnce({
      ...view,
      llm: { ...view.llm, baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'ep-abc' }
    })
    setActivePinia(createPinia())
    const s = useSettingsStore()
    s.open = true
    await s.load()
    const w = mount(SettingsPanel, { attachTo: document.body })
    expect((w.find('[data-testid="model-select"]').element as HTMLSelectElement).value).toBe(
      '__manual__'
    )
    expect((w.find('[data-testid="model"]').element as HTMLInputElement).value).toBe('ep-abc')
    expect(w.text()).toContain('接入点')
    w.unmount()
  })

  it('拉取列表：表单 key 为空就传空（主进程回退到已存的），结果合并进下拉', async () => {
    vi.mocked(settingsApi.listModels).mockResolvedValueOnce(['deepseek-x1'])
    const w = mount(SettingsPanel, { attachTo: document.body })
    await w.find('[data-testid="fetch-models"]').trigger('click')
    await flushPromises()
    expect(settingsApi.listModels).toHaveBeenCalledWith({
      baseUrl: 'https://api.deepseek.com',
      apiKey: ''
    })
    expect(optionValues(w)).toEqual([
      'deepseek-flash',
      'deepseek-v4-pro',
      'deepseek-x1',
      '__manual__'
    ])
    expect(w.text()).toContain('已拉取 1 个')
    w.unmount()
  })

  it('有固定模型表的预设（DeepSeek）打开面板不自动拉，存了 key 也不拉', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    await flushPromises()
    expect(settingsApi.listModels).not.toHaveBeenCalled()
    w.unmount()
  })

  it('没有固定模型表的预设（方舟）存过 key → 打开面板自动拉一次，已存的模型名出现在下拉并选中', async () => {
    vi.mocked(settingsApi.get).mockResolvedValueOnce({
      ...view,
      llm: { ...view.llm, baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'doubao-seed-2-1-pro-260915' },
      keyMasks: { 'ark.cn-beijing.volces.com': 'ar****abcd' }
    })
    vi.mocked(settingsApi.listModels).mockResolvedValue(['doubao-seed-2-1-lite-260915', 'doubao-seed-2-1-pro-260915'])
    setActivePinia(createPinia())
    const s = useSettingsStore()
    s.open = true
    await s.load()
    const w = mount(SettingsPanel, { attachTo: document.body })
    await flushPromises()
    expect(settingsApi.listModels).toHaveBeenCalledTimes(1)
    expect(settingsApi.listModels).toHaveBeenCalledWith({
      baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      apiKey: ''
    })
    expect(optionValues(w)).toEqual(['doubao-seed-2-1-lite-260915', 'doubao-seed-2-1-pro-260915', '__manual__'])
    expect((w.find('[data-testid="model-select"]').element as HTMLSelectElement).value).toBe(
      'doubao-seed-2-1-pro-260915'
    )
    expect(w.find('[data-testid="model"]').exists()).toBe(false)
    expect(w.text()).toContain('已拉取 2 个')
    w.unmount()
  })

  it('切到没存过 key 的方舟 → 不自动拉，提示先填 key 再拉取', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    await w.find('[data-testid="preset"]').setValue('doubao')
    await flushPromises()
    expect(settingsApi.listModels).not.toHaveBeenCalled()
    expect(w.text()).toContain('拉取列表')
    expect(w.text()).toContain('开通')
    w.unmount()
  })

  it('自动拉取失败不重试：切走再切回不再次请求', async () => {
    vi.mocked(settingsApi.get).mockResolvedValueOnce({
      ...view,
      llm: { ...view.llm, baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'ep-abc' },
      keyMasks: { 'ark.cn-beijing.volces.com': 'ar****abcd', 'api.deepseek.com': 'sk-****1234' }
    })
    vi.mocked(settingsApi.listModels).mockRejectedValue({ code: 'NETWORK', message: '拉取模型列表失败：x' })
    setActivePinia(createPinia())
    const s = useSettingsStore()
    s.open = true
    await s.load()
    const w = mount(SettingsPanel, { attachTo: document.body })
    await flushPromises()
    expect(settingsApi.listModels).toHaveBeenCalledTimes(1)
    expect(w.text()).toContain('拉取模型列表失败')
    await w.find('[data-testid="preset"]').setValue('deepseek')
    await w.find('[data-testid="preset"]').setValue('doubao')
    await flushPromises()
    expect(settingsApi.listModels).toHaveBeenCalledTimes(1)
    // 用户自填的模型名切预设时保留，仍走手动输入
    expect((w.find('[data-testid="model"]').element as HTMLInputElement).value).toBe('ep-abc')
    w.unmount()
  })

  it('key 提示按表单里的地址显示：切到没存过 key 的服务就不再显示 DeepSeek 的掩码', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    expect(w.text()).toContain('sk-****1234')
    expect(w.find('[data-testid="apikey"]').attributes('placeholder')).toBe('留空则不修改')
    await w.find('[data-testid="preset"]').setValue('kimi')
    expect(w.text()).not.toContain('sk-****1234')
    expect(w.find('[data-testid="apikey"]').attributes('placeholder')).toBe('粘贴这家服务的 key')
    expect(w.text()).toContain('moonshot')
    w.unmount()
  })
})
