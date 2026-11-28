import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { CacheStats, Note } from '@shared/types'
import { PROMPT_VERSION, buildUserPrompt, type PromptInput } from '@shared/prompts'

export interface CacheEntry {
  translation: string
  notes: Note[]
  model: string
  promptVersion: number
}

interface CacheFile {
  version: 1
  entries: Record<string, CacheEntry>
}

export interface TranslationCache {
  get(key: string): CacheEntry | undefined
  set(key: string, entry: CacheEntry): void
  /** 把内存表写到磁盘；没有改动则什么都不做 */
  flush(): void
  /** 先落盘再统计；bytes = 文件大小（文件还没生成就按内容长度算） */
  stats(): CacheStats
  clear(): void
}

const FLUSH_DELAY_MS = 300

/**
 * 缓存钥匙 = sha256(提示词版本 + 模型 + 完整用户提示词)。
 * 用户提示词里已含书名、章节、上段结尾、原文，所以换模型 / 升提示词 / 改任何上下文都不会命中旧缓存。
 */
export function cacheKey(req: PromptInput, model: string): string {
  return createHash('sha256')
    .update(`${PROMPT_VERSION}\n${model}\n${buildUserPrompt(req)}`)
    .digest('hex')
}

function loadEntries(filePath: string): Record<string, CacheEntry> {
  try {
    if (!existsSync(filePath)) return {}
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as Partial<CacheFile>
    return parsed.version === 1 && parsed.entries && typeof parsed.entries === 'object'
      ? parsed.entries
      : {}
  } catch {
    return {}
  }
}

/** 内存为主、延迟落盘的单文件缓存。损坏或缺失都按空缓存起步，绝不让阅读因为缓存失败而中断。 */
export function createTranslationCache(filePath: string): TranslationCache {
  let entries = loadEntries(filePath)
  let dirty = false
  let timer: NodeJS.Timeout | null = null

  const flush = (): void => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (!dirty) return
    try {
      mkdirSync(dirname(filePath), { recursive: true })
      writeFileSync(filePath, JSON.stringify({ version: 1, entries }), 'utf8')
      dirty = false
    } catch {
      // 写不进去就留在内存里，下次再试
    }
  }

  return {
    get(key) {
      const e = entries[key]
      return e && typeof e.translation === 'string' ? e : undefined
    },
    set(key, entry) {
      entries[key] = entry
      dirty = true
      timer ??= setTimeout(() => {
        timer = null
        flush()
      }, FLUSH_DELAY_MS)
    },
    flush,
    stats() {
      flush()
      const bytes = existsSync(filePath)
        ? statSync(filePath).size
        : JSON.stringify({ version: 1, entries }).length
      return { count: Object.keys(entries).length, bytes }
    },
    clear() {
      entries = {}
      dirty = true
      flush()
    }
  }
}
