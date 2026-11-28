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
import { hostOf, maskKey, sanitizeLlm, sanitizeReader, type LlmPublic } from '@shared/settingsForm'
import type { SecretStore } from './secretStore'

const FILE = 'settings.json'
/** 加密不可用时明文落盘的前缀；密文不带前缀 */
const PLAIN_PREFIX = 'plain:'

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

const llmOf = (raw: Raw): Record<string, unknown> => (raw.llm as Record<string, unknown>) ?? {}

const keyringOf = (raw: Raw): Record<string, unknown> =>
  (raw.keyring as Record<string, unknown>) ?? {}

/** 只取公开字段，密钥永远不从这里出来 */
const publicOf = ({
  baseUrl,
  model,
  temperature,
  timeoutMs,
  concurrency
}: LlmSettings): LlmPublic => ({
  baseUrl,
  model,
  temperature,
  timeoutMs,
  concurrency
})

/** 文件不存在则写入默认模板；返回文件路径 */
export function ensureSettingsFile(userDataPath: string): string {
  const p = settingsPath(userDataPath)
  if (!existsSync(p)) writeFileSync(p, JSON.stringify(DEFAULT_SETTINGS, null, 2) + '\n', 'utf8')
  return p
}

/** 一条密文 → 明文；解不开返回 ''（按未配置处理） */
function decryptEntry(v: unknown, secrets?: SecretStore): string {
  if (typeof v !== 'string' || !v) return ''
  if (v.startsWith(PLAIN_PREFIX)) return v.slice(PLAIN_PREFIX.length)
  if (!secrets?.available) return ''
  try {
    return secrets.decrypt(v)
  } catch {
    return ''
  }
}

function encryptEntry(key: string, secrets?: SecretStore): string {
  return secrets?.available ? secrets.encrypt(key) : PLAIN_PREFIX + key
}

/** 所有槽位的明文 key：主机名 → key */
export function readKeyring(userDataPath: string, secrets?: SecretStore): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [host, v] of Object.entries(keyringOf(readRaw(userDataPath)))) {
    const k = decryptEntry(v, secrets)
    if (k) out[host] = k
  }
  return out
}

/** 给设置页：主机名 → 掩码 */
export function keyMasks(userDataPath: string, secrets?: SecretStore): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [host, k] of Object.entries(readKeyring(userDataPath, secrets))) out[host] = maskKey(k)
  return out
}

/** 某个服务已保存的 key（测试连接 / 拉取列表时表单留空用） */
export function keyFor(
  userDataPath: string,
  secrets: SecretStore | undefined,
  baseUrl: string
): string {
  const host = hostOf(baseUrl)
  return host ? (readKeyring(userDataPath, secrets)[host] ?? '') : ''
}

/**
 * 启动时把旧字段挪进 keyring（幂等）：
 * - bet③ 的 `llm.apiKeyEnc`（密文）→ 原样挪（槽位已有值则不覆盖）；
 * - bet② 的明文 `llm.apiKey` → 能加密就加密，否则 plain: 前缀。
 * 槽位 = llm.baseUrl 的主机名。
 */
export function migrateKeyring(userDataPath: string, secrets: SecretStore): void {
  const raw = readRaw(userDataPath)
  const llm = llmOf(raw)
  const enc = llm.apiKeyEnc
  const plain = llm.apiKey
  if (typeof enc !== 'string' && typeof plain !== 'string') return
  const host = hostOf(String(llm.baseUrl ?? DEFAULT_SETTINGS.llm.baseUrl))
  if (!host) return
  const keyring = { ...keyringOf(raw) }
  if (typeof enc === 'string' && enc && !(host in keyring)) keyring[host] = enc
  if (typeof plain === 'string' && plain) {
    keyring[host] = encryptEntry(plain, secrets)
  }
  const nextLlm = { ...llm }
  delete nextLlm.apiKey
  delete nextLlm.apiKeyEnc
  writeRaw(userDataPath, { ...raw, llm: nextLlm, keyring })
}

/** 读 settings.json，缺字段用默认值补齐；损坏返回默认值。apiKey = keyring 里当前 baseUrl 那把 */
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
    llm: { ...llm, apiKey: keyFor(userDataPath, secrets, llm.baseUrl) },
    reader: sanitizeReader((raw.reader as Partial<ReaderSettings>) ?? {}, DEFAULT_READER),
    ...(typeof raw.lastDir === 'string' && raw.lastDir ? { lastDir: raw.lastDir } : {})
  }
}

/** 应用补丁并写回；不合法抛 CONFIG 且不动文件；apiKey 写进（新）baseUrl 主机名的槽位；返回写入后的完整配置 */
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
  delete nextLlm.apiKey
  delete nextLlm.apiKeyEnc
  const keyring = { ...keyringOf(raw) }
  const key = patch.apiKey?.trim()
  const host = hostOf(llm.baseUrl)
  if (key && host) keyring[host] = encryptEntry(key, secrets)
  writeRaw(userDataPath, { ...raw, llm: nextLlm, reader, keyring })
  return loadSettings(userDataPath, secrets)
}

/** 只改 lastDir，其余字段（尤其 keyring）原样保留 */
export function rememberLastDir(userDataPath: string, filePath: string): void {
  const raw = readRaw(userDataPath)
  const dir = dirname(filePath)
  if (raw.lastDir === dir) return
  writeRaw(userDataPath, { ...raw, lastDir: dir })
}

export function lastDirOf(settings: Settings): string | undefined {
  return settings.lastDir && existsSync(settings.lastDir) ? settings.lastDir : undefined
}
