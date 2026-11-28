import { appError } from './errors'
import { clampConcurrency } from './core/concurrency'
import { clampFontSize } from './appearance'
import type { LineSpacing, LlmSettings, PaletteId, ReaderSettings, ThemeMode } from './types'

export type LlmPublic = Omit<LlmSettings, 'apiKey'>

export const LLM_PRESETS = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com' },
  { id: 'doubao', label: '豆包（火山方舟）', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3' },
  { id: 'ollama', label: 'Ollama（本机）', baseUrl: 'http://localhost:11434/v1' },
  { id: 'custom', label: '自定义', baseUrl: '' }
] as const
export type PresetId = (typeof LLM_PRESETS)[number]['id']

export function presetIdOf(baseUrl: string): PresetId {
  const norm = baseUrl.trim().replace(/\/+$/, '')
  return LLM_PRESETS.find((p) => p.id !== 'custom' && p.baseUrl === norm)?.id ?? 'custom'
}

const num = (v: unknown, fallback: number, min: number, max: number, integer = false): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback
  const n = integer ? Math.trunc(v) : v
  return Math.min(max, Math.max(min, n))
}

/** 校验并规范化模型配置；地址 / 模型名不合法直接抛 CONFIG */
export function sanitizeLlm(input: Partial<LlmPublic>, fallback: LlmPublic): LlmPublic {
  const baseUrl = (input.baseUrl ?? fallback.baseUrl).trim().replace(/\/+$/, '')
  const model = (input.model ?? fallback.model).trim()
  if (!/^https?:\/\/\S+$/i.test(baseUrl))
    throw appError('CONFIG', '接口地址必须以 http:// 或 https:// 开头')
  if (!model) throw appError('CONFIG', '模型名不能为空')
  return {
    baseUrl,
    model,
    temperature: num(input.temperature, fallback.temperature, 0, 2),
    timeoutMs: num(input.timeoutMs, fallback.timeoutMs, 1000, 120000, true),
    concurrency: clampConcurrency(input.concurrency ?? fallback.concurrency)
  }
}

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly string[]).includes(v as string) ? (v as T) : fallback

export function sanitizeReader(
  input: Partial<ReaderSettings>,
  fallback: ReaderSettings
): ReaderSettings {
  return {
    fontSize: clampFontSize(input.fontSize ?? fallback.fontSize),
    lineSpacing: oneOf(input.lineSpacing, ['compact', 'normal', 'loose'], fallback.lineSpacing),
    theme: oneOf(input.theme, ['light', 'dark', 'system'], fallback.theme),
    palette: oneOf(input.palette, ['paper', 'indigo', 'pine'], fallback.palette)
  }
}

/** 只露头 3 尾 4；短 key 全遮 */
export function maskKey(key: string): string {
  if (!key) return ''
  if (key.length <= 8) return '****'
  return `${key.slice(0, 3)}****${key.slice(-4)}`
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
