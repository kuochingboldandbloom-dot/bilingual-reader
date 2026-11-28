import { describe, it, expect } from 'vitest'
import {
  sanitizeLlm,
  sanitizeReader,
  maskKey,
  presetIdOf,
  formatBytes,
  applyPreset,
  hostOf,
  modelOptions,
  LLM_PRESETS
} from './settingsForm'
import { DEFAULT_READER } from './types'

const base = {
  baseUrl: 'https://api.deepseek.com',
  model: 'deepseek-flash',
  temperature: 0.3,
  timeoutMs: 30000,
  concurrency: 4
}

describe('sanitizeLlm', () => {
  it('合法值原样，地址去尾部斜杠', () => {
    expect(sanitizeLlm({ baseUrl: 'https://x.com/v1/' }, base)).toMatchObject({
      baseUrl: 'https://x.com/v1',
      model: 'deepseek-flash'
    })
  })
  it('数值越界夹到边界，非法回默认', () => {
    const r = sanitizeLlm({ temperature: 9, timeoutMs: 10, concurrency: 100 }, base)
    expect(r.temperature).toBe(2)
    expect(r.timeoutMs).toBe(1000)
    expect(r.concurrency).toBe(8)
    expect(sanitizeLlm({ temperature: NaN }, base).temperature).toBe(0.3)
  })
  it('地址不是 http(s) 或模型名为空 → CONFIG', () => {
    expect(() => sanitizeLlm({ baseUrl: 'ftp://x' }, base)).toThrowError(
      expect.objectContaining({ code: 'CONFIG' })
    )
    expect(() => sanitizeLlm({ model: '  ' }, base)).toThrowError(
      expect.objectContaining({ code: 'CONFIG' })
    )
  })
})

describe('sanitizeReader', () => {
  it('非法枚举回默认，字号夹范围', () => {
    const r = sanitizeReader(
      { theme: 'neon', palette: 'x', lineSpacing: 'y', fontSize: 99 },
      DEFAULT_READER
    )
    expect(r).toEqual({ ...DEFAULT_READER, fontSize: 22 })
  })
})

describe('maskKey / presetIdOf / formatBytes', () => {
  it('掩码只露头 3 尾 4', () => {
    expect(maskKey('sk-abcdef1234')).toBe('sk-****1234')
    expect(maskKey('short')).toBe('****')
    expect(maskKey('')).toBe('')
  })
  it('预设识别', () => {
    expect(presetIdOf('https://api.deepseek.com/')).toBe('deepseek')
    expect(presetIdOf('https://ark.cn-beijing.volces.com/api/v3')).toBe('doubao')
    expect(presetIdOf('http://localhost:11434/v1')).toBe('ollama')
    expect(presetIdOf('https://example.com')).toBe('custom')
  })
  it('字节可读化', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB')
  })
  it('applyPreset：模型名是某个预设的默认值（或为空）就跟着换；用户自己填的保留；自定义不动', () => {
    const cur = { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' }
    const toDoubao = applyPreset(cur, 'doubao')
    expect(toDoubao.baseUrl).toBe('https://ark.cn-beijing.volces.com/api/v3')
    expect(toDoubao.model).toBe('') // 豆包必须由用户填接入点 / Model ID
    expect(applyPreset(toDoubao, 'deepseek').model).toBe('deepseek-flash')
    const own = { baseUrl: 'https://api.deepseek.com', model: 'my-finetune' }
    expect(applyPreset(own, 'doubao').model).toBe('my-finetune')
    expect(applyPreset(own, 'custom')).toEqual(own)
  })
})

describe('bet③.1 预设 / 域名 / 模型候选', () => {
  it('预设含 GLM 与 Kimi，地址与官方一致', () => {
    const glm = LLM_PRESETS.find((p) => p.id === 'glm')
    const kimi = LLM_PRESETS.find((p) => p.id === 'kimi')
    expect(glm?.baseUrl).toBe('https://open.bigmodel.cn/api/paas/v4')
    expect(glm?.model).toBe('glm-5.3-flash')
    expect(kimi?.baseUrl).toBe('https://api.moonshot.cn/v1')
    expect(kimi?.model).toBe('kimi-k2.6')
    expect(presetIdOf('https://open.bigmodel.cn/api/paas/v4')).toBe('glm')
  })
  it('hostOf：小写主机名，非法地址为空', () => {
    expect(hostOf('https://API.DeepSeek.com/v1/')).toBe('api.deepseek.com')
    expect(hostOf('http://localhost:11434/v1')).toBe('localhost')
    expect(hostOf('nope')).toBe('')
  })
  it('modelOptions：静态在前、拉取去重、手动输入不在列表里', () => {
    const preset = LLM_PRESETS.find((p) => p.id === 'deepseek')!
    const r = modelOptions(preset, ['zzz-model', 'deepseek-flash', 'deepseek-v4-pro'])
    expect(r.map((m) => m.id)).toEqual(['deepseek-flash', 'deepseek-v4-pro', 'zzz-model'])
    expect(r.find((m) => m.id === 'zzz-model')?.note).toBe('')
    expect(modelOptions(undefined, ['a'])).toEqual([{ id: 'a', note: '' }])
  })
  it('applyPreset：切到 GLM / Kimi 时模型名换成其默认', () => {
    expect(
      applyPreset({ baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' }, 'glm').model
    ).toBe('glm-5.3-flash')
    expect(
      applyPreset({ baseUrl: 'https://api.deepseek.com', model: 'glm-5.3-flash' }, 'kimi').model
    ).toBe('kimi-k2.6')
  })
})
