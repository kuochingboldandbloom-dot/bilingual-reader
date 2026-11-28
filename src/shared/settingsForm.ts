import { appError } from './errors'
import { clampConcurrency } from './core/concurrency'
import { clampFontSize } from './appearance'
import type { LlmSettings, ReaderSettings } from './types'

export type LlmPublic = Omit<LlmSettings, 'apiKey'>

export type PresetId = 'deepseek' | 'doubao' | 'ollama' | 'custom'

export interface LlmPreset {
  id: PresetId
  label: string
  baseUrl: string
  /** 该预设的默认模型名；'' 表示必须由用户填（如方舟的接入点 ID） */
  model: string
  /** 模型名输入框下方的提示，'' 不显示 */
  modelHint: string
  /** key 输入框下方的提示，'' 不显示 */
  keyHint: string
}

export const LLM_PRESETS: readonly LlmPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    modelHint: '',
    keyHint: '在 platform.deepseek.com 的「API Keys」页创建'
  },
  {
    id: 'doubao',
    label: '豆包（火山方舟）',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    model: '',
    modelHint:
      '填方舟控制台的推理接入点 ID（ep- 开头）或 Model ID（如 doubao-seed-2-1-pro-260915），需先在「开通管理」里开通该模型',
    keyHint: '在方舟控制台「API Key 管理」创建；与 DeepSeek 的 key 不通用'
  },
  {
    id: 'ollama',
    label: 'Ollama（本机）',
    baseUrl: 'http://localhost:11434/v1',
    model: '',
    modelHint: '填 `ollama list` 里的模型名，如 qwen3:8b',
    keyHint: '本机模型不校验 key，随便填一个即可'
  },
  { id: 'custom', label: '自定义', baseUrl: '', model: '', modelHint: '', keyHint: '' }
]

export function presetIdOf(baseUrl: string): PresetId {
  const norm = baseUrl.trim().replace(/\/+$/, '')
  return LLM_PRESETS.find((p) => p.id !== 'custom' && p.baseUrl === norm)?.id ?? 'custom'
}

/**
 * 切换预设：地址一定换；模型名若是"某个预设的默认值"或为空就跟着换，
 * 用户自己填的（微调名、接入点 ID）保留。自定义预设不改任何字段。
 */
export function applyPreset(
  cur: { baseUrl: string; model: string },
  id: PresetId
): { baseUrl: string; model: string } {
  const next = LLM_PRESETS.find((p) => p.id === id)
  if (!next || next.id === 'custom') return cur
  const m = cur.model.trim()
  const isPresetModel = m === '' || LLM_PRESETS.some((p) => p.model !== '' && p.model === m)
  return { baseUrl: next.baseUrl, model: isPresetModel ? next.model : cur.model }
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
