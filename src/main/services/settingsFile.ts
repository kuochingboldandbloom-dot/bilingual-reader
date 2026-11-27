import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'

const FILE = 'settings.json'

export const settingsPath = (userDataPath: string): string => join(userDataPath, FILE)

/** 文件不存在则写入默认模板（apiKey 留空）；返回文件路径 */
export function ensureSettingsFile(userDataPath: string): string {
  const p = settingsPath(userDataPath)
  if (!existsSync(p)) writeFileSync(p, JSON.stringify(DEFAULT_SETTINGS, null, 2) + '\n', 'utf8')
  return p
}

/** 读 settings.json，缺字段用默认值补齐；损坏或缺失返回默认值 */
export function loadSettings(userDataPath: string): Settings {
  try {
    const raw = JSON.parse(readFileSync(settingsPath(userDataPath), 'utf8')) as Partial<Settings>
    return {
      llm: { ...DEFAULT_SETTINGS.llm, ...(raw.llm ?? {}) },
      ...(typeof raw.lastDir === 'string' && raw.lastDir ? { lastDir: raw.lastDir } : {})
    }
  } catch {
    return { llm: { ...DEFAULT_SETTINGS.llm } }
  }
}

/** 只改 lastDir，其余字段（尤其 apiKey）原样保留；返回上次目录（没有则 undefined） */
export function rememberLastDir(userDataPath: string, filePath: string): void {
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(readFileSync(settingsPath(userDataPath), 'utf8')) as Record<string, unknown>
  } catch {
    raw = { ...DEFAULT_SETTINGS }
  }
  const dir = dirname(filePath)
  if (raw.lastDir === dir) return
  writeFileSync(
    settingsPath(userDataPath),
    JSON.stringify({ ...raw, lastDir: dir }, null, 2) + '\n',
    'utf8'
  )
}

export function lastDirOf(settings: Settings): string | undefined {
  return settings.lastDir && existsSync(settings.lastDir) ? settings.lastDir : undefined
}
