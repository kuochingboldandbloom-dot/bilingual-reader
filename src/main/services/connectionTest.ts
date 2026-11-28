import type { ConnectionTestForm, ConnectionTestResult } from '@shared/types'
import { appError } from '@shared/errors'
import { chatContent, type LlmDeps } from './llmClient'

/** 发一条最小请求验证表单里的配置可用；错误分类复用 chatContent */
export async function testConnection(
  form: ConnectionTestForm,
  deps: LlmDeps = {}
): Promise<ConnectionTestResult> {
  const apiKey = form.apiKey?.trim() ?? ''
  if (!apiKey) throw appError('CONFIG', '没有可用的 API Key：请在表单里填写或先保存')
  const t0 = Date.now()
  await chatContent(
    {
      baseUrl: form.baseUrl,
      apiKey,
      model: form.model,
      temperature: form.temperature,
      timeoutMs: form.timeoutMs,
      maxTokens: 8,
      // 这条提示词不含 "json"，开了 json_object DeepSeek 会 400
      jsonMode: false
    },
    [{ role: 'user', content: 'Reply with exactly: ok' }],
    deps.fetch ?? fetch
  )
  return { model: form.model, ms: Date.now() - t0 }
}
