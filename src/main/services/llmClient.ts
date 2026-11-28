import type { AppError, LlmSettings, Translation } from '@shared/types'
import type { TranslateRequest } from '@shared/ipc-contract'
import { appError, isAppError } from '@shared/errors'
import { parseTranslation } from '@shared/core/parseTranslation'
import { PROMPT_VERSION, buildMessages } from '@shared/prompts'

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>

export interface LlmCallOptions {
  baseUrl: string
  apiKey: string
  model: string
  temperature: number
  timeoutMs: number
  /** 默认 2000；测试连接等场景用小值省钱 */
  maxTokens?: number
  /** 默认 true 发 `response_format: json_object`。提示词里不含 "json" 时必须关掉——DeepSeek 会直接 400 */
  jsonMode?: boolean
}

export interface LlmDeps {
  fetch?: FetchLike
  sleep?: (ms: number) => Promise<void>
}

export type ChatMessage = { role: 'system' | 'user'; content: string }

const RETRY_DELAYS_MS = [0, 1000, 3000]

/** `thinking` 字段只有 DeepSeek 认识；其他 OpenAI 兼容服务可能拒绝未知字段，所以只对它发 */
export function isDeepSeekHost(baseUrl: string): boolean {
  try {
    return /(^|\.)deepseek\.com$/i.test(new URL(baseUrl).hostname)
  } catch {
    return false
  }
}

/**
 * 一次 OpenAI 兼容 chat/completions 调用，返回 message.content。
 * 职责边界：只管 HTTP 与状态码 → 错误码的映射，不重试、不解析内容。
 * 状态码分类：401/403/404/402/400 → CONFIG（不可重试，错误信息带服务器原因）；429 → RATE_LIMIT；其余 → SERVER。
 */
export async function chatContent(
  opts: LlmCallOptions,
  messages: ChatMessage[],
  fetchImpl: FetchLike = fetch
): Promise<string> {
  if (!opts.apiKey.trim())
    throw appError('CONFIG', '未配置 API Key，请在 settings.json 中填写 llm.apiKey')

  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs)

  let res: Response
  try {
    res = await fetchImpl(`${opts.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${opts.apiKey.trim()}`
      },
      body: JSON.stringify({
        model: opts.model,
        messages,
        temperature: opts.temperature,
        max_tokens: opts.maxTokens ?? 2000,
        ...(isDeepSeekHost(opts.baseUrl) ? { thinking: { type: 'disabled' } } : {}),
        ...(opts.jsonMode === false ? {} : { response_format: { type: 'json_object' } })
      }),
      signal: ctrl.signal
    })
  } catch (e) {
    const aborted = ctrl.signal.aborted
    throw appError(
      'NETWORK',
      aborted
        ? `请求超时（${opts.timeoutMs}ms）`
        : `网络错误：${e instanceof Error ? e.message : String(e)}`
    )
  } finally {
    clearTimeout(timer)
  }

  if (res.ok) {
    const content = (await res.json())?.choices?.[0]?.message?.content
    if (typeof content !== 'string' || !content.trim())
      throw appError('BAD_OUTPUT', '模型返回了空内容')
    return content
  }

  // 失败：把服务器给的原因带出来，用户才看得出是 key、模型名还是请求参数的问题
  const detail = await serverDetail(res)
  const withDetail = (msg: string): string => (detail ? `${msg}（${detail}）` : msg)
  if (res.status === 401 || res.status === 403)
    throw appError(
      'CONFIG',
      withDetail(`模型配置有误（HTTP ${res.status}）：请检查 apiKey`),
      res.status
    )
  if (res.status === 404)
    throw appError(
      'CONFIG',
      withDetail('接口地址或模型名有误（HTTP 404）：请检查 baseUrl 与 model'),
      res.status
    )
  if (res.status === 402) throw appError('CONFIG', '账户余额不足（HTTP 402）', res.status)
  if (res.status === 400)
    throw appError('CONFIG', withDetail('模型拒绝了请求（HTTP 400）'), res.status)
  if (res.status === 429) throw appError('RATE_LIMIT', '请求过于频繁（429）', res.status)
  throw appError('SERVER', withDetail(`模型服务错误（HTTP ${res.status}）`), res.status)
}

/** 从错误响应里取服务器的说明文字（OpenAI 兼容格式 `{error:{message}}`，兜底 `{message}`），去掉 request id，最多 120 字 */
export async function serverDetail(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: { message?: unknown }; message?: unknown }
    const m = j?.error?.message ?? j?.message
    if (typeof m !== 'string') return ''
    return m
      .replace(/\s*\(request_id:[^)]*\)?/gi, '')
      .replace(/[\s,，;；]*request\s*id:?\s*\S+\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120)
  } catch {
    return ''
  }
}

/** chatContent + 严格 JSON 解析（给需要结构化输出又不走翻译提示词的调用方用） */
export async function chatJson(
  opts: LlmCallOptions,
  messages: ChatMessage[],
  fetchImpl: FetchLike = fetch
): Promise<unknown> {
  const content = await chatContent(opts, messages, fetchImpl)
  try {
    return JSON.parse(content) as unknown
  } catch {
    throw appError('BAD_OUTPUT', `模型返回的不是 JSON：${content.slice(0, 80)}`)
  }
}

/**
 * 翻译一段。RATE_LIMIT / SERVER / NETWORK 自动重试 2 次（1s、3s）；CONFIG 立即失败。
 * 内容解析交给 shared/parseTranslation（宽容模式：带围栏或夹带说明文字也能取到 JSON）。
 */
export async function translateParagraph(
  req: TranslateRequest,
  settings: LlmSettings,
  deps: LlmDeps = {}
): Promise<Translation> {
  const f = deps.fetch ?? fetch
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const messages = buildMessages(req)

  let last: AppError | null = null
  for (const delay of RETRY_DELAYS_MS) {
    if (delay > 0) await sleep(delay)
    try {
      const content = await chatContent(settings, messages, f)
      return { ...parseTranslation(content), model: settings.model, promptVersion: PROMPT_VERSION }
    } catch (e) {
      if (!isAppError(e)) throw e
      if (!e.retryable) throw e
      last = e
    }
  }
  throw last ?? appError('NETWORK', '请求失败')
}
