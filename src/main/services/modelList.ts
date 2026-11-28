import { appError } from '@shared/errors'
import { serverDetail, type FetchLike } from './llmClient'

/** OpenAI 兼容的 `GET {baseUrl}/models`：返回排序去重后的（能输出文本的）模型 id 列表 */
export async function listModels(
  baseUrl: string,
  apiKey: string,
  fetchImpl: FetchLike = fetch,
  timeoutMs = 10000
): Promise<string[]> {
  const key = apiKey.trim()
  if (!key) throw appError('CONFIG', '没有可用的 API Key：先填写或保存该服务的 key')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetchImpl(`${baseUrl.trim().replace(/\/+$/, '')}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
      signal: ctrl.signal
    })
  } catch (e) {
    const aborted = ctrl.signal.aborted
    throw appError(
      'NETWORK',
      aborted
        ? `拉取模型列表超时（${timeoutMs}ms）`
        : `拉取模型列表失败：${e instanceof Error ? e.message : String(e)}`
    )
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) {
    const detail = await serverDetail(res)
    throw appError(
      'CONFIG',
      `拉取模型列表失败（HTTP ${res.status}）${detail ? `（${detail}）` : ''}；该服务可能不支持 /models，请手动输入`,
      res.status
    )
  }
  const data = ((await res.json()) as { data?: unknown })?.data
  if (!Array.isArray(data)) throw appError('BAD_OUTPUT', '模型列表格式无法识别，请手动输入')
  const ids = data
    .filter(isChatModel)
    .map((m) => (m as { id?: unknown })?.id)
    .filter((id): id is string => typeof id === 'string' && !!id)
  return [...new Set(ids)].sort()
}

/** 方舟这类 /models 会把视频、图片、向量模型一起返回；只留能当聊天 / 翻译用的 */
const NON_CHAT_DOMAINS = new Set(['VideoGeneration', 'ImageGeneration', '3DGeneration', 'Embedding'])

function isChatModel(m: unknown): boolean {
  const item = m as { domain?: unknown; modalities?: { output_modalities?: unknown } } | null
  if (!item || typeof item !== 'object') return false
  if (typeof item.domain === 'string' && NON_CHAT_DOMAINS.has(item.domain)) return false
  const out = item.modalities?.output_modalities
  if (Array.isArray(out) && !out.includes('text')) return false
  return true
}
