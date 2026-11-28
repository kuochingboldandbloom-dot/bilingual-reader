import { describe, it, expect } from 'vitest'
import {
  sanitizeLlm,
  sanitizeReader,
  maskKey,
  presetIdOf,
  formatBytes,
  applyPreset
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
