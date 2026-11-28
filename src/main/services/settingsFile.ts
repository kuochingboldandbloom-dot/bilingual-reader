import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  DEFAULT_READER,
  DEFAULT_SETTINGS,
  type LlmSettings,
  type ReaderSettings,
  type Settings,
  type SettingsPatch
} from '@shared/types'
import { sanitizeLlm, sanitizeReader, type LlmPublic } from '@shared/settingsForm'
import type { SecretStore } from './secretStore'

const FILE = 'settings.json'

export const settingsPath = (userDataPath: string): string => join(userDataPath, FILE)

type Raw = Record<string, unknown>

function readRaw(userDataPath: string): Raw {
  try {
    return JSON.parse(readFileSync(settingsPath(userDataPath), 'utf8')) as Raw
  } catch {
    return {}
  }
}

function writeRaw(userDataPath: string, raw: Raw): void {
  writeFileSync(settingsPath(userDataPath), JSON.stringify(raw, null, 2) + '\n', 'utf8')
}

const llmOf = (raw: Raw): Record<string, unknown> =>
  (raw.llm as Record<string, unknown>) ?? {}

/** 只取公开字段，密钥永远不从这里出来 */
const publicOf = ({ baseUrl, model, temperature, timeoutMs, concurrency }: LlmSettings): LlmPublic => ({
  baseUrl,
  model,
  temperature,
  timeoutMs,
  concurrency
})

/** 文件不存在则写入默认模板（apiKey 留空）；返回文件路径 */
export function ensureSettingsFile(userDataPath: string): string {
  const p = settingsPath(userDataPath)
  if (!existsSync(p)) writeFileSync(p, JSON.stringify(DEFAULT_SETTINGS, null, 2) + '\n', 'utf8')
  return p
}

/** 明文 key 存在且系统加密可用 → 换成密文（只做一次，之后文件里不再有明文） */
export function migrateApiKey(userDataPath: string, secrets: SecretStore): void {
  const raw = readRaw(userDataPath)
  const plain = llmOf(raw).apiKey
  if (typeof plain !== 'string' || !plain || !secrets.available) return
  try {
    const llm: Record<string, unknown> = { ...llmOf(raw), apiKeyEnc: secrets.encrypt(plain) }
    delete llm.apiKey
    writeRaw(userDataPath, { ...raw, llm })
  } catch {
    // 加密失败就保留明文，下次启动再试
  }
}

function readApiKey(raw: Raw, secrets?: SecretStore): string {
  const enc = llmOf(raw).apiKeyEnc
  if (typeof enc === 'string' && enc && secrets?.available) {
    try {
      return secrets.decrypt(enc)
    } catch {
      return ''
    }
  }
  const plain = llmOf(raw).apiKey
  return typeof plain === 'string' ? plain : ''
}

/** 读 settings.json，缺字段用默认值补齐；损坏返回默认值 */
export function loadSettings(userDataPath: string, secrets?: SecretStore): Settings {
  const raw = readRaw(userDataPath)
  const merged: LlmSettings = { ...DEFAULT_SETTINGS.llm, ...(llmOf(raw) as Partial<LlmSettings>) }
  let llm: LlmPublic
  try {
    llm = sanitizeLlm(publicOf(merged), DEFAULT_SETTINGS.llm)
  } catch {
    llm = { ...DEFAULT_SETTINGS.llm }
  }
  return {
    llm: { ...llm, apiKey: readApiKey(raw, secrets) },
    reader: sanitizeReader((raw.reader as Partial<ReaderSettings>) ?? {}, DEFAULT_READER),
    ...(typeof raw.lastDir === 'string' && raw.lastDir ? { lastDir: raw.lastDir } : {})
  }
}

/** 应用补丁并写回；不合法抛 CONFIG 且不动文件；返回写入后的完整配置 */
export function saveSettings(
  userDataPath: string,
  patch: SettingsPatch,
  secrets?: SecretStore
): Settings {
  const raw = readRaw(userDataPath)
  const current = loadSettings(userDataPath, secrets)
  const currentPublic = publicOf(current.llm)
  const llm = sanitizeLlm({ ...currentPublic, ...(patch.llm ?? {}) }, currentPublic)
  const reader = sanitizeReader({ ...current.reader, ...(patch.reader ?? {}) }, current.reader)
  const nextLlm: Record<string, unknown> = { ...llmOf(raw), ...llm }
  if (patch.apiKey && patch.apiKey.trim()) {
    const key = patch.apiKey.trim()
    if (secrets?.available) {
      nextLlm.apiKeyEnc = secrets.encrypt(key)
      delete nextLlm.apiKey
    } else {
      nextLlm.apiKey = key
    }
  }
  writeRaw(userDataPath, { ...raw, llm: nextLlm, reader })
  return loadSettings(userDataPath, secrets)
}

/** 只改 lastDir，其余字段（尤其 apiKey）原样保留 */
export function rememberLastDir(userDataPath: string, filePath: string): void {
  const raw = readRaw(userDataPath)
  const dir = dirname(filePath)
  if (raw.lastDir === dir) return
  writeRaw(userDataPath, { ...raw, lastDir: dir })
}

export function lastDirOf(settings: Settings): string | undefined {
  return settings.lastDir && existsSync(settings.lastDir) ? settings.lastDir : undefined
}
