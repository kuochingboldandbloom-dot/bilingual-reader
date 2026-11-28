import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BookMeta } from '@shared/types'
import { bookIdOf } from './bookId'
import { createShelfService, type ShelfServiceDeps } from './shelfService'

let dir = ''
let shelfPath = ''

const metaOf = (filePath: string, over: Partial<BookMeta> = {}): BookMeta => ({
  id: bookIdOf(filePath),
  title: 'Book',
  format: 'epub',
  chapterCount: 3,
  chapters: [],
  ...over
})
const progress = { chapterIndex: 1, paragraphIndex: 4, chapterTitle: 'Ch2' }

/** exists 与 now 由测试控制；每次 make 都从磁盘重新读 */
const make = (extra: Partial<ShelfServiceDeps> = {}): ReturnType<typeof createShelfService> =>
  createShelfService({ shelfPath, exists: () => true, now: () => 1000, ...extra })
const onDisk = (): unknown => JSON.parse(readFileSync(shelfPath, 'utf8'))
const record = (over: Record<string, unknown>): Record<string, unknown> => ({
  id: 'a',
  filePath: 'C:/lib/a.epub',
  title: 'A',
  format: 'epub',
  chapterCount: 3,
  addedAt: 1,
  lastOpenedAt: 1,
  ...over
})

describe('shelfService', () => {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'shelf-'))
    shelfPath = join(dir, 'shelf.json')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  it('文件不存在 / JSON 损坏 / 形状不对 → 空书架，不抛错', () => {
    expect(make().list()).toEqual([])
    writeFileSync(shelfPath, '{not json', 'utf8')
    expect(make().list()).toEqual([])
    writeFileSync(shelfPath, JSON.stringify({ version: 1, books: 'nope' }), 'utf8')
    expect(make().list()).toEqual([])
    writeFileSync(shelfPath, JSON.stringify({ version: 1, books: [{ id: 'x' }] }), 'utf8')
    expect(make().list()).toEqual([])
  })

  it('只是进度坏了：书还在，进度当作没读过', () => {
    writeFileSync(
      shelfPath,
      JSON.stringify({ version: 1, books: [record({ progress: { chapterIndex: -1 } })] }),
      'utf8'
    )
    expect(make().list()).toEqual([expect.objectContaining({ id: 'a', progress: null })])
  })

  it('touch 新书：加入并落盘，返回 true；条目带 exists 且不含 filePath', () => {
    const shelf = make({ exists: (p) => p.endsWith('.epub') })
    const meta = metaOf('C:/lib/a.epub')
    expect(shelf.touch(meta, 'C:/lib/a.epub')).toBe(true)
    expect(shelf.list()).toEqual([
      {
        id: meta.id,
        title: 'Book',
        format: 'epub',
        chapterCount: 3,
        addedAt: 1000,
        lastOpenedAt: 1000,
        progress: null,
        exists: true
      }
    ])
    expect(onDisk()).toEqual({
      version: 1,
      books: [
        {
          id: meta.id,
          filePath: 'C:/lib/a.epub',
          title: 'Book',
          format: 'epub',
          chapterCount: 3,
          addedAt: 1000,
          lastOpenedAt: 1000,
          progress: null
        }
      ],
      remembered: {}
    })
  })

  it('touch 已有的书：更新书名 / 章数 / lastOpenedAt，进度保留，返回 false', () => {
    const meta = metaOf('C:/lib/a.epub')
    make().touch(meta, 'C:/lib/a.epub')
    make().saveProgress(meta.id, progress)
    const later = make({ now: () => 5000 })
    expect(
      later.touch(metaOf('C:/lib/a.epub', { title: 'New', chapterCount: 5 }), 'C:/lib/a.epub')
    ).toBe(false)
    expect(later.list()).toEqual([
      expect.objectContaining({ title: 'New', chapterCount: 5, lastOpenedAt: 5000, progress })
    ])
  })

  it('列表按 lastOpenedAt 倒序', () => {
    let t = 1000
    const shelf = make({ now: () => t })
    const a = metaOf('C:/lib/a.epub', { title: 'A' })
    const b = metaOf('C:/lib/b.epub', { title: 'B' })
    shelf.touch(a, 'C:/lib/a.epub')
    t = 2000
    shelf.touch(b, 'C:/lib/b.epub')
    expect(shelf.list().map((e) => e.title)).toEqual(['B', 'A'])
    t = 3000
    shelf.touch(a, 'C:/lib/a.epub')
    expect(shelf.list().map((e) => e.title)).toEqual(['A', 'B'])
  })

  it('exists 每次现算', () => {
    const present = new Set(['C:/lib/a.epub'])
    const shelf = make({ exists: (p) => present.has(p) })
    shelf.touch(metaOf('C:/lib/a.epub'), 'C:/lib/a.epub')
    expect(shelf.list()[0]?.exists).toBe(true)
    present.clear()
    expect(shelf.list()[0]?.exists).toBe(false)
  })

  it('saveProgress 只改这一条；不在书架则忽略', () => {
    const shelf = make()
    const a = metaOf('C:/lib/a.epub', { title: 'A' })
    const b = metaOf('C:/lib/b.epub', { title: 'B' })
    shelf.touch(a, 'C:/lib/a.epub')
    shelf.touch(b, 'C:/lib/b.epub')
    shelf.saveProgress(a.id, progress)
    shelf.saveProgress('nope', progress)
    expect(shelf.list().map((e) => e.progress)).toEqual([progress, null])
  })

  it('pathOf：在书架给路径，不在给 undefined', () => {
    const shelf = make()
    const meta = metaOf('C:/lib/a.epub')
    shelf.touch(meta, 'C:/lib/a.epub')
    expect(shelf.pathOf(meta.id)).toBe('C:/lib/a.epub')
    expect(shelf.pathOf('nope')).toBeUndefined()
  })

  it('updatePath：改路径换 id，进度原样保留', () => {
    const shelf = make()
    const old = metaOf('C:/lib/a.epub')
    shelf.touch(old, 'C:/lib/a.epub')
    shelf.saveProgress(old.id, progress)
    const newPath = 'C:/lib/moved.epub'
    shelf.updatePath(old.id, bookIdOf(newPath), newPath)
    expect(shelf.pathOf(old.id)).toBeUndefined()
    expect(shelf.list()).toEqual([expect.objectContaining({ id: bookIdOf(newPath), progress })])
  })

  it('updatePath 撞上已有条目：合并成一条，旧进度优先', () => {
    const shelf = make()
    const old = metaOf('C:/lib/old.epub')
    const newPath = 'C:/lib/a.epub'
    shelf.touch(old, 'C:/lib/old.epub')
    shelf.saveProgress(old.id, progress)
    shelf.touch(metaOf(newPath), newPath)
    shelf.updatePath(old.id, bookIdOf(newPath), newPath)
    const list = shelf.list()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: bookIdOf(newPath), progress })
  })

  it('remove：删记录并返回新列表', () => {
    const shelf = make()
    const a = metaOf('C:/lib/a.epub', { title: 'A' })
    const b = metaOf('C:/lib/b.epub', { title: 'B' })
    shelf.touch(a, 'C:/lib/a.epub')
    shelf.touch(b, 'C:/lib/b.epub')
    expect(shelf.remove(a.id).map((e) => e.title)).toEqual(['B'])
    expect(
      make()
        .list()
        .map((e) => e.title)
    ).toEqual(['B'])
  })

  it('移除后重新导入同一本书：进度回来，记下的那份随之清掉', () => {
    const shelf = make()
    const meta = metaOf('C:/lib/a.epub')
    shelf.touch(meta, 'C:/lib/a.epub')
    shelf.saveProgress(meta.id, progress)
    shelf.remove(meta.id)
    expect(shelf.list()).toEqual([])
    expect(make().touch(meta, 'C:/lib/a.epub')).toBe(true)
    expect(make().list()).toEqual([expect.objectContaining({ id: meta.id, progress })])
    expect((onDisk() as { remembered: unknown }).remembered).toEqual({})
  })

  it('移除时没读过：不留任何记下的进度', () => {
    const shelf = make()
    const meta = metaOf('C:/lib/a.epub')
    shelf.touch(meta, 'C:/lib/a.epub')
    shelf.remove(meta.id)
    expect((onDisk() as { remembered: unknown }).remembered).toEqual({})
  })

  it('记下的进度形状不对：当作没读过，坏条目丢弃', () => {
    const meta = metaOf('C:/lib/a.epub')
    writeFileSync(
      shelfPath,
      JSON.stringify({
        version: 1,
        books: [],
        remembered: { [meta.id]: { chapterIndex: 'x' }, junk: 'junk' }
      }),
      'utf8'
    )
    const shelf = make()
    shelf.touch(meta, 'C:/lib/a.epub')
    expect(shelf.list()[0]?.progress).toBeNull()
    expect((onDisk() as { remembered: unknown }).remembered).toEqual({})
  })
})
