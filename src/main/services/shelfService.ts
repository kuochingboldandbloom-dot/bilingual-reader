import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type {
  BookFormat,
  BookMeta,
  ReadingProgress,
  ShelfEntry,
  ShelfRecord
} from '@shared/types'

export interface ShelfServiceDeps {
  shelfPath: string
  /** 默认 existsSync；测试注入 */
  exists?: (path: string) => boolean
  /** 默认 Date.now；测试注入 */
  now?: () => number
}

/** 书架记录的存取。只管 shelf.json，不碰对话框、解析与文件复制（那些在 ipc/shelf.ts 编排） */
export interface ShelfService {
  /** 按 lastOpenedAt 倒序；每条带 exists */
  list(): ShelfEntry[]
  pathOf(bookId: string): string | undefined
  /** 打开成功后调用：不在就加入返回 true；在就更新书名 / 格式 / 章数 / lastOpenedAt 返回 false */
  touch(meta: BookMeta, filePath: string): boolean
  /** 只改这一条的进度；不在书架则忽略 */
  saveProgress(bookId: string, progress: ReadingProgress): void
  /** 重新找到之后调用：旧 id 的记录改指向新路径、换成 newId，进度原样保留 */
  updatePath(oldId: string, newId: string, newPath: string): void
  remove(bookId: string): ShelfEntry[]
}

const FORMATS: ReadonlySet<string> = new Set(['txt', 'md', 'epub'])
const str = (v: unknown): v is string => typeof v === 'string'
const count = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0

function progressOf(v: unknown): ReadingProgress | null {
  if (!v || typeof v !== 'object') return null
  const p = v as Record<string, unknown>
  if (!count(p.chapterIndex) || !count(p.paragraphIndex) || !str(p.chapterTitle)) return null
  return {
    chapterIndex: p.chapterIndex,
    paragraphIndex: p.paragraphIndex,
    chapterTitle: p.chapterTitle
  }
}

/** 缺字段或类型不对 → 整条不要；只是进度坏了 → 保留、进度当 null */
function recordOf(raw: unknown): ShelfRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!str(r.id) || !str(r.filePath) || !str(r.title)) return null
  if (!str(r.format) || !FORMATS.has(r.format)) return null
  if (!count(r.chapterCount) || !count(r.addedAt) || !count(r.lastOpenedAt)) return null
  return {
    id: r.id,
    filePath: r.filePath,
    title: r.title,
    format: r.format as BookFormat,
    chapterCount: r.chapterCount,
    addedAt: r.addedAt,
    lastOpenedAt: r.lastOpenedAt,
    progress: progressOf(r.progress)
  }
}

export function createShelfService(deps: ShelfServiceDeps): ShelfService {
  const { shelfPath } = deps
  const exists = deps.exists ?? existsSync
  const now = deps.now ?? Date.now

  function load(): ShelfRecord[] {
    try {
      const raw = JSON.parse(readFileSync(shelfPath, 'utf8')) as { books?: unknown }
      if (!Array.isArray(raw.books)) return []
      return raw.books.map(recordOf).filter((r): r is ShelfRecord => r !== null)
    } catch {
      return []
    }
  }
  function save(records: ShelfRecord[]): void {
    const text = JSON.stringify({ version: 1, books: records }, null, 2) + '\n'
    writeFileSync(shelfPath, text, 'utf8')
  }
  function entryOf(r: ShelfRecord): ShelfEntry {
    return {
      id: r.id,
      title: r.title,
      format: r.format,
      chapterCount: r.chapterCount,
      addedAt: r.addedAt,
      lastOpenedAt: r.lastOpenedAt,
      progress: r.progress,
      exists: exists(r.filePath)
    }
  }
  const indexOf = (records: ShelfRecord[], bookId: string): number =>
    records.findIndex((r) => r.id === bookId)

  function list(): ShelfEntry[] {
    return [...load()]
      .sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)
      .map(entryOf)
  }

  function pathOf(bookId: string): string | undefined {
    return load().find((r) => r.id === bookId)?.filePath
  }

  function touch(meta: BookMeta, filePath: string): boolean {
    const records = load()
    const i = indexOf(records, meta.id)
    const at = now()
    if (i === -1) {
      records.push({
        id: meta.id,
        filePath,
        title: meta.title,
        format: meta.format,
        chapterCount: meta.chapterCount,
        addedAt: at,
        lastOpenedAt: at,
        progress: null
      })
      save(records)
      return true
    }
    records[i] = {
      ...records[i],
      title: meta.title,
      format: meta.format,
      chapterCount: meta.chapterCount,
      lastOpenedAt: at
    }
    save(records)
    return false
  }

  function saveProgress(bookId: string, progress: ReadingProgress): void {
    const records = load()
    const i = indexOf(records, bookId)
    if (i === -1) return
    records[i] = { ...records[i], progress: { ...progress } }
    save(records)
  }

  function updatePath(oldId: string, newId: string, newPath: string): void {
    const records = load()
    const i = indexOf(records, oldId)
    if (i === -1) return
    const old = records[i]
    const j = indexOf(records, newId)
    if (j !== -1 && j !== i) {
      records[j] = { ...records[j], progress: old.progress ?? records[j].progress }
      records.splice(i, 1)
    } else {
      records[i] = { ...old, id: newId, filePath: newPath }
    }
    save(records)
  }

  function remove(bookId: string): ShelfEntry[] {
    const records = load().filter((r) => r.id !== bookId)
    save(records)
    return records.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt).map(entryOf)
  }

  return { list, pathOf, touch, saveProgress, updatePath, remove }
}
