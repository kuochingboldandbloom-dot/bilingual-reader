# bet④b「书架 + 进度记忆」实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use pm-executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 启动进书架；「导入」把书复制进 `文档\Bilingual Reader Library` 并记到书架；重开回到上次的章与段，翻译从该段开始；可移除、文件失效可重新找到。

**Architecture:** 主进程新增 `library`（书库文件夹：定目标、去重、复制）与 `shelfService`（`userData/shelf.json` 记录存取），`ipc/shelf.ts` 编排"对话框 → 解析 → 复制 → 登记"；渲染层新增 `useShelfStore` + 书架页，阅读 store 学会"当前段落 / 恢复位置 / 进度节流写盘"。

**Tech Stack:** TypeScript、Vitest、Pinia、Vue 3；无新依赖。PowerShell 7（Bash 禁用）。

**Input Spec:** `docs/prototype/bet4b-shelf/spec.md`

**约定：** 每个 Task 结束跑 `npm run qa` 全绿再提交；提交信息 `<type>(<scope>): 中文描述`。实现与计划有偏差时以仓库为准，并记进 `.pm-wiki/log.md`。**Task 5 改了主进程与 preload，验收入口 `启动阅读器.cmd` 必须重开才生效。**

**顺序说明：** Task 3 只往通道契约里加东西；`dialog:openBook → dialog:importBook` 的改名连同渲染层的最小接线放在 Task 5，和主进程编排同一个提交完成，不留半截状态。

---

### Task 1: 抽出 `bookIdOf`

**Files:**
- Create: `src/main/services/bookId.ts`、`src/main/services/bookId.test.ts`
- Modify: `src/main/services/bookService.ts`（第 1 行 import、第 61 行）

- [ ] **Step 1: 写失败的测试**

```ts
// src/main/services/bookId.test.ts
import { describe, it, expect } from 'vitest'
import { bookIdOf } from './bookId'

describe('bookIdOf', () => {
  it('同一路径稳定，不同路径不同，是 16 位十六进制', () => {
    expect(bookIdOf('C:/books/a.txt')).toBe(bookIdOf('C:/books/a.txt'))
    expect(bookIdOf('C:/books/a.txt')).not.toBe(bookIdOf('C:/books/b.txt'))
    expect(bookIdOf('C:/books/a.txt')).toMatch(/^[0-9a-f]{16}$/)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

```powershell
npx vitest run src/main/services/bookId.test.ts
```
预期：FAIL，`Failed to resolve import "./bookId"`。

- [ ] **Step 3: 实现**

```ts
// src/main/services/bookId.ts
import { createHash } from 'node:crypto'

/** 书的 id = 文件路径 sha256 前 16 位。bookService 与书架记录共用：同一本书同一个 id */
export function bookIdOf(filePath: string): string {
  return createHash('sha256').update(filePath).digest('hex').slice(0, 16)
}
```

`bookService.ts`：删掉 `import { createHash } from 'node:crypto'`，加 `import { bookIdOf } from './bookId'`；第 61 行 `const id = createHash('sha256').update(filePath).digest('hex').slice(0, 16)` 改成 `const id = bookIdOf(filePath)`。

- [ ] **Step 4: 跑测试确认通过**

```powershell
npx vitest run src/main/services
```
预期：PASS（bookService 的用例照常通过）。

- [ ] **Step 5: `npm run qa` 全绿后提交**

```powershell
git add src/main/services/bookId.ts src/main/services/bookId.test.ts src/main/services/bookService.ts
git commit -m "refactor(book): 抽出 bookIdOf，供书架记录共用"
```

---

### Task 2: 书库文件夹 `library.ts`

**Files:**
- Create: `src/main/services/library.ts`、`src/main/services/library.test.ts`

- [ ] **Step 1: 写失败的测试**

```ts
// src/main/services/library.test.ts
import { describe, it, expect, vi } from 'vitest'
import { join } from 'node:path'
import { LIBRARY_DIR_NAME, createLibrary, type LibraryFs } from './library'

const DOCS = 'C:/Users/me/Documents'
// 书库路径一律用 join 拼：Windows 上 join 产出反斜杠，手写正斜杠会对不上
const DIR = join(DOCS, LIBRARY_DIR_NAME)
const inLib = (name: string): string => join(DIR, name)
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s)

/** 内存文件系统：files 是"磁盘"；unlink 换成间谍，用来断言失败时清了残留 */
function fakeFs(initial: Record<string, Uint8Array>, copyFile?: LibraryFs['copyFile']): { files: Map<string, Uint8Array>; fs: LibraryFs; unlink: ReturnType<typeof vi.fn> } {
  const files = new Map(Object.entries(initial))
  const unlink = vi.fn(async (p: string) => {
    files.delete(p)
  })
  return {
    files,
    unlink,
    fs: {
      mkdir: async () => {},
      copyFile: copyFile ?? (async (s, d) => {
        const b = files.get(s)
        if (!b) throw new Error('ENOENT')
        files.set(d, b)
      }),
      readFile: async (p) => {
        const b = files.get(p)
        if (!b) throw new Error('ENOENT')
        return b
      },
      unlink
    }
  }
}

describe('library', () => {
  it('书库在文档文件夹下的 Bilingual Reader Library', () => {
    const { fs } = fakeFs({})
    expect(createLibrary({ documentsDir: DOCS, fs }).dir).toBe(DIR)
  })

  it('书库里没有同名文件：目标就是原名；复制后源文件不动', async () => {
    const { files, fs } = fakeFs({ 'D:/src/a.txt': bytes('hello') })
    const lib = createLibrary({ documentsDir: DOCS, fs })
    expect(await lib.planTarget('D:/src/a.txt')).toEqual({ destPath: `${inLib('a.txt')}`, reused: false })
    await lib.copy('D:/src/a.txt', `${inLib('a.txt')}`)
    expect(files.get(`${inLib('a.txt')}`)).toEqual(bytes('hello'))
    expect(files.get('D:/src/a.txt')).toEqual(bytes('hello'))
  })

  it('同名且内容相同：直接复用，不复制', async () => {
    const { files, fs } = fakeFs({ 'D:/src/a.txt': bytes('same'), [`${inLib('a.txt')}`]: bytes('same') })
    const lib = createLibrary({ documentsDir: DOCS, fs })
    expect(await lib.planTarget('D:/src/a.txt')).toEqual({ destPath: `${inLib('a.txt')}`, reused: true })
    expect(files.size).toBe(2)
  })

  it('同名但内容不同：依次试 (2)、(3)', async () => {
    const { fs } = fakeFs({
      'D:/src/a.txt': bytes('new'),
      [`${inLib('a.txt')}`]: bytes('old1'),
      [`${inLib('a (2).txt')}`]: bytes('old2')
    })
    const lib = createLibrary({ documentsDir: DOCS, fs })
    expect((await lib.planTarget('D:/src/a.txt')).destPath).toBe(`${inLib('a (3).txt')}`)
  })

  it('用户选的就是书库里的文件：原样复用', async () => {
    const { fs } = fakeFs({ [`${inLib('a.txt')}`]: bytes('x') })
    const lib = createLibrary({ documentsDir: DOCS, fs })
    expect(await lib.planTarget(`${inLib('a.txt')}`)).toEqual({ destPath: `${inLib('a.txt')}`, reused: true })
  })

  it('复制失败：清掉写了一半的文件，抛 FILE_UNREADABLE', async () => {
    const { files, unlink, fs } = fakeFs(
      { 'D:/src/a.txt': bytes('hello') },
      async () => {
        throw new Error('ENOSPC: disk full')
      }
    )
    const lib = createLibrary({ documentsDir: DOCS, fs })
    await expect(lib.copy('D:/src/a.txt', `${inLib('a.txt')}`)).rejects.toMatchObject({
      code: 'FILE_UNREADABLE',
      message: '复制到书库失败：ENOSPC: disk full'
    })
    expect(unlink).toHaveBeenCalledWith(`${inLib('a.txt')}`)
    expect(files.size).toBe(1)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

```powershell
npx vitest run src/main/services/library.test.ts
```
预期：FAIL，`Failed to resolve import "./library"`。

- [ ] **Step 3: 实现**

```ts
// src/main/services/library.ts
import { copyFile, mkdir, readFile, unlink } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { appError } from '@shared/errors'

/** 书库文件夹名（在系统"文档"文件夹下） */
export const LIBRARY_DIR_NAME = 'Bilingual Reader Library'

/** node:fs/promises 里本模块用到的四个方法；测试注入内存实现 */
export interface LibraryFs {
  mkdir: (p: string, options: { recursive: true }) => Promise<unknown>
  copyFile: (src: string, dest: string) => Promise<void>
  readFile: (p: string) => Promise<Uint8Array>
  unlink: (p: string) => Promise<void>
}

export interface Library {
  dir: string
  /**
   * 确保书库文件夹存在，算出 src 在书库里的目标路径。
   * 书库里已有同名文件：内容相同 → reused（不复制）；内容不同 → 试 "名字 (2).ext"、"(3)"……
   */
  planTarget(srcPath: string): Promise<{ destPath: string; reused: boolean }>
  /** 复制；失败时清掉写了一半的文件再抛 FILE_UNREADABLE */
  copy(srcPath: string, destPath: string): Promise<void>
}

const nodeFs: LibraryFs = { mkdir, copyFile, readFile, unlink }

/** 第 k 个候选名：k=1 是原名，之后是 "名字 (k).ext" */
const candidate = (dir: string, srcPath: string, k: number): string => {
  const ext = extname(srcPath)
  const base = basename(srcPath, ext)
  return join(dir, k === 1 ? `${base}${ext}` : `${base} (${k})${ext}`)
}

/** Windows 路径不分大小写；统一分隔符后再比 */
const samePath = (a: string, b: string): boolean =>
  resolve(a).toLowerCase() === resolve(b).toLowerCase()

export function createLibrary(deps: { documentsDir: string; fs?: LibraryFs }): Library {
  const fs = deps.fs ?? nodeFs
  const dir = join(deps.documentsDir, LIBRARY_DIR_NAME)

  async function planTarget(srcPath: string): Promise<{ destPath: string; reused: boolean }> {
    await fs.mkdir(dir, { recursive: true })
    for (let k = 1; ; k++) {
      const dest = candidate(dir, srcPath, k)
      if (samePath(dest, srcPath)) return { destPath: dest, reused: true }
      let existing: Uint8Array | null = null
      try {
        existing = await fs.readFile(dest)
      } catch {
        existing = null
      }
      if (!existing) return { destPath: dest, reused: false }
      const src = await fs.readFile(srcPath)
      if (Buffer.from(existing).equals(Buffer.from(src))) return { destPath: dest, reused: true }
    }
  }

  async function copy(srcPath: string, destPath: string): Promise<void> {
    try {
      await fs.copyFile(srcPath, destPath)
    } catch (e) {
      try {
        await fs.unlink(destPath)
      } catch {
        // 什么都没写出来，无需清理
      }
      throw appError(
        'FILE_UNREADABLE',
        `复制到书库失败：${e instanceof Error ? e.message : String(e)}`
      )
    }
  }

  return { dir, planTarget, copy }
}
```

- [ ] **Step 4: 跑测试确认通过**

```powershell
npx vitest run src/main/services/library.test.ts
```
预期：6 个 PASS。

- [ ] **Step 5: `npm run qa` 全绿后提交**

```powershell
git add src/main/services/library.ts src/main/services/library.test.ts
git commit -m "feat(library): 书库文件夹——定目标、同名去重、复制与失败清理"
```

---

### Task 3: 类型与通道（只增）

**Files:**
- Modify: `src/shared/types.ts`、`src/shared/ipc-contract.ts`、`src/preload/index.ts`

纯类型 + 转发改动没有运行时红灯；验证是 `npm run typecheck` 通过，且 `src/shared/ipc-contract.test.ts` 的"通道名互不重复"照常通过。这一步**不动** `dialog:openBook` 与 `book.open`。

- [ ] **Step 1: 加类型（`src/shared/types.ts`，`AppError` 之前）**

```ts
export interface ReadingProgress {
  chapterIndex: number
  paragraphIndex: number
  /** 存进度时的章名，给书架显示 */
  chapterTitle: string
}
/** shelf.json 里落盘的一条记录 */
export interface ShelfRecord {
  id: string
  filePath: string
  title: string
  format: BookFormat
  chapterCount: number
  addedAt: number
  lastOpenedAt: number
  progress: ReadingProgress | null
}
/** 给渲染层的书架条目：不含 filePath */
export interface ShelfEntry extends Omit<ShelfRecord, 'filePath'> {
  /** 主进程 list 时现算，不落盘 */
  exists: boolean
}
/** dialog:importBook 的出参；added=false 表示这本书本来就在书架，progress 是它上次读到的位置 */
export interface BookOpenResult {
  meta: BookMeta
  added: boolean
  progress: ReadingProgress | null
}
/** shelf:info 的出参 */
export interface ShelfInfo {
  libraryDir: string
}
```

- [ ] **Step 2: 加通道与契约（`src/shared/ipc-contract.ts`）**

顶部 import 的类型列表加 `BookOpenResult`、`ReadingProgress`、`ShelfEntry`、`ShelfInfo`。

`IPC` 对象里，`SHELL_OPEN_USERDATA` 那行补逗号，其后加：

```ts
  SHELF_LIST: 'shelf:list',
  SHELF_INFO: 'shelf:info',
  SHELF_OPEN: 'shelf:open',
  SHELF_RELOCATE: 'shelf:relocate',
  SHELF_REMOVE: 'shelf:remove',
  SHELF_SAVE_PROGRESS: 'shelf:saveProgress',
  SHELL_OPEN_LIBRARY: 'shell:openLibrary'
```

`ChapterRequest` 之后加：

```ts
export interface ShelfIdRequest {
  bookId: string
}
export interface SaveProgressRequest extends ShelfIdRequest {
  progress: ReadingProgress
}
```

`AppApi` 的 `cache` 与 `shell` 之间加 `shelf`，`shell` 里加 `openLibrary`：

```ts
  shelf: {
    list: () => Promise<Result<ShelfEntry[]>>
    info: () => Promise<Result<ShelfInfo>>
    open: (req: ShelfIdRequest) => Promise<Result<BookMeta>>
    relocate: (req: ShelfIdRequest) => Promise<Result<ShelfEntry | null>>
    remove: (req: ShelfIdRequest) => Promise<Result<ShelfEntry[]>>
    saveProgress: (req: SaveProgressRequest) => Promise<Result<void>>
  }
  shell: {
    openUserData: () => Promise<Result<void>>
    openLibrary: () => Promise<Result<void>>
  }
```

- [ ] **Step 3: preload 转发（`src/preload/index.ts`）**

`cache` 与 `shell` 之间加 `shelf`，`shell` 里加一行：

```ts
  shelf: {
    list: () => ipcRenderer.invoke(IPC.SHELF_LIST),
    info: () => ipcRenderer.invoke(IPC.SHELF_INFO),
    open: (req) => ipcRenderer.invoke(IPC.SHELF_OPEN, req),
    relocate: (req) => ipcRenderer.invoke(IPC.SHELF_RELOCATE, req),
    remove: (req) => ipcRenderer.invoke(IPC.SHELF_REMOVE, req),
    saveProgress: (req) => ipcRenderer.invoke(IPC.SHELF_SAVE_PROGRESS, req)
  },
```

```ts
    openLibrary: () => ipcRenderer.invoke(IPC.SHELL_OPEN_LIBRARY)
```

- [ ] **Step 4: `npm run qa` 全绿后提交**

```powershell
git add src/shared/types.ts src/shared/ipc-contract.ts src/preload/index.ts
git commit -m "feat(contract): 书架类型、请求与 IPC 通道（只增，未接线）"
```

---

### Task 4: `shelfService.ts`

**Files:**
- Create: `src/main/services/shelfService.ts`、`src/main/services/shelfService.test.ts`

- [ ] **Step 1: 写失败的测试**

```ts
// src/main/services/shelfService.test.ts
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
    writeFileSync(shelfPath, JSON.stringify({ version: 1, books: [record({ progress: { chapterIndex: -1 } })] }), 'utf8')
    expect(make().list()).toEqual([expect.objectContaining({ id: 'a', progress: null })])
  })

  it('touch 新书：加入并落盘，返回 true；条目带 exists 且不含 filePath', () => {
    const shelf = make({ exists: (p) => p.endsWith('.epub') })
    const meta = metaOf('C:/lib/a.epub')
    expect(shelf.touch(meta, 'C:/lib/a.epub')).toBe(true)
    expect(shelf.list()).toEqual([
      { id: meta.id, title: 'Book', format: 'epub', chapterCount: 3, addedAt: 1000, lastOpenedAt: 1000, progress: null, exists: true }
    ])
    expect(onDisk()).toEqual({
      version: 1,
      books: [
        { id: meta.id, filePath: 'C:/lib/a.epub', title: 'Book', format: 'epub', chapterCount: 3, addedAt: 1000, lastOpenedAt: 1000, progress: null }
      ]
    })
  })

  it('touch 已有的书：更新书名 / 章数 / lastOpenedAt，进度保留，返回 false', () => {
    const meta = metaOf('C:/lib/a.epub')
    make().touch(meta, 'C:/lib/a.epub')
    make().saveProgress(meta.id, progress)
    const later = make({ now: () => 5000 })
    expect(later.touch(metaOf('C:/lib/a.epub', { title: 'New', chapterCount: 5 }), 'C:/lib/a.epub')).toBe(false)
    expect(later.list()).toEqual([expect.objectContaining({ title: 'New', chapterCount: 5, lastOpenedAt: 5000, progress })])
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
    expect(make().list().map((e) => e.title)).toEqual(['B'])
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

```powershell
npx vitest run src/main/services/shelfService.test.ts
```
预期：FAIL，`Failed to resolve import "./shelfService"`。

- [ ] **Step 3: 实现**

```ts
// src/main/services/shelfService.ts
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
  return { chapterIndex: p.chapterIndex, paragraphIndex: p.paragraphIndex, chapterTitle: p.chapterTitle }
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
  let records = load()

  function load(): ShelfRecord[] {
    try {
      const raw = JSON.parse(readFileSync(shelfPath, 'utf8')) as { books?: unknown }
      if (!Array.isArray(raw.books)) return []
      return raw.books.map(recordOf).filter((r): r is ShelfRecord => r !== null)
    } catch {
      return []
    }
  }
  function save(): void {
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
  const indexOf = (bookId: string): number => records.findIndex((r) => r.id === bookId)

  function list(): ShelfEntry[] {
    return [...records].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt).map(entryOf)
  }

  function pathOf(bookId: string): string | undefined {
    return records.find((r) => r.id === bookId)?.filePath
  }

  function touch(meta: BookMeta, filePath: string): boolean {
    const i = indexOf(meta.id)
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
      save()
      return true
    }
    records[i] = {
      ...records[i],
      title: meta.title,
      format: meta.format,
      chapterCount: meta.chapterCount,
      lastOpenedAt: at
    }
    save()
    return false
  }

  function saveProgress(bookId: string, progress: ReadingProgress): void {
    const i = indexOf(bookId)
    if (i === -1) return
    records[i] = { ...records[i], progress: { ...progress } }
    save()
  }

  function updatePath(oldId: string, newId: string, newPath: string): void {
    const i = indexOf(oldId)
    if (i === -1) return
    const old = records[i]
    const j = indexOf(newId)
    if (j !== -1 && j !== i) {
      records[j] = { ...records[j], progress: old.progress ?? records[j].progress }
      records.splice(i, 1)
    } else {
      records[i] = { ...old, id: newId, filePath: newPath }
    }
    save()
  }

  function remove(bookId: string): ShelfEntry[] {
    records = records.filter((r) => r.id !== bookId)
    save()
    return list()
  }

  return { list, pathOf, touch, saveProgress, updatePath, remove }
}
```

- [ ] **Step 4: 跑测试确认通过**

```powershell
npx vitest run src/main/services/shelfService.test.ts
```
预期：11 个 PASS。

- [ ] **Step 5: `npm run qa` 全绿后提交**

```powershell
git add src/main/services/shelfService.ts src/main/services/shelfService.test.ts
git commit -m "feat(shelf): 书架记录存取——损坏当空、进度只改一条、重定位保留进度"
```

---

### Task 5: 主进程编排 `ipc/shelf.ts` + 全链路接线

**Files:**
- Create: `src/main/ipc/shelf.ts`、`src/main/ipc/shelf.test.ts`
- Modify: `src/main/ipc/book.ts`、`src/main/index.ts`、`src/main/services/bookService.ts`、`src/main/services/bookService.test.ts`
- Modify: `src/shared/ipc-contract.ts`、`src/preload/index.ts`、`src/renderer/src/api/index.ts`
- Modify: `src/renderer/src/stores/useReaderStore.ts`、`src/renderer/src/stores/useReaderStore.test.ts`（只改打开书那几行与 mock）

这一步把 `dialog:openBook` 换成 `dialog:importBook`，对话框从 `bookService` 挪到 `ipc/shelf.ts`。

- [ ] **Step 1: 写失败的测试**

```ts
// src/main/ipc/shelf.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ipcMain, shell } from 'electron'
import type { Result } from '@shared/types'
import { appError } from '@shared/errors'
import { IPC } from '@shared/ipc-contract'
import { bookIdOf } from '../services/bookId'
import { registerShelfHandlers, type ShelfHandlersDeps } from './shelf'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() }, shell: { openPath: vi.fn() } }))

type Listener = (e: unknown, ...args: unknown[]) => Promise<Result<unknown>>
const call = async (channel: string, ...args: unknown[]): Promise<Result<unknown>> => {
  const hit = vi.mocked(ipcMain.handle).mock.calls.find((c) => c[0] === channel)
  if (!hit) throw new Error(`没有注册 ${channel}`)
  return (hit[1] as unknown as Listener)({}, ...args)
}

const DIR = 'C:/Users/me/Documents/Bilingual Reader Library'
const SRC = 'C:/dl/a.txt'
const DEST = `${inLib('a.txt')}`
const meta = { id: bookIdOf(DEST), title: 'a', format: 'txt' as const, chapterCount: 2, chapters: [] }
const progress = { chapterIndex: 1, paragraphIndex: 0, chapterTitle: 'Ch2' }
const entry = { ...meta, addedAt: 1, lastOpenedAt: 2, progress, exists: true }

const deps = {
  books: { openFile: vi.fn() },
  library: { dir: DIR, planTarget: vi.fn(), copy: vi.fn() },
  shelf: {
    list: vi.fn(),
    pathOf: vi.fn(),
    touch: vi.fn(),
    saveProgress: vi.fn(),
    updatePath: vi.fn(),
    remove: vi.fn()
  },
  pickFile: vi.fn()
}

beforeEach(() => {
  vi.clearAllMocks()
  registerShelfHandlers(deps as unknown as ShelfHandlersDeps)
  deps.pickFile.mockResolvedValue(SRC)
  deps.books.openFile.mockImplementation(async (p: string) => ({ ...meta, id: bookIdOf(p) }))
  deps.library.planTarget.mockResolvedValue({ destPath: DEST, reused: false })
  deps.library.copy.mockResolvedValue(undefined)
  deps.shelf.list.mockReturnValue([])
  deps.shelf.touch.mockReturnValue(true)
})

describe('导入 dialog:importBook', () => {
  it('取消 → null，什么都不做', async () => {
    deps.pickFile.mockResolvedValue(undefined)
    expect(await call(IPC.DIALOG_IMPORT_BOOK)).toEqual({ ok: true, value: null })
    expect(deps.books.openFile).not.toHaveBeenCalled()
  })

  it('新书：解析源文件 → 定目标 → 复制 → 以书库路径打开 → 登记', async () => {
    expect(await call(IPC.DIALOG_IMPORT_BOOK)).toEqual({
      ok: true,
      value: { meta, added: true, progress: null }
    })
    expect(deps.books.openFile.mock.calls.map((c) => c[0])).toEqual([SRC, DEST])
    expect(deps.library.planTarget).toHaveBeenCalledWith(SRC)
    expect(deps.library.copy).toHaveBeenCalledWith(SRC, DEST)
    expect(deps.shelf.touch).toHaveBeenCalledWith(meta, DEST)
  })

  it('书库里已有同一份：不复制', async () => {
    deps.library.planTarget.mockResolvedValue({ destPath: DEST, reused: true })
    await call(IPC.DIALOG_IMPORT_BOOK)
    expect(deps.library.copy).not.toHaveBeenCalled()
    expect(deps.shelf.touch).toHaveBeenCalled()
  })

  it('已在书架：added=false，并带回它的进度', async () => {
    deps.shelf.touch.mockReturnValue(false)
    deps.shelf.list.mockReturnValue([entry])
    expect(await call(IPC.DIALOG_IMPORT_BOOK)).toEqual({
      ok: true,
      value: { meta, added: false, progress }
    })
  })

  it('源文件解析失败：不定目标、不复制、不登记', async () => {
    deps.books.openFile.mockRejectedValueOnce(appError('FILE_UNREADABLE', '坏文件'))
    expect(await call(IPC.DIALOG_IMPORT_BOOK)).toEqual({
      ok: false,
      error: { code: 'FILE_UNREADABLE', message: '坏文件', retryable: false }
    })
    expect(deps.library.planTarget).not.toHaveBeenCalled()
    expect(deps.shelf.touch).not.toHaveBeenCalled()
  })

  it('复制失败：不以书库路径打开、不登记', async () => {
    deps.library.copy.mockRejectedValueOnce(appError('FILE_UNREADABLE', '复制到书库失败：x'))
    expect(await call(IPC.DIALOG_IMPORT_BOOK)).toMatchObject({ ok: false })
    expect(deps.books.openFile).toHaveBeenCalledTimes(1)
    expect(deps.shelf.touch).not.toHaveBeenCalled()
  })
})

describe('shelf:*', () => {
  it('list / info', async () => {
    deps.shelf.list.mockReturnValue([entry])
    expect(await call(IPC.SHELF_LIST)).toEqual({ ok: true, value: [entry] })
    expect(await call(IPC.SHELF_INFO)).toEqual({ ok: true, value: { libraryDir: DIR } })
  })

  it('open：路径由主进程从书架取，成功后 touch', async () => {
    deps.shelf.pathOf.mockReturnValue(DEST)
    expect(await call(IPC.SHELF_OPEN, { bookId: meta.id })).toEqual({ ok: true, value: meta })
    expect(deps.books.openFile).toHaveBeenCalledWith(DEST)
    expect(deps.shelf.touch).toHaveBeenCalledWith(meta, DEST)
  })

  it('open：不在书架 → FILE_NOT_FOUND，不去读盘', async () => {
    deps.shelf.pathOf.mockReturnValue(undefined)
    expect(await call(IPC.SHELF_OPEN, { bookId: 'nope' })).toMatchObject({
      ok: false,
      error: { code: 'FILE_NOT_FOUND', message: '这本书不在书架里' }
    })
    expect(deps.books.openFile).not.toHaveBeenCalled()
  })

  it('relocate：取消 → null，书架不动', async () => {
    deps.shelf.pathOf.mockReturnValue(DEST)
    deps.pickFile.mockResolvedValue(undefined)
    expect(await call(IPC.SHELF_RELOCATE, { bookId: 'old' })).toEqual({ ok: true, value: null })
    expect(deps.shelf.updatePath).not.toHaveBeenCalled()
  })

  it('relocate：成功 → 进书库、updatePath、touch、返回带进度的条目', async () => {
    deps.shelf.pathOf.mockReturnValue(DEST)
    deps.shelf.list.mockReturnValue([entry])
    expect(await call(IPC.SHELF_RELOCATE, { bookId: 'old' })).toEqual({ ok: true, value: entry })
    expect(deps.library.copy).toHaveBeenCalledWith(SRC, DEST)
    expect(deps.shelf.updatePath).toHaveBeenCalledWith('old', meta.id, DEST)
    expect(deps.shelf.touch).toHaveBeenCalledWith(meta, DEST)
  })

  it('relocate：选了坏文件 → 错误原样返回，书架不动', async () => {
    deps.shelf.pathOf.mockReturnValue(DEST)
    deps.books.openFile.mockRejectedValueOnce(appError('FILE_EMPTY', '文件里没有可读的段落'))
    expect(await call(IPC.SHELF_RELOCATE, { bookId: 'old' })).toMatchObject({ ok: false })
    expect(deps.shelf.updatePath).not.toHaveBeenCalled()
  })

  it('remove', async () => {
    deps.shelf.remove.mockReturnValue([entry])
    expect(await call(IPC.SHELF_REMOVE, { bookId: 'x' })).toEqual({ ok: true, value: [entry] })
    expect(deps.shelf.remove).toHaveBeenCalledWith('x')
  })

  it('saveProgress：合法就存，形状不对直接忽略', async () => {
    expect(await call(IPC.SHELF_SAVE_PROGRESS, { bookId: 'b1', progress })).toEqual({ ok: true, value: undefined })
    expect(deps.shelf.saveProgress).toHaveBeenCalledWith('b1', progress)
    expect(await call(IPC.SHELF_SAVE_PROGRESS, { bookId: 'b1', progress: { chapterIndex: -1, paragraphIndex: 0, chapterTitle: '' } })).toEqual({ ok: true, value: undefined })
    expect(await call(IPC.SHELF_SAVE_PROGRESS, { bookId: 'b1' })).toEqual({ ok: true, value: undefined })
    expect(deps.shelf.saveProgress).toHaveBeenCalledTimes(1)
  })

  it('shell:openLibrary → 打开书库文件夹', async () => {
    vi.mocked(shell.openPath).mockResolvedValue('')
    await call(IPC.SHELL_OPEN_LIBRARY)
    expect(shell.openPath).toHaveBeenCalledWith(DIR)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

```powershell
npx vitest run src/main/ipc/shelf.test.ts
```
预期：FAIL，`Failed to resolve import "./shelf"`。

- [ ] **Step 3: 实现 `ipc/shelf.ts`**

```ts
// src/main/ipc/shelf.ts
import { ipcMain, shell } from 'electron'
import { appError } from '@shared/errors'
import { IPC, type SaveProgressRequest, type ShelfIdRequest } from '@shared/ipc-contract'
import type { BookMeta, ShelfEntry } from '@shared/types'
import type { BookService } from '../services/bookService'
import type { Library } from '../services/library'
import type { ShelfService } from '../services/shelfService'
import { wrap } from './wrap'

export interface ShelfHandlersDeps {
  books: Pick<BookService, 'openFile'>
  library: Library
  shelf: ShelfService
  /** 返回用户选中的文件路径；取消返回 undefined。由 index.ts 注入系统对话框 */
  pickFile: () => Promise<string | undefined>
}

/** 把一本书弄进书库：解析源文件 → 定目标 → 需要才复制 → 以书库路径打开。坏文件在第一步就被拒，不会进书库 */
async function bringIntoLibrary(
  deps: ShelfHandlersDeps,
  src: string
): Promise<{ destPath: string; meta: BookMeta }> {
  await deps.books.openFile(src)
  const { destPath, reused } = await deps.library.planTarget(src)
  if (!reused) await deps.library.copy(src, destPath)
  const meta = await deps.books.openFile(destPath)
  return { destPath, meta }
}

const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0

export function registerShelfHandlers(deps: ShelfHandlersDeps): void {
  ipcMain.handle(IPC.DIALOG_IMPORT_BOOK, () =>
    wrap(async () => {
      const src = await deps.pickFile()
      if (!src) return null
      const { destPath, meta } = await bringIntoLibrary(deps, src)
      const added = deps.shelf.touch(meta, destPath)
      const progress = deps.shelf.list().find((e) => e.id === meta.id)?.progress ?? null
      return { meta, added, progress }
    })
  )

  ipcMain.handle(IPC.SHELF_LIST, () => wrap(() => deps.shelf.list()))
  ipcMain.handle(IPC.SHELF_INFO, () => wrap(() => ({ libraryDir: deps.library.dir })))

  ipcMain.handle(IPC.SHELF_OPEN, (_e, req: ShelfIdRequest) =>
    wrap(async () => {
      const filePath = deps.shelf.pathOf(req.bookId)
      if (!filePath) throw appError('FILE_NOT_FOUND', '这本书不在书架里')
      const meta = await deps.books.openFile(filePath)
      deps.shelf.touch(meta, filePath)
      return meta
    })
  )

  ipcMain.handle(IPC.SHELF_RELOCATE, (_e, req: ShelfIdRequest) =>
    wrap(async (): Promise<ShelfEntry | null> => {
      if (!deps.shelf.pathOf(req.bookId)) throw appError('FILE_NOT_FOUND', '这本书不在书架里')
      const src = await deps.pickFile()
      if (!src) return null
      const { destPath, meta } = await bringIntoLibrary(deps, src)
      deps.shelf.updatePath(req.bookId, meta.id, destPath)
      deps.shelf.touch(meta, destPath)
      return deps.shelf.list().find((e) => e.id === meta.id) ?? null
    })
  )

  ipcMain.handle(IPC.SHELF_REMOVE, (_e, req: ShelfIdRequest) => wrap(() => deps.shelf.remove(req.bookId)))

  ipcMain.handle(IPC.SHELF_SAVE_PROGRESS, (_e, req: SaveProgressRequest) =>
    wrap(() => {
      const p = req?.progress
      if (
        typeof req?.bookId !== 'string' ||
        !p ||
        !count(p.chapterIndex) ||
        !count(p.paragraphIndex) ||
        typeof p.chapterTitle !== 'string'
      )
        return
      deps.shelf.saveProgress(req.bookId, {
        chapterIndex: p.chapterIndex,
        paragraphIndex: p.paragraphIndex,
        chapterTitle: p.chapterTitle
      })
    })
  )

  ipcMain.handle(IPC.SHELL_OPEN_LIBRARY, () => wrap(() => shell.openPath(deps.library.dir)))
}
```

- [ ] **Step 4: 主进程其余改动**

`ipc/book.ts` 整个文件改成只留取章（对话框不再归它管）：

```ts
import { ipcMain } from 'electron'
import { IPC, type ChapterRequest } from '@shared/ipc-contract'
import type { BookService } from '../services/bookService'
import { wrap } from './wrap'

export function registerBookHandlers(books: Pick<BookService, 'getChapter'>): void {
  ipcMain.handle(IPC.BOOK_GET_CHAPTER, (_e, req: ChapterRequest) =>
    wrap(() => books.getChapter(req.bookId, req.chapterIndex))
  )
}
```

`bookService.ts`：`BookServiceDeps` 删掉 `pickFile`（只剩 `readBytes?`）；`BookService` 接口删掉 `openByDialog`；函数体删掉 `openByDialog`（第 80–83 行）与 `return` 里的 `openByDialog`。文件头注释改成"书只放在主进程内存；打开书的入口在 ipc/shelf.ts"。

`bookService.test.ts`：`makeService` 里删掉 `pickFile: async () => undefined,`；删掉用例 `openByDialog：取消返回 null，选中则打开`（第 65–72 行）。

`src/shared/ipc-contract.ts`：`IPC` 里 `DIALOG_OPEN_BOOK: 'dialog:openBook'` 改成 `DIALOG_IMPORT_BOOK: 'dialog:importBook'`；`AppApi.book` 的 `open: () => Promise<Result<BookMeta | null>>` 改成 `import: () => Promise<Result<BookOpenResult | null>>`。

`src/preload/index.ts`：`book` 里 `open: () => ipcRenderer.invoke(IPC.DIALOG_OPEN_BOOK)` 改成 `import: () => ipcRenderer.invoke(IPC.DIALOG_IMPORT_BOOK)`。

`src/main/index.ts`：import 列表加 `createLibrary`、`createShelfService`、`registerShelfHandlers`；`whenReady` 里从 `const books = createBookService({` 到 `registerBookHandlers(books)` 那一段（第 73–88 行）整体换成：

```ts
  const pickBookFile = async (): Promise<string | undefined> => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return undefined
    const picked = await dialog.showOpenDialog(win, {
      title: '导入书籍',
      defaultPath: lastDirOf(loadSettings(userData, secrets)),
      properties: ['openFile'],
      filters: [{ name: '书籍', extensions: ['txt', 'md', 'epub'] }]
    })
    const file = picked.canceled ? undefined : picked.filePaths[0]
    if (file) rememberLastDir(userData, file)
    return file
  }
  const books = createBookService({})
  const library = createLibrary({ documentsDir: app.getPath('documents') })
  const shelf = createShelfService({ shelfPath: join(userData, 'shelf.json') })
  registerBookHandlers(books)
  registerShelfHandlers({ books, library, shelf, pickFile: pickBookFile })
```

- [ ] **Step 5: 渲染层最小接线**

`src/renderer/src/api/index.ts`：`bookApi` 改成（类型 import 里 `BookOpenResult` 替换 `BookMeta`，另加 `ReadingProgress`、`ShelfEntry`、`ShelfInfo`），并加 `shelfApi`、`shellApi.openLibrary`：

```ts
export const bookApi = {
  importBook: (): Promise<BookOpenResult | null> => unwrap(window.api.book.import()),
  getChapter: (req: ChapterRequest): Promise<Chapter> => unwrap(window.api.book.getChapter(req))
}

export const shelfApi = {
  list: (): Promise<ShelfEntry[]> => unwrap(window.api.shelf.list()),
  info: (): Promise<ShelfInfo> => unwrap(window.api.shelf.info()),
  open: (bookId: string): Promise<BookMeta> => unwrap(window.api.shelf.open({ bookId })),
  relocate: (bookId: string): Promise<ShelfEntry | null> =>
    unwrap(window.api.shelf.relocate({ bookId })),
  remove: (bookId: string): Promise<ShelfEntry[]> => unwrap(window.api.shelf.remove({ bookId })),
  saveProgress: (bookId: string, progress: ReadingProgress): Promise<void> =>
    unwrap(window.api.shelf.saveProgress({ bookId, progress }))
}
```

（`BookMeta` 仍要留在类型 import 里。）

```ts
export const shellApi = {
  openUserData: (): Promise<void> => unwrap(window.api.shell.openUserData()),
  openLibrary: (): Promise<void> => unwrap(window.api.shell.openLibrary())
}
```

`useReaderStore.ts` 的 `openBook` 里，`const meta = await bookApi.open()` 一行换成：

```ts
    const result = await bookApi.importBook()
    if (!result) return
    const meta = result.meta
```

`useReaderStore.test.ts`：mock 里 `bookApi: { open: vi.fn(), getChapter: vi.fn() }` 改成 `bookApi: { importBook: vi.fn(), getChapter: vi.fn() }`；`beforeEach` 里 `vi.mocked(bookApi.open).mockResolvedValue(meta)` 改成 `vi.mocked(bookApi.importBook).mockResolvedValue({ meta, added: true, progress: null })`；其余三处 `bookApi.open` 按同样方式包成 `{ meta: …, added: true, progress: null }`（前言用例、取消用例传 `null`、换书用例 `{ ...meta, id: 'b2' }`）。

- [ ] **Step 6: 跑测试**

```powershell
npx vitest run src/main src/renderer/src/stores/useReaderStore.test.ts
```
预期：全部 PASS（shelf 15 个；bookService 少 1 个）。

- [ ] **Step 7: `npm run qa` 全绿后提交**

```powershell
git add src
git commit -m "feat(shelf): 导入流程编排——解析、复制进书库、登记；dialog:openBook 改为 dialog:importBook"
```

---

### Task 6: 两个纯函数

**Files:**
- Create: `src/shared/core/readingPosition.ts`、`src/shared/core/readingPosition.test.ts`
- Create: `src/renderer/src/features/shelf/relativeTime.ts`、`src/renderer/src/features/shelf/relativeTime.test.ts`

- [ ] **Step 1: 写失败的测试**

```ts
// src/shared/core/readingPosition.test.ts
import { describe, it, expect } from 'vitest'
import { topVisible } from './readingPosition'

describe('topVisible', () => {
  it('返回第一个还没完全滚出顶部的段', () => {
    expect(topVisible([-120, -60, 40, 200])).toBe(2)
  })
  it('第一段只露出一点也算它在顶部', () => {
    expect(topVisible([5, 180, 360])).toBe(0)
  })
  it('底边正好贴着顶部 = 已经滚出去', () => {
    expect(topVisible([0, 160])).toBe(1)
  })
  it('都滚出去了（底部回弹区）→ 最后一段', () => {
    expect(topVisible([-300, -140])).toBe(1)
  })
  it('空 → 0', () => {
    expect(topVisible([])).toBe(0)
  })
})
```

```ts
// src/renderer/src/features/shelf/relativeTime.test.ts
import { describe, it, expect } from 'vitest'
import { relativeTime } from './relativeTime'

const NOW = Date.UTC(2026, 10, 28, 12) // 2026-11-28 12:00
const MIN = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000

describe('relativeTime', () => {
  it.each([
    [0, '刚刚'],
    [59 * MIN, '59 分钟前'],
    [1 * HOUR, '1 小时前'],
    [23 * HOUR, '23 小时前'],
    [1 * DAY, '昨天'],
    [2 * DAY, '2 天前'],
    [29 * DAY, '29 天前'],
    [NOW - Date.UTC(2026, 10, 1), '11月1日'],
    [NOW - Date.UTC(2025, 4, 1), '2025年5月1日']
  ])('%i 毫秒前 → %s', (ago, text) => {
    expect(relativeTime(NOW - ago, NOW)).toBe(text)
  })
  it('未来时间（时钟不准）当作刚刚', () => {
    expect(relativeTime(NOW + 5 * MIN, NOW)).toBe('刚刚')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

```powershell
npx vitest run src/shared/core/readingPosition.test.ts src/renderer/src/features/shelf
```
预期：FAIL，两个 `Failed to resolve import`。

- [ ] **Step 3: 实现**

```ts
// src/shared/core/readingPosition.ts
/**
 * 当前段落 = 第一个还没完全滚出滚动容器顶部的段。
 * @param edges edges[i] = 第 i 段底边相对容器顶边的偏移（已滚出去的是负数或 0）
 * @returns 段号；都滚出去了（底部回弹区）返回最后一段；空数组返回 0
 */
export function topVisible(edges: number[]): number {
  if (!edges.length) return 0
  const i = edges.findIndex((e) => e > 0)
  return i === -1 ? edges.length - 1 : i
}
```

```ts
// src/renderer/src/features/shelf/relativeTime.ts
const MIN = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000

/** 书架上的"上次阅读"：最近的给相对时间，久远的给日期 */
export function relativeTime(ts: number, now: number): string {
  const diff = Math.max(0, now - ts)
  if (diff < MIN) return '刚刚'
  if (diff < HOUR) return `${Math.floor(diff / MIN)} 分钟前`
  if (diff < DAY) return `${Math.floor(diff / HOUR)} 小时前`
  if (diff < 2 * DAY) return '昨天'
  if (diff < 30 * DAY) return `${Math.floor(diff / DAY)} 天前`
  const d = new Date(ts)
  const md = `${d.getMonth() + 1}月${d.getDate()}日`
  return d.getFullYear() === new Date(now).getFullYear() ? md : `${d.getFullYear()}年${md}`
}
```

- [ ] **Step 4: 跑测试确认通过**

```powershell
npx vitest run src/shared/core/readingPosition.test.ts src/renderer/src/features/shelf
```
预期：15 个 PASS。

- [ ] **Step 5: `npm run qa` 全绿后提交**

```powershell
git add src/shared/core/readingPosition.ts src/shared/core/readingPosition.test.ts src/renderer/src/features/shelf
git commit -m "feat(reader): 顶部段落判定与相对时间两个纯函数"
```

---

### Task 7: 阅读 store——当前段落、恢复位置、进度写盘

**Files:**
- Modify: `src/renderer/src/stores/useReaderStore.ts`
- Modify: `src/renderer/src/stores/useReaderStore.test.ts`

- [ ] **Step 1: 先让旧测试适配新名字，再加失败的新测试**

`useReaderStore.test.ts`：

1. mock 加两行、`beforeEach` 末尾加一行：

```ts
  shelfApi: { list: vi.fn(), info: vi.fn(), open: vi.fn(), relocate: vi.fn(), remove: vi.fn(), saveProgress: vi.fn() }
```

```ts
    vi.mocked(shelfApi.saveProgress).mockResolvedValue()
```

顶部 import 改成 `import { bookApi, translateApi, settingsApi, shelfApi } from '@renderer/api'`，类型 import 加 `ReadingProgress`、`ShelfEntry`。

2. `openBook` 改名 `importBook`：文件里所有 `s.openBook()` 与用例标题里的 `openBook` 全部换成 `importBook`（查找替换，替换完 `Select-String -Path src\renderer\src\stores\useReaderStore.test.ts -Pattern 'openBook'` 应无输出）。

3. 在 `describe` 的最后一个用例之后追加：

```ts
  const entryOf = (progress: ReadingProgress | null): ShelfEntry => ({
    id: 'b1',
    title: 'Book',
    format: 'txt',
    chapterCount: 2,
    addedAt: 1,
    lastOpenedAt: 2,
    progress,
    exists: true
  })

  it('从书架打开：回到存下的章与段，翻译从该段开始', async () => {
    vi.mocked(settingsApi.status).mockResolvedValue({ ...configured, concurrency: 1 })
    const started: string[] = []
    vi.mocked(translateApi.paragraph).mockImplementation(async (req) => {
      started.push(req.text)
      return { translation: `译 ${req.text}`, notes: [], model: 'm', promptVersion: 3, cached: false }
    })
    vi.mocked(shelfApi.open).mockResolvedValue(meta)
    const s = useReaderStore()
    await s.openFromShelf(entryOf({ chapterIndex: 0, paragraphIndex: 2, chapterTitle: 'Ch1' }))
    expect(s.book?.id).toBe('b1')
    expect(s.scrollTarget).toEqual({ para: 2 })
    expect(shelfApi.saveProgress).toHaveBeenLastCalledWith('b1', {
      chapterIndex: 0,
      paragraphIndex: 2,
      chapterTitle: 'Ch1'
    })
    s.clearScrollTarget()
    expect(s.scrollTarget).toBeNull()
    await vi.waitFor(() => expect(s.done).toBe(3))
    // 并发 1：先第 2 段，再从头补
    expect(started).toEqual(['p2', 'p0', 'p1'])
  })

  it('进度在别的章就加载那一章；在「前言」也照回', async () => {
    vi.mocked(shelfApi.open).mockResolvedValue({
      ...meta,
      format: 'epub',
      chapterCount: 3,
      chapters: [
        { index: 0, title: '前言', paragraphCount: 2, kind: 'front' as const },
        { index: 1, title: 'Ch1', paragraphCount: 3 },
        { index: 2, title: 'Ch2', paragraphCount: 1 }
      ]
    })
    vi.mocked(bookApi.getChapter).mockImplementation(async (req) =>
      req.chapterIndex === 1 ? ch1 : { ...ch2, index: req.chapterIndex, title: req.chapterIndex === 2 ? 'Ch2' : '前言' }
    )
    const s = useReaderStore()
    await s.openFromShelf(entryOf({ chapterIndex: 2, paragraphIndex: 0, chapterTitle: 'Ch2' }))
    expect(s.chapterIndex).toBe(2)
    await s.openFromShelf(entryOf({ chapterIndex: 0, paragraphIndex: 1, chapterTitle: '前言' }))
    expect(s.chapterIndex).toBe(0)
    expect(s.scrollTarget).toEqual({ para: 1 })
  })

  it('进度越界：章号不对回到第一个正文章，段号不对落到该章最后一段；没进度从第 0 段', async () => {
    vi.mocked(shelfApi.open).mockResolvedValue(meta)
    const s = useReaderStore()
    await s.openFromShelf(entryOf({ chapterIndex: 9, paragraphIndex: 0, chapterTitle: 'x' }))
    expect(s.chapterIndex).toBe(0)
    await s.openFromShelf(entryOf({ chapterIndex: 0, paragraphIndex: 99, chapterTitle: 'Ch1' }))
    expect(s.scrollTarget).toEqual({ para: 2 })
    await s.openFromShelf(entryOf(null))
    expect(s.scrollTarget).toEqual({ para: 0 })
  })

  it('导入已在书架的书：出提示，并回到它的进度', async () => {
    vi.mocked(bookApi.importBook).mockResolvedValue({
      meta,
      added: false,
      progress: { chapterIndex: 1, paragraphIndex: 0, chapterTitle: 'Ch2' }
    })
    const s = useReaderStore()
    await s.importBook()
    expect(s.hint).toBe('这本书已在书架中，直接打开')
    expect(s.chapterIndex).toBe(1)
  })

  it('新导入：没有提示，从第一个正文章第 0 段开始', async () => {
    const s = useReaderStore()
    await s.importBook()
    expect(s.hint).toBeNull()
    expect(s.chapterIndex).toBe(0)
    expect(s.scrollTarget).toEqual({ para: 0 })
  })

  it('切章立刻写进度（章号 + 第 0 段）', async () => {
    const s = useReaderStore()
    await s.importBook()
    expect(shelfApi.saveProgress).toHaveBeenLastCalledWith('b1', {
      chapterIndex: 0,
      paragraphIndex: 0,
      chapterTitle: 'Ch1'
    })
    await s.next()
    expect(shelfApi.saveProgress).toHaveBeenLastCalledWith('b1', {
      chapterIndex: 1,
      paragraphIndex: 0,
      chapterTitle: 'Ch2'
    })
  })

  it('滚动时最多每秒写一次进度', async () => {
    vi.useFakeTimers()
    try {
      vi.mocked(settingsApi.status).mockResolvedValue({ ...configured, configured: false })
      const s = useReaderStore()
      await s.importBook()
      expect(shelfApi.saveProgress).toHaveBeenCalledTimes(1)
      s.setCurrentParagraph(1)
      s.setCurrentParagraph(2)
      s.setCurrentParagraph(2)
      expect(shelfApi.saveProgress).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1000)
      expect(shelfApi.saveProgress).toHaveBeenCalledTimes(2)
      expect(shelfApi.saveProgress).toHaveBeenLastCalledWith('b1', {
        chapterIndex: 0,
        paragraphIndex: 2,
        chapterTitle: 'Ch1'
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('返回书架：先写进度，在途的翻译结果丢弃', async () => {
    let release: (v: Translation & { cached: boolean }) => void = () => {}
    vi.mocked(translateApi.paragraph).mockImplementationOnce(
      () =>
        new Promise((r) => {
          release = r
        })
    )
    const s = useReaderStore()
    await s.importBook()
    s.setCurrentParagraph(2)
    s.backToShelf()
    expect(shelfApi.saveProgress).toHaveBeenLastCalledWith('b1', {
      chapterIndex: 0,
      paragraphIndex: 2,
      chapterTitle: 'Ch1'
    })
    expect(s.book).toBeNull()
    expect(s.chapter).toBeNull()
    release({ translation: '迟到的 p0', notes: [], model: 'm', promptVersion: 3, cached: false })
    await Promise.resolve()
    expect(Object.values(s.translations)).toHaveLength(0)
  })
```

- [ ] **Step 2: 跑测试确认失败**

```powershell
npx vitest run src/renderer/src/stores/useReaderStore.test.ts
```
预期：新加的 8 个 FAIL（`s.openFromShelf is not a function` 等），旧的 11 个因改名也 FAIL（`s.importBook is not a function`）。

- [ ] **Step 3: 实现**

`useReaderStore.ts`：

类型 import 加 `ReadingProgress`、`ShelfEntry`；`import { bookApi, settingsApi, translateApi, shelfApi } from '@renderer/api'`。

`notice` 之后加状态：

```ts
  /** 一次性提示（不是错误），如「这本书已在书架中」 */
  const hint = ref<string | null>(null)
  /** 顶部第一个还没滚出视口的段落；进度按它存 */
  const currentParagraph = ref(0)
  /** 恢复位置 / 切章后要滚到的段；ReaderView 滚完调 clearScrollTarget */
  const scrollTarget = ref<{ para: number } | null>(null)
  /** 进度节流：滚动时最多每秒写一次 */
  const PROGRESS_INTERVAL = 1000
  let progressTimer: ReturnType<typeof setTimeout> | undefined
  let progressDirty = false
```

`openBook` 与 `loadChapter` 两个函数整体换成下面这段（`translateAll` 起不动）：

```ts
  /** 进度写盘：书与章都就绪才有意义；失败静默（丢一次不影响阅读） */
  function saveProgress(): void {
    const meta = book.value
    const ch = chapter.value
    if (!meta || !ch) return
    void shelfApi
      .saveProgress(meta.id, {
        chapterIndex: ch.index,
        paragraphIndex: currentParagraph.value,
        chapterTitle: ch.title
      })
      .catch(() => {})
  }

  function markProgressDirty(): void {
    progressDirty = true
    if (progressTimer) return
    progressTimer = setTimeout(() => {
      progressTimer = undefined
      if (!progressDirty) return
      progressDirty = false
      saveProgress()
    }, PROGRESS_INTERVAL)
  }

  function flushProgress(): void {
    if (progressTimer) {
      clearTimeout(progressTimer)
      progressTimer = undefined
    }
    progressDirty = false
    saveProgress()
  }

  function setCurrentParagraph(i: number): void {
    if (i === currentParagraph.value) return
    currentParagraph.value = i
    markProgressDirty()
  }

  function clearScrollTarget(): void {
    scrollTarget.value = null
  }

  /** 对话框导入：复制进书库并登记。已在书架的书直接打开并回到它的进度 */
  async function importBook(): Promise<void> {
    notice.value = null
    hint.value = null
    if (!settings.value) await loadSettings()
    const result = await bookApi.importBook()
    if (!result) return
    if (!result.added) hint.value = '这本书已在书架中，直接打开'
    await openBook(result.meta, result.progress)
  }

  /** 从书架打开：路径由主进程从书架取 */
  async function openFromShelf(entry: ShelfEntry): Promise<void> {
    notice.value = null
    hint.value = null
    if (!settings.value) await loadSettings()
    const meta = await shelfApi.open(entry.id)
    await openBook(meta, entry.progress)
  }

  /**
   * 打开一本书。progress = 上次读到的位置（新导入为 null）。
   * 有进度且章号有效就回那一章那一段；否则从第一个正文章第 0 段开始。
   * EPUB 的第 0 章可能是版权页 / 献词合成的前言——但存的位置在前言也照回，那是用户自己点进去的。
   */
  async function openBook(meta: BookMeta, progress: ReadingProgress | null): Promise<void> {
    if (meta.id !== book.value?.id) allTranslations.value = {}
    book.value = meta
    let ci = meta.chapters.find((c) => c.kind !== 'front')?.index ?? 0
    let pi = 0
    if (progress && progress.chapterIndex >= 0 && progress.chapterIndex < meta.chapterCount) {
      ci = progress.chapterIndex
      const last = meta.chapters[ci].paragraphCount - 1
      pi = Math.min(Math.max(progress.paragraphIndex, 0), last)
    }
    await loadChapter(ci, pi)
  }

  /** scrollTo = 加载完要滚到的段；切章是 0，恢复位置是存下的段 */
  async function loadChapter(i: number, scrollTo = 0): Promise<void> {
    if (!book.value) return
    const token = ++runToken
    chapterIndex.value = i
    chapter.value = null
    translations.value = {}
    states.value = {}
    errors.value = {}
    cachedCount.value = 0
    banner.value = null
    queueBusy.value = false
    try {
      const next = await bookApi.getChapter({ bookId: book.value.id, chapterIndex: i })
      if (token !== runToken) return
      chapter.value = next
      states.value = Object.fromEntries(next.paragraphs.map((p) => [p.index, 'idle']))
      currentParagraph.value = scrollTo
      scrollTarget.value = { para: scrollTo }
      saveProgress()
    } catch (e) {
      if (token !== runToken) return
      notice.value = e as AppError
      return
    }
    void translateAll(scrollTo, token)
  }

  /** 回书架：进度先落盘，在途队列作废 */
  function backToShelf(): void {
    flushProgress()
    runToken++
    book.value = null
    chapter.value = null
    queueBusy.value = false
  }
```

`return { … }` 里加 `hint`、`currentParagraph`、`scrollTarget`、`importBook`、`openFromShelf`、`setCurrentParagraph`、`clearScrollTarget`、`backToShelf`，删掉 `openBook`。

- [ ] **Step 4: 跑测试确认通过**

```powershell
npx vitest run src/renderer/src/stores/useReaderStore.test.ts
```
预期：19 个 PASS。

- [ ] **Step 5: `npm run qa` 全绿后提交**

```powershell
git add src/renderer/src/stores/useReaderStore.ts src/renderer/src/stores/useReaderStore.test.ts
git commit -m "feat(reader): 当前段落、从书架恢复位置、进度节流写盘、返回书架"
```

---

### Task 8: 书架 store

**Files:**
- Create: `src/renderer/src/stores/useShelfStore.ts`、`src/renderer/src/stores/useShelfStore.test.ts`

- [ ] **Step 1: 写失败的测试**

```ts
// src/renderer/src/stores/useShelfStore.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useShelfStore } from './useShelfStore'
import { useReaderStore } from './useReaderStore'
import { shelfApi } from '@renderer/api'
import type { AppError, ShelfEntry } from '@shared/types'

vi.mock('@renderer/api', () => ({
  shelfApi: { list: vi.fn(), info: vi.fn(), open: vi.fn(), relocate: vi.fn(), remove: vi.fn(), saveProgress: vi.fn() },
  bookApi: { importBook: vi.fn(), getChapter: vi.fn() },
  translateApi: { paragraph: vi.fn() },
  settingsApi: { status: vi.fn() }
}))

const entry = (over: Partial<ShelfEntry> = {}): ShelfEntry => ({
  id: 'b1',
  title: 'Book',
  format: 'epub',
  chapterCount: 2,
  addedAt: 1,
  lastOpenedAt: 2,
  progress: null,
  exists: true,
  ...over
})
const notFound: AppError = { code: 'FILE_NOT_FOUND', message: '无法读取文件：x', retryable: false }

describe('useShelfStore', () => {
  let reader: ReturnType<typeof useReaderStore>
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    vi.mocked(shelfApi.list).mockResolvedValue([entry()])
    vi.mocked(shelfApi.info).mockResolvedValue({ libraryDir: 'C:/Users/me/Documents/Bilingual Reader Library' })
    vi.mocked(shelfApi.remove).mockResolvedValue([])
    vi.mocked(shelfApi.relocate).mockResolvedValue(null)
    reader = useReaderStore()
    vi.spyOn(reader, 'openFromShelf').mockResolvedValue(undefined)
  })

  it('load：拉书架与书库位置', async () => {
    const s = useShelfStore()
    await s.load()
    expect(s.books.map((b) => b.id)).toEqual(['b1'])
    expect(s.libraryDir).toBe('C:/Users/me/Documents/Bilingual Reader Library')
  })

  it('open：文件在 → 交给阅读 store 打开', async () => {
    const s = useShelfStore()
    await s.load()
    await s.open('b1')
    expect(reader.openFromShelf).toHaveBeenCalledWith(entry())
    expect(shelfApi.relocate).not.toHaveBeenCalled()
  })

  it('open：文件不在 → 走重新找到，不直接打开', async () => {
    vi.mocked(shelfApi.list).mockResolvedValue([entry({ exists: false })])
    const s = useShelfStore()
    await s.load()
    await s.open('b1')
    expect(shelfApi.relocate).toHaveBeenCalledWith('b1')
    expect(reader.openFromShelf).not.toHaveBeenCalled()
  })

  it('open：主进程报错 → 显示在横幅', async () => {
    vi.spyOn(reader, 'openFromShelf').mockRejectedValue(notFound)
    const s = useShelfStore()
    s.books = [entry()]
    s.notice = { code: 'FILE_UNREADABLE', message: '旧提示', retryable: false }
    await s.open('b1')
    expect(s.notice).toEqual(notFound)
  })

  it('relocate：取消 → 什么都不变', async () => {
    const s = useShelfStore()
    s.books = [entry({ exists: false })]
    await s.relocate('b1')
    expect(reader.openFromShelf).not.toHaveBeenCalled()
    expect(shelfApi.list).not.toHaveBeenCalled()
  })

  it('relocate：成功 → 刷新列表，打开返回的条目（带保留下来的进度）', async () => {
    const moved = entry({ title: 'Book', progress: { chapterIndex: 1, paragraphIndex: 0, chapterTitle: 'Ch2' } })
    vi.mocked(shelfApi.relocate).mockResolvedValue(moved)
    vi.mocked(shelfApi.list).mockResolvedValue([moved])
    const s = useShelfStore()
    s.books = [entry({ exists: false })]
    await s.relocate('b1')
    expect(s.books).toEqual([moved])
    expect(reader.openFromShelf).toHaveBeenCalledWith(moved)
  })

  it('relocate：选了坏文件 → 横幅，书架不动', async () => {
    vi.mocked(shelfApi.relocate).mockRejectedValue(notFound)
    const before = [entry({ exists: false })]
    const s = useShelfStore()
    s.books = before
    await s.relocate('b1')
    expect(s.notice).toEqual(notFound)
    expect(s.books).toBe(before)
  })

  it('remove', async () => {
    const s = useShelfStore()
    s.books = [entry()]
    await s.remove('b1')
    expect(s.books).toEqual([])
    expect(shelfApi.remove).toHaveBeenCalledWith('b1')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

```powershell
npx vitest run src/renderer/src/stores/useShelfStore.test.ts
```
预期：FAIL，`Failed to resolve import "./useShelfStore"`。

- [ ] **Step 3: 实现**

```ts
// src/renderer/src/stores/useShelfStore.ts
import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { AppError, ShelfEntry } from '@shared/types'
import { shelfApi } from '@renderer/api'
import { useReaderStore } from './useReaderStore'

/** 书架：列表来自主进程 shelf.json；打开 / 重新找到失败只在本页横幅提示 */
export const useShelfStore = defineStore('shelf', () => {
  const books = ref<ShelfEntry[]>([])
  const libraryDir = ref('')
  const notice = ref<AppError | null>(null)

  async function load(): Promise<void> {
    const [list, info] = await Promise.all([shelfApi.list(), shelfApi.info()])
    books.value = list
    libraryDir.value = info.libraryDir
  }

  /** 文件在就打开；不在就走重新找到 */
  async function open(id: string): Promise<void> {
    const entry = books.value.find((b) => b.id === id)
    if (!entry) return
    notice.value = null
    if (!entry.exists) {
      await relocate(id)
      return
    }
    try {
      await useReaderStore().openFromShelf(entry)
    } catch (e) {
      notice.value = e as AppError
    }
  }

  async function relocate(id: string): Promise<void> {
    notice.value = null
    try {
      const entry = await shelfApi.relocate(id)
      if (!entry) return
      books.value = await shelfApi.list()
      await useReaderStore().openFromShelf(entry)
    } catch (e) {
      notice.value = e as AppError
    }
  }

  async function remove(id: string): Promise<void> {
    notice.value = null
    books.value = await shelfApi.remove(id)
  }

  return { books, libraryDir, notice, load, open, relocate, remove }
})
```

- [ ] **Step 4: 跑测试确认通过**

```powershell
npx vitest run src/renderer/src/stores/useShelfStore.test.ts
```
预期：8 个 PASS。

- [ ] **Step 5: `npm run qa` 全绿后提交**

```powershell
git add src/renderer/src/stores/useShelfStore.ts src/renderer/src/stores/useShelfStore.test.ts
git commit -m "feat(shelf): 书架 store——加载、打开、重新找到、移除"
```

---

### Task 9: 界面——书架页、工具栏、阅读区滚动

**Files:**
- Create: `src/renderer/src/features/shelf/Bookshelf.vue`、`src/renderer/src/features/shelf/Bookshelf.test.ts`
- Delete: `src/renderer/src/features/reader/OpenBookScreen.vue`
- Modify: `src/renderer/src/App.vue`、`src/renderer/src/features/reader/Toolbar.vue`、`src/renderer/src/features/reader/ReaderView.vue`

`ReaderView` 的滚动部分不写自动化测试（jsdom 没有布局），保持薄：只做"读 rect → 纯函数 → 调 store"。

- [ ] **Step 1: 写失败的书架组件测试**

```ts
// src/renderer/src/features/shelf/Bookshelf.test.ts
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import Bookshelf from './Bookshelf.vue'
import { useShelfStore } from '@renderer/stores/useShelfStore'
import { useReaderStore } from '@renderer/stores/useReaderStore'
import { shellApi } from '@renderer/api'
import type { ShelfEntry } from '@shared/types'

vi.mock('@renderer/api', () => ({
  shelfApi: { list: vi.fn(), info: vi.fn(), open: vi.fn(), relocate: vi.fn(), remove: vi.fn(), saveProgress: vi.fn() },
  shellApi: { openUserData: vi.fn(), openLibrary: vi.fn() },
  bookApi: { importBook: vi.fn(), getChapter: vi.fn() },
  translateApi: { paragraph: vi.fn() },
  settingsApi: { status: vi.fn(), get: vi.fn(), save: vi.fn(), test: vi.fn(), listModels: vi.fn() }
}))

const LIB = 'C:/Users/me/Documents/Bilingual Reader Library'
const entry = (over: Partial<ShelfEntry> = {}): ShelfEntry => ({
  id: 'a',
  title: 'Huck Finn',
  format: 'epub',
  chapterCount: 46,
  addedAt: 1,
  lastOpenedAt: Date.now(),
  progress: { chapterIndex: 11, paragraphIndex: 34, chapterTitle: 'Chapter XII' },
  exists: true,
  ...over
})

async function mountShelf(books: ShelfEntry[]): Promise<{
  w: ReturnType<typeof mount>
  shelf: ReturnType<typeof useShelfStore>
  reader: ReturnType<typeof useReaderStore>
}> {
  setActivePinia(createPinia())
  const shelf = useShelfStore()
  const reader = useReaderStore()
  vi.spyOn(shelf, 'load').mockResolvedValue(undefined)
  vi.spyOn(shelf, 'open').mockResolvedValue(undefined)
  vi.spyOn(shelf, 'remove').mockResolvedValue(undefined)
  vi.spyOn(reader, 'importBook').mockResolvedValue(undefined)
  shelf.books = books
  shelf.libraryDir = LIB
  const w = mount(Bookshelf)
  await flushPromises()
  return { w, shelf, reader }
}
const rows = (w: ReturnType<typeof mount>) => w.findAll('[data-testid="shelf-row"]')
const removes = (w: ReturnType<typeof mount>) => w.findAll('[data-testid="shelf-remove"]')

describe('Bookshelf', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('挂载时加载书架', async () => {
    const { shelf } = await mountShelf([])
    expect(shelf.load).toHaveBeenCalledTimes(1)
  })

  it('空书架：导入引导，写明会复制进书库、原文件不动；没有行', async () => {
    const { w, reader } = await mountShelf([])
    const empty = w.get('[data-testid="empty"]')
    expect(empty.text()).toContain('原文件不动')
    expect(rows(w)).toHaveLength(0)
    await w.get('[data-testid="import"]').trigger('click')
    expect(reader.importBook).toHaveBeenCalledTimes(1)
  })

  it('一行一本书：书名、格式、章数、读到的章、相对时间', async () => {
    const { w } = await mountShelf([entry()])
    const text = rows(w)[0].text()
    expect(text).toContain('Huck Finn')
    expect(text).toContain('EPUB · 46 章')
    expect(text).toContain('读到 Chapter XII')
    expect(text).toContain('刚刚')
    expect(w.get('[data-testid="library-dir"]').text()).toContain(LIB)
  })

  it('没读过的书不显示「读到」', async () => {
    const { w } = await mountShelf([entry({ progress: null })])
    expect(rows(w)[0].text()).not.toContain('读到')
  })

  it('点行 → 打开这本书', async () => {
    const { w, shelf } = await mountShelf([entry()])
    await rows(w)[0].trigger('click')
    expect(shelf.open).toHaveBeenCalledWith('a')
  })

  it('文件不在了：整行标灰，提示重新找到；点击仍交给 store（由它走重新找到）', async () => {
    const { w, shelf } = await mountShelf([entry({ exists: false })])
    const row = rows(w)[0]
    expect(row.classes()).toContain('missing')
    expect(row.text()).toContain('文件不在书库里')
    expect(row.text()).toContain('重新找到它')
    await row.trigger('click')
    expect(shelf.open).toHaveBeenCalledWith('a')
  })

  it('移除要两步：先变「确认移除？」并说明后果，再点才删', async () => {
    const { w, shelf } = await mountShelf([entry()])
    const btn = removes(w)[0]
    await btn.trigger('click')
    expect(shelf.remove).not.toHaveBeenCalled()
    expect(btn.text()).toContain('确认移除')
    expect(w.text()).toContain('不删书库里的副本')
    await btn.trigger('click')
    expect(shelf.remove).toHaveBeenCalledWith('a')
  })

  it('确认态 5 秒后复原；同一时刻只有一行在确认', async () => {
    vi.useFakeTimers()
    try {
      const { w, shelf } = await mountShelf([entry(), entry({ id: 'b', title: 'Other' })])
      const [a, b] = removes(w)
      await a.trigger('click')
      expect(a.text()).toContain('确认移除')
      await b.trigger('click')
      expect(a.text()).toBe('移除')
      expect(b.text()).toContain('确认移除')
      expect(shelf.remove).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(5000)
      await nextTick()
      expect(b.text()).toBe('移除')
    } finally {
      vi.useRealTimers()
    }
  })

  it('底部：打开书库文件夹', async () => {
    vi.mocked(shellApi.openLibrary).mockResolvedValue(undefined)
    const { w } = await mountShelf([entry()])
    await w.get('[data-testid="open-library"]').trigger('click')
    expect(shellApi.openLibrary).toHaveBeenCalledTimes(1)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

```powershell
npx vitest run src/renderer/src/features/shelf
```
预期：`Bookshelf.test.ts` FAIL（`Failed to resolve import "./Bookshelf.vue"`）；`relativeTime.test.ts` 照常 PASS。

- [ ] **Step 3: 实现书架页**

```vue
<!-- src/renderer/src/features/shelf/Bookshelf.vue -->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { ShelfEntry } from '@shared/types'
import { shellApi } from '@renderer/api'
import { useReaderStore } from '@renderer/stores/useReaderStore'
import { useSettingsStore } from '@renderer/stores/useSettingsStore'
import { useShelfStore } from '@renderer/stores/useShelfStore'
import InfoBanner from '@renderer/features/reader/InfoBanner.vue'
import { relativeTime } from './relativeTime'

const shelf = useShelfStore()
const reader = useReaderStore()
const settings = useSettingsStore()

/** 正在等「确认移除」的那一本 */
const confirmingId = ref<string | null>(null)
let confirmTimer: ReturnType<typeof setTimeout> | undefined
const CONFIRM_MS = 5000

function onRow(entry: ShelfEntry): void {
  // 确认态下点行不算打开，免得手滑
  if (confirmingId.value === entry.id) return
  void shelf.open(entry.id)
}

function askRemove(id: string): void {
  if (confirmingId.value !== id) {
    confirmingId.value = id
    clearTimeout(confirmTimer)
    confirmTimer = setTimeout(() => {
      confirmingId.value = null
    }, CONFIRM_MS)
    return
  }
  clearTimeout(confirmTimer)
  confirmingId.value = null
  void shelf.remove(id)
}

// 书架页每次从阅读页回来都会重新挂载，时间只算一次就够
const now = Date.now()

onMounted(() => void shelf.load())
onBeforeUnmount(() => clearTimeout(confirmTimer))
</script>

<template>
  <div class="shelf">
    <header class="shelf-head">
      <h1>书架</h1>
      <button type="button" class="shelf-btn" data-testid="import" @click="reader.importBook()">
        导入书籍
      </button>
    </header>
    <InfoBanner v-if="shelf.notice" :message="shelf.notice.message" />
    <main class="shelf-body">
      <div v-if="!shelf.books.length" class="shelf-empty" data-testid="empty">
        <p class="empty-title">双语对照阅读器</p>
        <p>导入一本 .txt / .md / .epub 书籍：左侧英文原文，右侧中文译文与语境注释。</p>
        <p class="empty-hint">
          导入会把书复制到「文档\Bilingual Reader Library」，原文件不动；以后从书架打开，并回到上次读到的位置。
        </p>
        <button type="button" class="shelf-btn" @click="reader.importBook()">导入书籍</button>
        <p v-if="reader.settings && !reader.settings.configured" class="hint">
          尚未配置模型：请先
          <button type="button" class="hint-link" @click="settings.open = true">打开设置</button>
          填入接口地址、模型名与 API Key。
        </p>
      </div>
      <ul v-else class="shelf-list">
        <li v-for="b in shelf.books" :key="b.id">
          <div class="row" :class="{ missing: !b.exists, confirming: confirmingId === b.id }">
            <button type="button" class="row-main" data-testid="shelf-row" @click="onRow(b)">
              <span class="row-title">{{ b.title }}</span>
              <span class="row-sub">
                <template v-if="b.exists">
                  {{ b.format.toUpperCase() }} · {{ b.chapterCount }} 章<span v-if="b.progress">
                    · 读到 {{ b.progress.chapterTitle }}</span
                  >
                  · {{ relativeTime(b.lastOpenedAt, now) }}
                </template>
                <template v-else>文件不在书库里 · 重新找到它</template>
              </span>
            </button>
            <div class="row-side">
              <span v-if="confirmingId === b.id" class="row-note">
                只从书架移除，不删书库里的副本，译文缓存保留
              </span>
              <button
                type="button"
                class="shelf-btn"
                data-testid="shelf-remove"
                @click="askRemove(b.id)"
              >
                {{ confirmingId === b.id ? '确认移除？' : '移除' }}
              </button>
            </div>
          </div>
        </li>
      </ul>
    </main>
    <footer class="shelf-foot">
      <span data-testid="library-dir">书库：{{ shelf.libraryDir }}</span>
      <button type="button" class="foot-link" data-testid="open-library" @click="shellApi.openLibrary()">
        打开书库文件夹
      </button>
    </footer>
  </div>
</template>

<style scoped>
.shelf {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.shelf-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--toolbar-h);
  padding: 0 var(--space-5);
  border-bottom: 1px solid var(--rule);
  background: var(--surface);
}
.shelf-head h1 {
  margin: 0;
  font-size: 15px;
  color: var(--text);
}
.shelf-btn {
  height: 32px;
  padding: 0 var(--space-4);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--text-2);
}
.shelf-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.shelf-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  max-width: 860px;
  width: 100%;
  margin: 0 auto;
  padding: var(--space-5);
}
.shelf-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-4);
  padding-top: var(--space-6);
  text-align: center;
  color: var(--text-2);
}
.empty-title {
  margin: 0;
  font-family: var(--font-en);
  font-size: 28px;
  color: var(--text);
}
.empty-hint,
.hint {
  font-size: 12px;
  color: var(--text-3);
}
.hint-link {
  color: var(--accent);
}
.shelf-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.row {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-3);
  border-bottom: 1px solid var(--rule);
}
.row:hover {
  background: var(--surface);
}
.row-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
  text-align: left;
}
.row-title {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-en);
  font-size: 17px;
  color: var(--text);
}
.row-sub {
  font-size: 12px;
  color: var(--text-3);
}
.row.missing .row-title {
  color: var(--text-3);
}
.row-side {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.row-note {
  font-size: 12px;
  color: var(--text-3);
}
.row-side .shelf-btn {
  visibility: hidden;
}
.row:hover .shelf-btn,
.row-side .shelf-btn:focus-visible,
.row.confirming .shelf-btn {
  visibility: visible;
}
.shelf-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--statusbar-h);
  padding: 0 var(--space-5);
  border-top: 1px solid var(--rule);
  font-size: 12px;
  color: var(--text-3);
}
.foot-link {
  color: var(--accent);
  font-size: 12px;
}
</style>
```

- [ ] **Step 4: 书架组件测试通过**

```powershell
npx vitest run src/renderer/src/features/shelf
```
预期：全部 PASS。若「确认态 5 秒后复原」因 jsdom 定时器行为不稳，先确认是组件用了 `window.setTimeout` 之类与假定时器不是同一个时钟，修组件而不是改断言；仍不行就把这一断言的情况记进 `.pm-wiki/log.md`。

- [ ] **Step 5: 接进页面**

`App.vue` 整个文件：

```vue
<script setup lang="ts">
import { onMounted } from 'vue'
import { useReaderStore } from '@renderer/stores/useReaderStore'
import { useSettingsStore } from '@renderer/stores/useSettingsStore'
import ReaderView from '@renderer/features/reader/ReaderView.vue'
import Bookshelf from '@renderer/features/shelf/Bookshelf.vue'
import SettingsPanel from '@renderer/features/settings/SettingsPanel.vue'

const store = useReaderStore()
const settings = useSettingsStore()
onMounted(() => {
  void store.loadSettings()
  void settings.load()
})
</script>

<template>
  <ReaderView v-if="store.book" />
  <Bookshelf v-else />
  <SettingsPanel v-if="settings.open" @close="settings.open = false" />
</template>
```

删除 `src/renderer/src/features/reader/OpenBookScreen.vue`：

```powershell
git rm -q src/renderer/src/features/reader/OpenBookScreen.vue
```

`Toolbar.vue`：`defineEmits` 加 `backToShelf: []`；模板里 `<button type="button" class="tb-btn" title="打开其他书籍" @click="emit('open')">打开书籍</button>` 换成两个按钮：

```html
    <button type="button" class="tb-btn" title="回到书架" @click="emit('backToShelf')">书架</button>
    <button type="button" class="tb-btn" title="导入一本书到书库" @click="emit('open')">导入书籍</button>
```

`ReaderView.vue`：

script 顶部 import 改为 `import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'`，加 `import { topVisible } from '@shared/core/readingPosition'`。`onKey` 函数之后加：

```ts
// 当前段落：滚动时取"顶部第一个还没完全滚出视口的段"，交给 store 记进度
const content = ref<HTMLElement | null>(null)
let raf = 0
function onScroll(): void {
  if (raf) return
  raf = requestAnimationFrame(() => {
    raf = 0
    const el = content.value
    if (!el) return
    const top = el.getBoundingClientRect().top
    const pairs = el.querySelectorAll<HTMLElement>('[data-para]')
    const edges = Array.from(pairs, (p) => p.getBoundingClientRect().bottom - top)
    store.setCurrentParagraph(Number(pairs[topVisible(edges)]?.dataset.para ?? 0))
  })
}
// 恢复位置 / 切章：章节渲染出来后把目标段滚到视口顶部
watch(
  () => store.scrollTarget,
  async (target) => {
    if (!target) return
    await nextTick()
    content.value
      ?.querySelector(`[data-para="${target.para}"]`)
      ?.scrollIntoView({ block: 'start' })
    store.clearScrollTarget()
  }
)
onMounted(() => content.value?.addEventListener('scroll', onScroll))
onUnmounted(() => {
  content.value?.removeEventListener('scroll', onScroll)
  cancelAnimationFrame(raf)
})
```

模板：`<Toolbar … @open="store.openBook()">` 改成 `@open="store.importBook()" @back-to-shelf="store.backToShelf()"`；`<main class="content">` 改成 `<main ref="content" class="content">`；`<ParagraphPair` 加一个属性 `:data-para="p.index"`（透传到它的根元素）；`notice` 那条横幅之后加：

```html
    <InfoBanner v-else-if="store.hint" :message="store.hint" kind="info" />
```

- [ ] **Step 6: `npm run qa` 全绿后提交**

```powershell
git add -A src
git commit -m "feat(shelf): 书架页、工具栏书架按钮、阅读区滚动定位与提示横幅"
```

---

### Task 10: 文档

**Files:**
- Modify: `README.md`、`docs/prototype/bet1-ugly-version/spec.md`、`.pm-wiki/log.md`

- [ ] **Step 1: README**

逐条改（行号以当前文件为准）：

1. 第 7 行版本说明换成：`> 当前版本：bet④b「书架」——导入的书复制进「文档\Bilingual Reader Library」，启动进书架，重开回到上次读到的段落；支持 .txt / .md / .epub，EPUB 按书内目录切章。`
2. 功能列表里加三条：书架（书名 / 格式 / 章数 / 读到的章 / 时间，按最近阅读倒序）；导入 = 复制进书库（同名同内容不重复复制，同名不同内容存成 `名字 (2)`），原文件不动；进度记忆（切章立刻存、滚动每秒存，重开滚到那一段，**翻译从那一段开始**）。
3. 第 83 行「点「打开书籍」」那一条改成：「点「导入书籍」，选一个 `.txt`、`.md` 或 `.epub` 文件（对话框会记住上次的目录）。书会复制到 `文档\Bilingual Reader Library`，原文件不动；之后从书架打开。」
4. 配置文件一节 `lastDir` 之后加一行：`shelf.json`（同目录）记着书架与每本书读到哪里；书本身在「文档\Bilingual Reader Library」，不在应用数据目录里。
5. 第 98 行测试数：写成 `npm test` 实际输出的数字。
6. 目录树：按 `Get-ChildItem -Recurse src -File` 的实际结果更新（新增 `services/library.ts`、`services/bookId.ts`、`services/shelfService.ts`、`ipc/shelf.ts`、`features/shelf/`、`stores/useShelfStore.ts`；去掉 `OpenBookScreen.vue`）。
7. 第 144 行隐私说明最后一句「你自己打开的书不进仓库，也不会被复制。」**必须改**，现在不成立了：「你导入的书会被复制一份到 `文档\Bilingual Reader Library`（在应用数据目录之外），不进仓库；从书架移除只删记录，不删这份副本，要彻底清除请手动清理该文件夹。」
8. 路线图表：`bet④a` 行去掉「✅ 当前版本」只留「✅」；`bet④b` 行改成 `| bet④b | 书架 / 导入书库 / 阅读进度记忆 / 从当前位置开始翻译 | ✅ 当前版本 |`。
9. 「实施计划」一行加上 `bet4b-shelf/`。

- [ ] **Step 2: 全局契约 `docs/prototype/bet1-ugly-version/spec.md`**

1. 第 21 行「书架 / 最近阅读 / 进度记忆」一行，在 bet④ 列填 `✅（④b）`。
2. 第 24 行「自动逐段翻译队列（从阅读位置起、先向后）」，在最后一列填 `✅（④b：恢复位置后从该段起）`。
3. 目录树（第 40–50 行附近）：`ipc/book.ts` 说明改为 `book:getChapter（④b 起对话框归 ipc/shelf.ts）`；其后加一行 `ipc/shelf.ts  ④b dialog:importBook / shelf:list|info|open|relocate|remove|saveProgress / shell:openLibrary`；`services/` 下加 `services/bookId.ts  书 id = 路径 sha256 前 16 位`、`services/library.ts  ④b 书库文件夹：定目标、同名去重、复制`、`services/shelfService.ts  ④b userData/shelf.json 记录存取`。
4. 第 269 行改成：`bookId = bookIdOf(filePath) = sha256(filePath).slice(0, 16)`（稳定可复现；④b 书架按它存——书都在书库文件夹里，路径固定，所以稳定）。
5. 测试策略表 `main/services/bookService` 一行后加：`| main/services/library、shelfService、ipc/shelf | 注入内存 fs / exists / now：去重、复制失败清理、损坏当空、重定位保留进度、导入五步短路 | Electron dialog |`。

- [ ] **Step 3: `.pm-wiki/log.md` 追加一条**

写明：bet④b 设计四段获批 → 用户提出"导入即复制进书库"（否决了"原地打开 + 路径哈希当 id"的初版，因为同一本书换位置会算两本）→ 书库定在文档文件夹、英文名 → 规格 `docs/prototype/bet4b-shelf/spec.md` → 计划 10 个 Task → 执行中与计划的偏差（按实际填写）。

- [ ] **Step 4: `npm run qa` 全绿后提交**

```powershell
git add README.md docs/prototype/bet1-ugly-version/spec.md .pm-wiki/log.md
git commit -m "docs(bet4b): README、全局契约与日志更新"
```

---

## 手工验收清单（全部 Task 完成后，**先重开 `启动阅读器.cmd`**）

1. 启动进书架；空书架显示导入引导，写明复制到「文档\Bilingual Reader Library」、原文件不动。
2. 「导入书籍」选一本 TXT → 进阅读页；书库文件夹里出现副本，原文件还在。
3. 往下滚到章中间，停 2 秒，直接关窗再开 → 书架里有这本书（格式、章数、「读到 第 N 章」、刚刚）；点它 → 回到那一章、那一段在视口顶部，翻译从那一段开始（先向后）。
4. 阅读页点「书架」→ 回书架；「导入书籍」再选同一本 → 顶部提示「这本书已在书架中，直接打开」并回到刚才的位置，书库里没有第二份。
5. 手动删掉书库里的副本 → 该行变灰「文件不在书库里 · 重新找到它」；点它选回原文件 → 重新打开，进度还在，书库里副本回来了。
6. 「移除」第一次点变「确认移除？」，5 秒不动复原；再点才删。书库副本与译文缓存都还在；再导入不重复复制。
7. 导入另一本**文件名相同、内容不同**的书 → 书库里出现 `名字 (2).ext`，书架两本。
8. 书架底部显示书库位置；点「打开书库文件夹」打开资源管理器。
9. `←` `→` 切章、`Esc`、目录、设置页照常；切章后新章从顶部开始显示。

