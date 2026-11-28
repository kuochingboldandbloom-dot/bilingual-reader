import { describe, it, expect } from 'vitest'
import { listModels } from './modelList'
import type { FetchLike } from './llmClient'

const json =
  (status: number, body: unknown): FetchLike =>
  async () =>
    new Response(JSON.stringify(body), { status })

describe('listModels', () => {
  it('GET {baseUrl}/models 带 Bearer，取 data[].id 排序去重返回', async () => {
    const calls: Array<[string, RequestInit]> = []
    const f: FetchLike = async (url, init) => {
      calls.push([url, init])
      return new Response(
        JSON.stringify({ data: [{ id: 'b-model' }, { id: 'a-model' }, { id: 'a-model' }] }),
        { status: 200 }
      )
    }
    const r = await listModels('https://x.com/v1/', 'sk-1', f)
    expect(r).toEqual(['a-model', 'b-model'])
    expect(calls[0]?.[0]).toBe('https://x.com/v1/models')
    expect((calls[0]?.[1].headers as Record<string, string>).Authorization).toBe('Bearer sk-1')
  })
  it('没有 key → CONFIG', async () => {
    await expect(listModels('https://x.com', '  ', json(200, {}))).rejects.toMatchObject({
      code: 'CONFIG'
    })
  })
  it('401 / 404 → CONFIG 并带服务器原因；格式不对 → BAD_OUTPUT', async () => {
    await expect(
      listModels('https://x.com', 'sk', json(401, { error: { message: 'bad key' } }))
    ).rejects.toMatchObject({ code: 'CONFIG', message: expect.stringContaining('bad key') })
    await expect(
      listModels('https://x.com', 'sk', json(404, { error: { message: 'Not Found' } }))
    ).rejects.toMatchObject({ code: 'CONFIG' })
    await expect(
      listModels('https://x.com', 'sk', json(200, { data: 'nope' }))
    ).rejects.toMatchObject({ code: 'BAD_OUTPUT' })
  })
})
