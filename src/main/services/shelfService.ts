import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import type { BookFormat, BookMeta, ReadingProgress, ShelfEntry, ShelfRecord } from '@shared/types'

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
const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0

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

/** shelf.json 的形状：books 是书架；remembered 是被移除的书读到哪里（按 id），重新导入时接回去 */
interface ShelfFile {
  books: ShelfRecord[]
  remembered: Record<string, ReadingProgress>
}

export function createShelfService(deps: ShelfServiceDeps): ShelfService {
  const { shelfPath } = deps
  const exists = deps.exists ?? existsSync
  const now = deps.now ?? Date.now

  function load(): ShelfFile {
    try {
      const raw = JSON.parse(readFileSync(shelfPath, 'utf8')) as {
        books?: unknown
        remembered?: unknown
      }
      if (!Array.isArray(raw.books)) return { books: [], remembered: {} }
      const remembered: Record<string, ReadingProgress> = {}
      if (raw.remembered && typeof raw.remembered === 'object') {
        for (const [id, p] of Object.entries(raw.remembered)) {
          const ok = progressOf(p)
          if (ok) remembered[id] = ok
        }
      }
      return {
        books: raw.books.map(recordOf).filter((r): r is ShelfRecord => r !== null),
        remembered
      }
    } catch {
      return { books: [], remembered: {} }
    }
  }
  function save(file: ShelfFile): void {
    const text = JSON.stringify({ version: 1, ...file }, null, 2) + '\n'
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
    const { books } = load()
    return [...books].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt).map(entryOf)
  }

  function pathOf(bookId: string): string | undefined {
    return load().books.find((r) => r.id === bookId)?.filePath
  }

  function touch(meta: BookMeta, filePath: string): boolean {
    const file = load()
    const i = indexOf(file.books, meta.id)
    const at = now()
    if (i === -1) {
      // 这本书之前被移除过：把当时读到的位置接回来
      const progress = file.remembered[meta.id] ?? null
      delete file.remembered[meta.id]
      file.books.push({
        id: meta.id,
        filePath,
        title: meta.title,
        format: meta.format,
        chapterCount: meta.chapterCount,
        addedAt: at,
        lastOpenedAt: at,
        progress
      })
      save(file)
      return true
    }
    file.books[i] = {
      ...file.books[i],
      title: meta.title,
      format: meta.format,
      chapterCount: meta.chapterCount,
      lastOpenedAt: at
    }
    save(file)
    return false
  }

  function saveProgress(bookId: string, progress: ReadingProgress): void {
    const file = load()
    const i = indexOf(file.books, bookId)
    if (i === -1) return
    file.books[i] = { ...file.books[i], progress: { ...progress } }
    save(file)
  }

  function updatePath(oldId: string, newId: string, newPath: string): void {
    const file = load()
    const i = indexOf(file.books, oldId)
    if (i === -1) return
    const old = file.books[i]
    const j = indexOf(file.books, newId)
    if (j !== -1 && j !== i) {
      file.books[j] = { ...file.books[j], progress: old.progress ?? file.books[j].progress }
      file.books.splice(i, 1)
    } else {
      file.books[i] = { ...old, id: newId, filePath: newPath }
    }
    save(file)
  }

  /** 只删书架记录；读到的位置记进 remembered，同一本书再导入时接回。书库副本与译文缓存不归这里管 */
  function remove(bookId: string): ShelfEntry[] {
    const file = load()
    const removed = file.books.find((r) => r.id === bookId)
    if (removed?.progress) file.remembered[bookId] = removed.progress
    file.books = file.books.filter((r) => r.id !== bookId)
    save(file)
    return [...file.books].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt).map(entryOf)
  }

  return { list, pathOf, touch, saveProgress, updatePath, remove }
}
