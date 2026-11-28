import { describe, it, expect } from 'vitest'
import { testConnection } from './connectionTest'
import type { FetchLike } from './llmClient'

const form = {
  baseUrl: 'https://api.deepseek.com',
  apiKey: 'sk-x',
  model: 'deepseek-flash',
  temperature: 0.3,
  timeoutMs: 5000
}
const ok: FetchLike = async () =>
  new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 })

describe('testConnection', () => {
  it('请求体不带 response_format（提示词不含 json，否则 DeepSeek 400），max_tokens 很小', async () => {
    const calls: RequestInit[] = []
    const spy: FetchLike = async (_url, init) => {
      calls.push(init)
      return ok('', init)
    }
    await testConnection(form, { fetch: spy })
    const body = JSON.parse(calls[0]?.body as string)
    expect(body.response_format).toBeUndefined()
    expect(body.max_tokens).toBe(8)
  })
  it('成功返回模型名与耗时', async () => {
    const r = await testConnection(form, { fetch: ok })
    expect(r.model).toBe('deepseek-flash')
    expect(r.ms).toBeGreaterThanOrEqual(0)
  })
  it('401 → CONFIG（可读原因）', async () => {
    const f: FetchLike = async () => new Response('', { status: 401 })
    await expect(testConnection(form, { fetch: f })).rejects.toMatchObject({ code: 'CONFIG' })
  })
  it('没有 key（表单与已保存都为空）→ CONFIG', async () => {
    await expect(testConnection({ ...form, apiKey: '' }, { fetch: ok })).rejects.toMatchObject({
      code: 'CONFIG'
    })
  })
})
