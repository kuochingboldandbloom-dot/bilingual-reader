import { describe, it, expect, vi, beforeEach } from 'vitest'
import { chatJson, translateParagraph, type FetchLike } from './llmClient'
import { DEFAULT_SETTINGS } from '@shared/types'
import type { TranslateRequest } from '@shared/ipc-contract'
import { buildMessages } from '@shared/prompts'

const req: TranslateRequest = {
  bookId: 'b1',
  bookTitle: 'Book',
  chapterIndex: 0,
  chapterTitle: 'Ch1',
  paragraphIndex: 0,
  text: 'Hello world.',
  prevTail: ''
}
const settings = { ...DEFAULT_SETTINGS.llm, apiKey: 'sk-test' }
const noSleep = { sleep: () => Promise.resolve() }
const messages = buildMessages(req)

const envelope = (content: string): Response =>
  new Response(JSON.stringify({ choices: [{ message: { content } }], model: 'deepseek-flash' }), {
    status: 200
  })

const statusFetch =
  (status: number): FetchLike =>
  async () =>
    new Response('', { status })

beforeEach(() => vi.useRealTimers())

describe('chatJson', () => {
  it('成功：发送 thinking disabled + json_object，带 Bearer 头，返回解析后的对象', async () => {
    const fetchMock = vi.fn<FetchLike>(async () => envelope('{"translation":"你好","notes":[]}'))
    const r = await chatJson(settings, messages, fetchMock)
    expect(r).toEqual({ translation: '你好', notes: [] })
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('https://api.deepseek.com/chat/completions')
    const body = JSON.parse(init.body as string)
    expect(body.thinking).toEqual({ type: 'disabled' })
    expect(body.response_format).toEqual({ type: 'json_object' })
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test')
  })

  it('baseUrl 末尾的 / 不产生双斜杠', async () => {
    const fetchMock = vi.fn<FetchLike>(async () => envelope('{"a":1}'))
    await chatJson({ ...settings, baseUrl: 'https://x.com/' }, messages, fetchMock)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://x.com/chat/completions')
  })

  it('空 apiKey → CONFIG', async () => {
    await expect(
      chatJson({ ...settings, apiKey: ' ' }, messages, vi.fn<FetchLike>())
    ).rejects.toMatchObject({ code: 'CONFIG' })
  })

  it.each([
    [401, 'CONFIG', false],
    [403, 'CONFIG', false],
    [404, 'CONFIG', false],
    [402, 'CONFIG', false],
    [429, 'RATE_LIMIT', true],
    [500, 'SERVER', true],
    [503, 'SERVER', true]
  ])('HTTP %i → %s（retryable=%s）', async (status, code, retryable) => {
    await expect(chatJson(settings, messages, statusFetch(status))).rejects.toMatchObject({
      code,
      retryable
    })
  })

  it('网络异常 → NETWORK 可重试', async () => {
    const fetchMock = vi.fn<FetchLike>(async () => {
      throw new TypeError('fetch failed')
    })
    await expect(chatJson(settings, messages, fetchMock)).rejects.toMatchObject({
      code: 'NETWORK',
      retryable: true
    })
  })

  it('不是 JSON 的内容 → BAD_OUTPUT', async () => {
    const fetchMock = vi.fn<FetchLike>(async () => envelope('Sure! {"a":1}'))
    await expect(chatJson(settings, messages, fetchMock)).rejects.toMatchObject({
      code: 'BAD_OUTPUT'
    })
  })
})

describe('translateParagraph', () => {
  it('成功：解析译文与注释，记录 model 与 promptVersion', async () => {
    const fetchMock = vi.fn<FetchLike>(async () =>
      envelope('{"translation":"你好，世界。","notes":[{"term":"world","note":"世界"}]}')
    )
    const r = await translateParagraph(req, settings, { ...noSleep, fetch: fetchMock })
    expect(r.translation).toBe('你好，世界。')
    expect(r.notes).toEqual([{ term: 'world', note: '世界' }])
    expect(r.model).toBe('deepseek-flash')
    expect(r.promptVersion).toBe(3)
    const body = JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)
    expect(body.thinking).toEqual({ type: 'disabled' })
    expect(body.response_format).toEqual({ type: 'json_object' })
  })

  it('模型带 ``` 围栏或夹说明文字时仍能取到 JSON', async () => {
    const fetchMock = vi.fn<FetchLike>(async () =>
      envelope('```json\n{"translation":"ok","notes":[]}\n```')
    )
    expect(
      (await translateParagraph(req, settings, { ...noSleep, fetch: fetchMock })).translation
    ).toBe('ok')
  })

  it('401 不重试，抛 CONFIG', async () => {
    const fetchMock = vi.fn<FetchLike>(statusFetch(401))
    await expect(
      translateParagraph(req, settings, { ...noSleep, fetch: fetchMock })
    ).rejects.toMatchObject({ code: 'CONFIG', retryable: false })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('429 自动重试，两次后成功', async () => {
    const statuses = [429, 429]
    const fetchMock = vi.fn<FetchLike>(async () =>
      statuses.length
        ? new Response('', { status: statuses.shift() })
        : envelope('{"translation":"ok","notes":[]}')
    )
    const r = await translateParagraph(req, settings, { ...noSleep, fetch: fetchMock })
    expect(r.translation).toBe('ok')
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('连续 429 三次后抛 RATE_LIMIT', async () => {
    const fetchMock = vi.fn<FetchLike>(statusFetch(429))
    await expect(
      translateParagraph(req, settings, { ...noSleep, fetch: fetchMock })
    ).rejects.toMatchObject({ code: 'RATE_LIMIT', retryable: true })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('重试间隔为 1s、3s', async () => {
    const sleeps: number[] = []
    await translateParagraph(req, settings, {
      sleep: async (ms) => {
        sleeps.push(ms)
      },
      fetch: statusFetch(503)
    }).catch(() => undefined)
    expect(sleeps).toEqual([1000, 3000])
  })

  it('超时抛 NETWORK', async () => {
    const fetchMock: FetchLike = (_u, init) =>
      new Promise<Response>((_, rej) =>
        init.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')))
      )
    await expect(
      translateParagraph(req, { ...settings, timeoutMs: 20 }, { ...noSleep, fetch: fetchMock })
    ).rejects.toMatchObject({ code: 'NETWORK' })
  })
})

describe('thinking 字段的作用范围', () => {
  it('只发给 deepseek.com，其他 OpenAI 兼容服务不带', async () => {
    const bodies: string[] = []
    const f: FetchLike = async (_u, init) => {
      bodies.push(String(init.body))
      return envelope('{"ok":1}')
    }
    await chatJson(settings, messages, f)
    await chatJson({ ...settings, baseUrl: 'https://ark.cn-beijing.volces.com/api/v3' }, messages, f)
    await chatJson({ ...settings, baseUrl: 'http://localhost:11434/v1' }, messages, f)
    expect(JSON.parse(bodies[0]).thinking).toEqual({ type: 'disabled' })
    expect(JSON.parse(bodies[1]).thinking).toBeUndefined()
    expect(JSON.parse(bodies[2]).thinking).toBeUndefined()
  })
})
