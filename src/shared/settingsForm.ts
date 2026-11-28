import { appError } from './errors'
import { clampConcurrency } from './core/concurrency'
import { clampFontSize } from './appearance'
import type { LlmSettings, ReaderSettings } from './types'

export type LlmPublic = Omit<LlmSettings, 'apiKey'>

export type PresetId = 'deepseek' | 'doubao' | 'glm' | 'kimi' | 'ollama' | 'custom'

export interface LlmModel {
  id: string
  /** 下拉项后面的小字说明 */
  note: string
}

export interface LlmPreset {
  id: PresetId
  label: string
  baseUrl: string
  /** 该预设的默认模型名；'' 表示必须由用户填或拉取 */
  model: string
  /** 静态候选；会被「从服务拉取」的结果补齐 */
  models: readonly LlmModel[]
  /** 模型名下方的提示，'' 不显示 */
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
    models: [
      { id: 'deepseek-flash', note: '默认 · 便宜 · 快' },
      { id: 'deepseek-v4-pro', note: '更强 · 更贵' }
    ],
    modelHint: '',
    keyHint: '在 platform.deepseek.com 的「API Keys」页创建'
  },
  {
    id: 'doubao',
    label: '豆包（火山方舟）',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    model: '',
    models: [],
    modelHint:
      '方舟没有固定模型表：填好 API Key 后点「拉取列表」从你的账号拉取（未开通的模型会报 ModelNotOpen，需先在方舟控制台「开通管理」开通），或手动输入推理接入点 ID（ep- 开头）',
    keyHint: '在方舟控制台「API Key 管理」创建；与其他服务不通用'
  },
  {
    id: 'glm',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-5.3-flash',
    models: [
      { id: 'glm-5.3-flash', note: '轻量 · 翻译推荐' },
      { id: 'glm-4.7-flash', note: '上一代轻量' },
      { id: 'glm-5.3', note: '旗舰 · 强制思考 · 翻译慢且贵' }
    ],
    modelHint: '',
    keyHint: '在 open.bigmodel.cn 的「API Keys」创建'
  },
  {
    id: 'kimi',
    label: 'Kimi（月之暗面）',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'kimi-k2.6',
    models: [
      { id: 'kimi-k2.6', note: '均衡 · 翻译推荐' },
      { id: 'kimi-k3', note: '最新旗舰' },
      { id: 'kimi-k3.1-pro', note: '最强 · 更贵' }
    ],
    modelHint: '',
    keyHint: '在 platform.moonshot.cn 的「API Key 管理」创建'
  },
  {
    id: 'ollama',
    label: 'Ollama（本机）',
    baseUrl: 'http://localhost:11434/v1',
    model: '',
    models: [],
    modelHint: '点「拉取列表」会读取本机 `ollama list`，也可手填，如 qwen3:8b',
    keyHint: '本机模型不校验 key，随便填一个即可'
  },
  { id: 'custom', label: '自定义', baseUrl: '', model: '', models: [], modelHint: '', keyHint: '' }
]

/** 下拉里「手动输入…」那一项的值；不会与任何真实模型名冲突 */
export const MANUAL_MODEL = '__manual__'

export function presetIdOf(baseUrl: string): PresetId {
  const norm = baseUrl.trim().replace(/\/+$/, '')
  return LLM_PRESETS.find((p) => p.id !== 'custom' && p.baseUrl === norm)?.id ?? 'custom'
}

/** 接口主机名（小写）= key 的槽位；非法地址返回 '' */
export function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl.trim()).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** 预设静态候选 ∪ 拉取结果（去重，静态在前） */
export function modelOptions(
  preset: LlmPreset | undefined,
  fetched: readonly string[]
): LlmModel[] {
  const stat = preset?.models ?? []
  const seen = new Set(stat.map((m) => m.id))
  const extra: string[] = []
  for (const raw of fetched) {
    const id = raw.trim()
    if (id && !seen.has(id)) {
      seen.add(id)
      extra.push(id)
    }
  }
  return [...stat, ...extra.map((id) => ({ id, note: '' }))]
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
