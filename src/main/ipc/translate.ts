import { ipcMain } from 'electron'
import { IPC, type TranslateRequest, type TranslateResult } from '@shared/ipc-contract'
import type { LlmSettings, Translation } from '@shared/types'
import { appError } from '@shared/errors'
import { translateParagraph } from '../services/llmClient'
import { cacheKey, type TranslationCache } from '../services/translationCache'
import { wrap } from './wrap'

/**
 * 查缓存 → 命中直接返回；未命中 → 调模型 → 写缓存。
 * 不依赖 electron，可单测。切章后渲染层丢弃结果，但这里照常完成并写入缓存（FR-22）。
 */
export async function translateWithCache(
  req: TranslateRequest,
  settings: LlmSettings,
  cache: TranslationCache
): Promise<TranslateResult> {
  if (!settings.apiKey.trim()) throw appError('CONFIG', '尚未配置 API Key')
  const key = cacheKey(req, settings.model)
  const hit = cache.get(key)
  if (hit) return { ...hit, cached: true }
  const t: Translation = await translateParagraph(req, settings)
  cache.set(key, {
    translation: t.translation,
    notes: t.notes,
    model: t.model,
    promptVersion: t.promptVersion
  })
  return { ...t, cached: false }
}

/** 每次调用现读 settings，用户改完 settings.json 不用重启 */
export function registerTranslateHandlers(
  getSettings: () => LlmSettings,
  cache: TranslationCache
): void {
  ipcMain.handle(IPC.TRANSLATE_PARAGRAPH, (_e, req: TranslateRequest) =>
    wrap(() => translateWithCache(req, getSettings(), cache))
  )
}
