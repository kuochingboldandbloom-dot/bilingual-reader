# bet②「流水线」实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use pm-executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 bet① 的顺序单路翻译升级为「缓存 + 并发 4 + 进度 + 切章中断 + 注释书内去重」：长章节读得顺，重复打开不花钱（FR-15/16/17/21/22）。
**Architecture:** 缓存与并发钥匙在主进程（`main/services/translationCache.ts`），`translate:paragraph` 先查缓存再调模型；并发 worker 池在渲染进程 store；注释去重是 `shared/core` 纯函数 + store 的 computed，按阅读顺序过滤。
**Tech Stack:** 不变（Electron 45 + electron-vite 6 + Vue 3.5 + Pinia + Vitest 5）。
**Input Spec:** `docs/prototype/bet1-ugly-version/spec.md`（全局契约，Task 7 同步变更）

**全局约定**

- 项目根：`D:\豆包工作\个人项目\personal program\bilingual-reader`，下文相对路径以此为根。
- 所有命令在 PowerShell 7 执行。每个 Task 结束 `npm run qa` 全绿再提交。
- 测试文件与被测文件同目录，命名 `*.test.ts`；组件测试首行 `// @vitest-environment jsdom`。
- 提交信息：`<type>(<scope>): <中文描述>`。
- GREEN 阶段写真实实现（bet② 结束要能用真实书验收）。

**本 bet 的三个设计决定**

| 决定 | 选择 | 理由 |
|------|------|------|
| 缓存钥匙 | `sha256(PROMPT_VERSION + '\n' + model + '\n' + buildUserPrompt(req))` | 提示词里已含书名、章节、上段结尾、原文；版本或模型一变钥匙就变，FR-17"更换模型或提示词版本后不命中"自动成立 |
| 注释去重时机 | 渲染时按「章 → 段」顺序过滤，不写回缓存 | 并发下返回顺序随机，按到达顺序去重会让"谁先显示"变得不确定；缓存里存原始注释，换阅读路径也不受影响。范围 = 本次会话内已翻过的章（跨会话记忆归 bet④） |
| 并发位置 | 渲染进程 worker 池，数量 = `settings.llm.concurrency`（夹到 1–8） | 主进程 handler 是无状态的单次调用，池放调用方最简单；FR-22"切章后进行中的结果仍写入缓存"由主进程天然满足（handler 照常完成），渲染层按 runToken 丢弃 |

---

### Task 0: 分支

- [ ] **Step 1: 从 master 开分支**

```powershell
git -C "D:\豆包工作\个人项目\personal program\bilingual-reader" switch -c feat/bet2-pipeline master
```
Expected: `Switched to a new branch 'feat/bet2-pipeline'`。

---

### Task 1: 契约变更（TranslateResult / SettingsStatus.concurrency / clampConcurrency）

**Files:**
- Modify: `src/shared/types.ts`
- Modify: `src/shared/ipc-contract.ts`
- Modify: `src/renderer/src/api/index.ts`
- Modify: `src/main/ipc/settings.ts`
- Create: `src/shared/core/concurrency.ts` + `concurrency.test.ts`

- [ ] **Step 1: 写失败测试** `src/shared/core/concurrency.test.ts`

```ts
import { describe, it, expect } from 'vitest'
import { clampConcurrency } from './concurrency'

describe('clampConcurrency', () => {
  it('范围内的整数原样返回', () => {
    expect(clampConcurrency(1)).toBe(1)
    expect(clampConcurrency(4)).toBe(4)
    expect(clampConcurrency(8)).toBe(8)
  })
  it('越界夹到边界，小数取整', () => {
    expect(clampConcurrency(0)).toBe(1)
    expect(clampConcurrency(32)).toBe(8)
    expect(clampConcurrency(2.9)).toBe(2)
  })
  it('非法值回默认 4', () => {
    expect(clampConcurrency(undefined)).toBe(4)
    expect(clampConcurrency(NaN)).toBe(4)
    expect(clampConcurrency('x' as unknown as number)).toBe(4)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/shared/core/concurrency.test.ts`
Expected: FAIL，`Failed to resolve import "./concurrency"`。

- [ ] **Step 3: 实现** `src/shared/core/concurrency.ts`

```ts
export const DEFAULT_CONCURRENCY = 4

/** 并发数只接受 1–8 的整数；非法值回默认 */
export function clampConcurrency(n: number | undefined | null): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return DEFAULT_CONCURRENCY
  return Math.min(8, Math.max(1, Math.trunc(n)))
}
```

- [ ] **Step 4: 改契约**

`src/shared/types.ts` 的 `SettingsStatus`：

```ts
/** 给渲染进程看的配置状态：永远不含 apiKey */
export interface SettingsStatus {
  configured: boolean
  model: string
  /** 队列并发数（1–8），渲染进程据此开 worker */
  concurrency: number
  settingsPath: string
}
```

`src/shared/ipc-contract.ts`：import 里加 `Translation`，`translate.paragraph` 改返回 `TranslateResult`：

```ts
import type { BookMeta, Chapter, Result, SettingsStatus, Translation } from './types'

/** translate:paragraph 的出参；cached=true 表示来自本地缓存、未调用模型 */
export type TranslateResult = Translation & { cached: boolean }

// AppApi.translate 改为：
  translate: {
    paragraph: (req: TranslateRequest) => Promise<Result<TranslateResult>>
  }
```

`src/renderer/src/api/index.ts`：

```ts
import type { ChapterRequest, TranslateRequest, TranslateResult } from '@shared/ipc-contract'
import type { BookMeta, Chapter, SettingsStatus } from '@shared/types'
import { unwrap } from './guard'

export const bookApi = {
  open: (): Promise<BookMeta | null> => unwrap(window.api.book.open()),
  getChapter: (req: ChapterRequest): Promise<Chapter> => unwrap(window.api.book.getChapter(req))
}

export const translateApi = {
  paragraph: (req: TranslateRequest): Promise<TranslateResult> =>
    unwrap(window.api.translate.paragraph(req))
}

export const settingsApi = {
  status: (): Promise<SettingsStatus> => unwrap(window.api.settings.status()),
  showFile: (): Promise<void> => unwrap(window.api.settings.showFile())
}
```

`src/main/ipc/settings.ts` 的返回对象加一行：

```ts
        model: llm.model,
        concurrency: llm.concurrency,
```

- [ ] **Step 5: 全量测试**

Run: `npx vitest run`
Expected: 新增 3 个 PASS；`useReaderStore.test.ts` 的类型可能在 Task 5 才完全对齐，此时若有 TS 报错只允许出现在 `api/index.ts` 类型变更引起的位置（mock 的返回值缺 `cached`/`concurrency`）——这些测试文件在 Task 5 修，本 Task 只要求 `npx vitest run src/shared src/main` 全绿。

- [ ] **Step 6: 提交**

```powershell
git add -A; git commit -m "feat(shared): 契约加 TranslateResult.cached 与 SettingsStatus.concurrency；clampConcurrency"
```

---

### Task 2: 译文缓存（钥匙 + 内存表 + 落盘）

**Files:**
- Create: `src/main/services/translationCache.ts`
- Create: `src/main/services/translationCache.test.ts`

- [ ] **Step 1: 写失败测试** `src/main/services/translationCache.test.ts`

```ts
import { describe, it, expect, beforeEach } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cacheKey, createTranslationCache } from './translationCache'

const base = { bookTitle: 'Book', chapterTitle: 'Ch1', prevTail: '', text: 'Hello.' }

let dir: string
let file: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'br-cache-'))
  file = join(dir, 'cache', 'translations.json')
})

describe('cacheKey', () => {
  it('相同输入 → 相同钥匙', () => {
    expect(cacheKey(base, 'm')).toBe(cacheKey({ ...base }, 'm'))
  })
  it('模型、原文、上段结尾任一变化 → 钥匙不同', () => {
    const k = cacheKey(base, 'm')
    expect(cacheKey(base, 'm2')).not.toBe(k)
    expect(cacheKey({ ...base, text: 'Hi.' }, 'm')).not.toBe(k)
    expect(cacheKey({ ...base, prevTail: '...end' }, 'm')).not.toBe(k)
  })
})

describe('createTranslationCache', () => {
  const entry = { translation: '你好。', notes: [], model: 'm', promptVersion: 3 }

  it('未命中返回 undefined；set 后命中；flush 才写文件', () => {
    const c = createTranslationCache(file)
    expect(c.get('k')).toBeUndefined()
    expect(existsSync(file)).toBe(false)
    c.set('k', entry)
    expect(existsSync(file)).toBe(false)
    expect(c.get('k')).toEqual(entry)
    c.flush()
    expect(existsSync(file)).toBe(true)
    const onDisk = JSON.parse(readFileSync(file, 'utf8'))
    expect(onDisk.version).toBe(1)
    expect(onDisk.entries.k.translation).toBe('你好。')
    expect(c.stats().count).toBe(1)
  })

  it('重启后从磁盘读回', () => {
    const c = createTranslationCache(file)
    c.set('k', entry)
    c.flush()
    expect(createTranslationCache(file).get('k')).toEqual(entry)
  })

  it('文件损坏 → 空缓存，不抛错', () => {
    writeFileSync(file, '{broken', 'utf8')
    const c = createTranslationCache(file)
    expect(c.stats().count).toBe(0)
    c.set('k', entry)
    c.flush()
    expect(createTranslationCache(file).get('k')).toEqual(entry)
  })

  it('条目形状不对 → 视为未命中', () => {
    writeFileSync(file, JSON.stringify({ version: 1, entries: { bad: { translation: 1 } } }), 'utf8')
    expect(createTranslationCache(file).get('bad')).toBeUndefined()
  })

  it('没有改动时 flush 不创建文件', () => {
    createTranslationCache(file).flush()
    expect(existsSync(file)).toBe(false)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/main/services/translationCache.test.ts`
Expected: FAIL，`Failed to resolve import "./translationCache"`。

- [ ] **Step 3: 实现** `src/main/services/translationCache.ts`

```ts
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Note } from '@shared/types'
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
  stats(): { count: number }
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
    stats: () => ({ count: Object.keys(entries).length })
  }
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/main/services/translationCache.test.ts`
Expected: 7 个 PASS。

- [ ] **Step 5: 提交**

```powershell
git add -A; git commit -m "feat(main): 译文缓存——钥匙含提示词版本与模型，单 JSON 文件延迟落盘"
```

---

### Task 3: translate 通道接入缓存

**Files:**
- Modify: `src/main/ipc/translate.ts`
- Create: `src/main/ipc/translate.test.ts`
- Modify: `src/main/index.ts`

- [ ] **Step 1: 写失败测试** `src/main/ipc/translate.test.ts`

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { translateWithCache } from './translate'
import { cacheKey, type TranslationCache } from '../services/translationCache'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn() } }))
vi.mock('../services/llmClient', () => ({ translateParagraph: vi.fn() }))

import { translateParagraph } from '../services/llmClient'

const req = {
  bookId: 'b1',
  bookTitle: 'Book',
  chapterIndex: 0,
  chapterTitle: 'Ch1',
  paragraphIndex: 0,
  text: 'Hello.',
  prevTail: ''
}
const settings = {
  baseUrl: 'x',
  apiKey: 'sk-test',
  model: 'deepseek-flash',
  temperature: 0.3,
  timeoutMs: 1000,
  concurrency: 4
}
const fresh = { translation: '你好。', notes: [], model: 'deepseek-flash', promptVersion: 3 }

function fakeCache(): TranslationCache & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>()
  return {
    map,
    get: (k) => map.get(k) as never,
    set: (k, e) => void map.set(k, e),
    flush: () => {},
    stats: () => ({ count: map.size })
  }
}

describe('translateWithCache', () => {
  beforeEach(() => vi.clearAllMocks())

  it('未配置 key → CONFIG，不查缓存不调模型', async () => {
    await expect(
      translateWithCache(req, { ...settings, apiKey: ' ' }, fakeCache())
    ).rejects.toMatchObject({ code: 'CONFIG' })
    expect(translateParagraph).not.toHaveBeenCalled()
  })

  it('未命中 → 调模型 → 写缓存，cached=false', async () => {
    vi.mocked(translateParagraph).mockResolvedValue(fresh)
    const cache = fakeCache()
    const r = await translateWithCache(req, settings, cache)
    expect(r).toEqual({ ...fresh, cached: false })
    expect(cache.map.get(cacheKey(req, settings.model))).toEqual(fresh)
  })

  it('命中 → 直接返回，不调模型，cached=true', async () => {
    const cache = fakeCache()
    cache.set(cacheKey(req, settings.model), fresh)
    const r = await translateWithCache(req, settings, cache)
    expect(r).toEqual({ ...fresh, cached: true })
    expect(translateParagraph).not.toHaveBeenCalled()
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/main/ipc/translate.test.ts`
Expected: FAIL，`translateWithCache is not a function`。

- [ ] **Step 3: 实现** `src/main/ipc/translate.ts` 整体替换为

```ts
import { ipcMain } from 'electron'
import { IPC, type TranslateRequest, type TranslateResult } from '@shared/ipc-contract'
import type { LlmSettings, Translation } from '@shared/types'
import { appError } from '@shared/errors'
import { translateParagraph } from '../services/llmClient'
import { cacheKey, type TranslationCache } from '../services/translationCache'
import { wrap } from './wrap'

/**
 * 查缓存 → 命中直接返回；未命中 → 调模型 → 写缓存。
 * 不依赖 electron，可单测。切章后渲染层丢弃结果，但这里照常完成并写入缓存（FR-22）。
 */
export async function translateWithCache(
  req: TranslateRequest,
  settings: LlmSettings,
  cache: TranslationCache
): Promise<TranslateResult> {
  if (!settings.apiKey.trim()) throw appError('CONFIG', '尚未配置 API Key')
  const key = cacheKey(req, settings.model)
  const hit = cache.get(key)
  if (hit) return { ...hit, cached: true }
  const t: Translation = await translateParagraph(req, settings)
  cache.set(key, {
    translation: t.translation,
    notes: t.notes,
    model: t.model,
    promptVersion: t.promptVersion
  })
  return { ...t, cached: false }
}

/** 每次调用现读 settings，用户改完 settings.json 不用重启 */
export function registerTranslateHandlers(
  getSettings: () => LlmSettings,
  cache: TranslationCache
): void {
  ipcMain.handle(IPC.TRANSLATE_PARAGRAPH, (_e, req: TranslateRequest) =>
    wrap(() => translateWithCache(req, getSettings(), cache))
  )
}
```

- [ ] **Step 4: 接线** `src/main/index.ts`

import 区加：

```ts
import { createTranslationCache } from './services/translationCache'
```

`registerTranslateHandlers(...)` 那行替换为：

```ts
  const cache = createTranslationCache(join(userData, 'cache', 'translations.json'))
  registerTranslateHandlers(() => loadSettings(userData).llm, cache)
  app.on('will-quit', () => cache.flush())
```

- [ ] **Step 5: 全量验证**

Run: `npm run qa`
Expected: 全绿；新增 3 个 PASS。

- [ ] **Step 6: 提交**

```powershell
git add -A; git commit -m "feat(main): translate 通道先查缓存；退出时落盘"
```

---

### Task 4: 注释书内去重（纯函数）

**Files:**
- Create: `src/shared/core/notes.ts`
- Create: `src/shared/core/notes.test.ts`

- [ ] **Step 1: 写失败测试** `src/shared/core/notes.test.ts`

```ts
import { describe, it, expect } from 'vitest'
import { filterNewNotes } from './notes'

describe('filterNewNotes', () => {
  it('首次出现的术语保留并记入 seen；大小写不敏感', () => {
    const seen = new Set<string>()
    expect(filterNewNotes(seen, [{ term: 'the Widow', note: '道格拉斯寡妇' }])).toEqual([
      { term: 'the Widow', note: '道格拉斯寡妇' }
    ])
    expect(filterNewNotes(seen, [{ term: 'The widow', note: '重复' }])).toEqual([])
    expect([...seen]).toEqual(['the widow'])
  })
  it('空术语丢弃；同一段内重复只留第一条', () => {
    const seen = new Set<string>()
    const r = filterNewNotes(seen, [
      { term: '  ', note: '空' },
      { term: 'Pap', note: '爸爸' },
      { term: 'pap', note: '重复' }
    ])
    expect(r).toEqual([{ term: 'Pap', note: '爸爸' }])
  })
  it('不改输入数组', () => {
    const notes = [{ term: 'A', note: 'a' }]
    filterNewNotes(new Set(), notes)
    expect(notes).toHaveLength(1)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/shared/core/notes.test.ts`
Expected: FAIL，`Failed to resolve import "./notes"`。

- [ ] **Step 3: 实现** `src/shared/core/notes.ts`

```ts
import type { Note } from '../types'

/**
 * 书内注释去重（FR-16）：术语不区分大小写，只显示第一次出现的那条。
 * 调用方必须按阅读顺序（章 → 段）喂入，结果才与请求返回顺序无关。
 */
export function filterNewNotes(seen: Set<string>, notes: Note[]): Note[] {
  const kept: Note[] = []
  for (const n of notes) {
    const key = n.term.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    kept.push(n)
  }
  return kept
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/shared/core/notes.test.ts`
Expected: 3 个 PASS。

- [ ] **Step 5: 提交**

```powershell
git add -A; git commit -m "feat(shared): 注释书内去重纯函数 filterNewNotes"
```

---

### Task 5: store——并发 worker 池、缓存计数、按阅读顺序去重

**Files:**
- Modify: `src/renderer/src/stores/useReaderStore.ts`
- Modify: `src/renderer/src/stores/useReaderStore.test.ts`
- Modify: `src/renderer/src/features/reader/ReaderView.vue`（只用 `store.visible`）

- [ ] **Step 1: 改测试** `src/renderer/src/stores/useReaderStore.test.ts`

顶部 import 改为：

```ts
import type { AppError, Translation } from '@shared/types'
```

fixture 改为：

```ts
const configured = { configured: true, model: 'm', concurrency: 4, settingsPath: 'x' }
const serverError: AppError = { code: 'SERVER', message: 'boom', retryable: true }
const configError: AppError = { code: 'CONFIG', message: 'bad key', retryable: false }

const okTranslate = async (req: { text: string }): Promise<Translation & { cached: boolean }> => ({
  translation: `译 ${req.text}`,
  notes: [],
  model: 'm',
  promptVersion: 3,
  cached: false
})
```

`CONFIG 错误停止队列并显示横幅` 整个用例替换为：

```ts
  it('CONFIG 错误停止队列并显示横幅；其余进行中的段回到 idle', async () => {
    vi.mocked(translateApi.paragraph).mockRejectedValue(configError)
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.banner?.code).toBe('CONFIG'))
    // 并发 4：三段同时发出后才收到 CONFIG
    expect(translateApi.paragraph).toHaveBeenCalledTimes(3)
    expect(s.states[0]).toBe('error')
    expect(s.states[1]).toBe('idle')
    expect(s.states[2]).toBe('idle')
    expect(s.queueBusy).toBe(false)
    await s.retry(1)
    expect(translateApi.paragraph).toHaveBeenCalledTimes(3)
  })
```

文件末尾 `describe` 关闭前追加四个用例：

```ts
  it('并发数不超过设置值；段落按顺序取用', async () => {
    vi.mocked(settingsApi.status).mockResolvedValue({ ...configured, concurrency: 2 })
    let inFlight = 0
    let max = 0
    const started: string[] = []
    vi.mocked(translateApi.paragraph).mockImplementation(async (req) => {
      inFlight++
      max = Math.max(max, inFlight)
      started.push(req.text)
      await new Promise((r) => setTimeout(r, 5))
      inFlight--
      return { translation: `译 ${req.text}`, notes: [], model: 'm', promptVersion: 3, cached: false }
    })
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(3))
    expect(max).toBe(2)
    expect(started).toEqual(['p0', 'p1', 'p2'])
  })

  it('缓存命中计入 cachedCount，重复打开同一章不再等待', async () => {
    vi.mocked(translateApi.paragraph).mockImplementation(async (req) => ({
      translation: `译 ${req.text}`,
      notes: [],
      model: 'm',
      promptVersion: 3,
      cached: true
    }))
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(3))
    expect(s.cachedCount).toBe(3)
    s.next()
    await vi.waitFor(() => expect(s.done).toBe(1))
    expect(s.cachedCount).toBe(1)
  })

  it('同一术语在书内只显示一次，与返回顺序无关', async () => {
    vi.mocked(translateApi.paragraph).mockImplementation(async (req) => {
      const notes =
        req.text === 'p0'
          ? [{ term: 'the Widow', note: '寡妇' }]
          : [{ term: 'The widow', note: '重复' }, { term: 'Pap', note: '爸爸' }]
      // p0 故意最后返回
      await new Promise((r) => setTimeout(r, req.text === 'p0' ? 15 : 1))
      return { translation: `译 ${req.text}`, notes, model: 'm', promptVersion: 3, cached: false }
    })
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(3))
    expect(s.visible[0]?.notes.map((n) => n.term)).toEqual(['the Widow'])
    expect(s.visible[1]?.notes.map((n) => n.term)).toEqual(['Pap'])
    expect(s.visible[2]?.notes.map((n) => n.term)).toEqual(['Pap'])
  })

  it('换书后去重记录清空', async () => {
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(3))
    expect(Object.keys(s.allTranslations)).toEqual(['0'])
    vi.mocked(bookApi.open).mockResolvedValue({ ...meta, id: 'b2' })
    await s.openBook()
    await vi.waitFor(() => expect(s.book?.id).toBe('b2'))
    expect(s.allTranslations).toEqual({})
  })
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/renderer/src/stores/useReaderStore.test.ts`
Expected: FAIL——`cachedCount` / `visible` 不存在，CONFIG 用例调用次数不符。

- [ ] **Step 3: 实现** `src/renderer/src/stores/useReaderStore.ts` 整体替换为

```ts
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type {
  AppError,
  BookMeta,
  Chapter,
  ParaState,
  SettingsStatus,
  Translation
} from '@shared/types'
import { clampConcurrency } from '@shared/core/concurrency'
import { filterNewNotes } from '@shared/core/notes'
import { bookApi, settingsApi, translateApi } from '@renderer/api'

/**
 * 阅读页状态。bet②：worker 池并发翻译 + 缓存计数 + 注释按阅读顺序去重。
 * 规则：切章或遇到不可重试错误时 runToken+1，所有旧队列的异步结果因 token 不匹配而被丢弃
 *（主进程那边照常把结果写进缓存，所以切换章节不浪费已发出的请求）。
 */
export const useReaderStore = defineStore('reader', () => {
  const book = ref<BookMeta | null>(null)
  const chapterIndex = ref(0)
  const chapter = ref<Chapter | null>(null)
  const translations = ref<Record<number, Translation>>({})
  const states = ref<Record<number, ParaState>>({})
  const errors = ref<Record<number, AppError>>({})
  const settings = ref<SettingsStatus | null>(null)
  /** 本章缓存命中数 */
  const cachedCount = ref(0)
  /** 本书本次会话翻过的全部译文：章号 → 段号 → Translation。去重按它的顺序算 */
  const allTranslations = ref<Record<number, Record<number, Translation>>>({})
  /** 不可重试的错误：显示横幅并停止整条队列 */
  const banner = ref<AppError | null>(null)
  /** 打开书 / 加载章节失败的一次性提示 */
  const notice = ref<AppError | null>(null)
  const queueBusy = ref(false)
  let runToken = 0

  const canPrev = computed(() => chapterIndex.value > 0)
  const canNext = computed(() => !!book.value && chapterIndex.value < book.value.chapterCount - 1)
  const total = computed(() => chapter.value?.paragraphs.length ?? 0)
  const done = computed(() => Object.values(states.value).filter((s) => s === 'ready').length)

  /**
   * 当前章实际显示的译文：注释按「章 → 段」顺序去过重。
   * 早段的译文晚到时，后段里同术语的注释会自动消失——这是正确行为，不是 bug。
   */
  const visible = computed<Record<number, Translation>>(() => {
    const seen = new Set<string>()
    const out: Record<number, Translation> = {}
    const chapterNos = Object.keys(allTranslations.value)
      .map(Number)
      .sort((a, b) => a - b)
    for (const ci of chapterNos) {
      const paras = allTranslations.value[ci] ?? {}
      const paraNos = Object.keys(paras).map(Number).sort((a, b) => a - b)
      for (const pi of paraNos) {
        const t = paras[pi]
        if (!t) continue
        const notes = filterNewNotes(seen, t.notes)
        if (ci === chapterIndex.value) out[pi] = notes.length === t.notes.length ? t : { ...t, notes }
      }
    }
    return out
  })

  const setState = (i: number, s: ParaState): void => {
    states.value = { ...states.value, [i]: s }
  }

  async function loadSettings(): Promise<void> {
    settings.value = await settingsApi.status()
  }

  async function openBook(): Promise<void> {
    notice.value = null
    if (!settings.value) await loadSettings()
    const meta = await bookApi.open()
    if (!meta) return
    if (meta.id !== book.value?.id) allTranslations.value = {}
    book.value = meta
    await loadChapter(0)
  }

  async function loadChapter(i: number): Promise<void> {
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
    } catch (e) {
      if (token !== runToken) return
      notice.value = e as AppError
      return
    }
    void translateAll(0, token)
  }

  /** 从 start 起：先向后再向前；开 N 个 worker 轮流从队列取段，N = 设置的并发数（1–8） */
  async function translateAll(start: number, token = ++runToken): Promise<void> {
    const ch = chapter.value
    const meta = book.value
    if (!ch || !meta || !settings.value?.configured) return
    const n = ch.paragraphs.length
    const queue = [
      ...Array.from({ length: n - start }, (_, k) => start + k),
      ...Array.from({ length: start }, (_, k) => k)
    ]
    queueBusy.value = true
    const workerCount = Math.min(clampConcurrency(settings.value.concurrency), queue.length)
    const worker = async (): Promise<void> => {
      while (queue.length) {
        if (token !== runToken) return
        const i = queue.shift()
        if (i === undefined) return
        await translateOne(i, token)
      }
    }
    try {
      await Promise.all(Array.from({ length: workerCount }, worker))
    } finally {
      if (token === runToken) queueBusy.value = false
    }
  }

  async function translateOne(i: number, token = runToken): Promise<void> {
    const ch = chapter.value
    const meta = book.value
    if (!ch || !meta || translations.value[i] || states.value[i] === 'loading') return
    setState(i, 'loading')
    try {
      const { cached, ...t } = await translateApi.paragraph({
        bookId: meta.id,
        bookTitle: meta.title,
        chapterIndex: ch.index,
        chapterTitle: ch.title,
        paragraphIndex: i,
        text: ch.paragraphs[i].text,
        prevTail: ch.paragraphs[i - 1]?.text.slice(-200) ?? ''
      })
      if (token !== runToken) return
      translations.value = { ...translations.value, [i]: t }
      allTranslations.value = {
        ...allTranslations.value,
        [ch.index]: { ...(allTranslations.value[ch.index] ?? {}), [i]: t }
      }
      if (cached) cachedCount.value++
      setState(i, 'ready')
    } catch (e) {
      if (token !== runToken) return
      const err = e as AppError
      errors.value = { ...errors.value, [i]: err }
      setState(i, 'error')
      if (!err.retryable) {
        banner.value = err
        runToken++
        queueBusy.value = false
        // 其他 worker 的结果会被 token 挡掉，这里把它们脚下的 loading 收回 idle
        const reset: Record<number, ParaState> = {}
        for (const [k, s] of Object.entries(states.value)) reset[+k] = s === 'loading' ? 'idle' : s
        states.value = reset
      }
    }
  }

  async function retry(i: number): Promise<void> {
    if (banner.value || states.value[i] !== 'error') return
    await translateOne(i)
  }

  function prev(): void {
    if (canPrev.value) void loadChapter(chapterIndex.value - 1)
  }

  function next(): void {
    if (canNext.value) void loadChapter(chapterIndex.value + 1)
  }

  /** 跳到任意章；越界或已在当前章则不动 */
  function goTo(i: number): void {
    const n = book.value?.chapterCount ?? 0
    if (i < 0 || i >= n || i === chapterIndex.value) return
    void loadChapter(i)
  }

  return {
    book,
    chapterIndex,
    chapter,
    translations,
    visible,
    allTranslations,
    states,
    errors,
    settings,
    cachedCount,
    banner,
    notice,
    queueBusy,
    canPrev,
    canNext,
    total,
    done,
    loadSettings,
    openBook,
    retry,
    prev,
    next,
    goTo
  }
})
```

`src/renderer/src/features/reader/ReaderView.vue` 里 `:translation="store.translations[p.index]"` 改为 `:translation="store.visible[p.index]"`。

- [ ] **Step 4: 跑 store 测试确认通过**

Run: `npx vitest run src/renderer/src/stores/useReaderStore.test.ts`
Expected: 11 个 PASS。

- [ ] **Step 5: 提交**

```powershell
git add -A; git commit -m "feat(renderer): 并发 worker 池、缓存计数、注释按阅读顺序去重"
```

---

### Task 6: 状态栏显示缓存命中

**Files:**
- Modify: `src/renderer/src/features/reader/StatusBar.vue`
- Modify: `src/renderer/src/features/reader/ReaderView.vue`
- Create: `src/renderer/src/features/reader/StatusBar.test.ts`

- [ ] **Step 1: 写失败测试** `src/renderer/src/features/reader/StatusBar.test.ts`

```ts
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import StatusBar from './StatusBar.vue'

const base = { done: 1, total: 3, model: 'deepseek-flash', busy: true, configured: true, settingsPath: '' }

describe('StatusBar', () => {
  it('进行中显示进度；有缓存命中时附带数量', () => {
    expect(mount(StatusBar, { props: { ...base, cached: 0 } }).text()).toBe(
      '已译 1 / 3 段 · deepseek-flash'
    )
    expect(mount(StatusBar, { props: { ...base, cached: 2 } }).text()).toBe(
      '已译 1 / 3 段 · 缓存 2 · deepseek-flash'
    )
  })
  it('全部完成显示完成文案；无命中不显示缓存', () => {
    const done = { ...base, done: 3, busy: false }
    expect(mount(StatusBar, { props: { ...done, cached: 3 } }).text()).toBe(
      '本章翻译完成 · 缓存 3 段 · deepseek-flash'
    )
    expect(mount(StatusBar, { props: { ...done, cached: 0 } }).text()).toBe(
      '本章翻译完成 · deepseek-flash'
    )
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/renderer/src/features/reader/StatusBar.test.ts`
Expected: FAIL（文案不含"缓存"）。

- [ ] **Step 3: 实现** `StatusBar.vue` 的 props 与模板

```ts
defineProps<{
  done: number
  total: number
  cached: number
  model: string
  busy: boolean
  configured: boolean
  settingsPath: string
}>()
```

```html
    <span v-else-if="done >= total"
      >本章翻译完成{{ cached ? ` · 缓存 ${cached} 段` : '' }} · {{ model }}</span
    >
    <span v-else
      >已译 {{ done }} / {{ total }} 段{{ cached ? ` · 缓存 ${cached}` : '' }} · {{ model
      }}{{ busy ? '' : ' · 已暂停' }}</span
    >
```

`ReaderView.vue` 的 `<StatusBar>` 加 `:cached="store.cachedCount"`。

- [ ] **Step 4: 全量验证**

Run: `npm run qa`
Expected: 全绿。

- [ ] **Step 5: 提交**

```powershell
git add -A; git commit -m "feat(renderer): 状态栏显示缓存命中数"
```

---

### Task 7: 文档同步

**Files:**
- Modify: `docs/prototype/bet1-ugly-version/spec.md`
- Modify: `README.md`
- Modify: `.pm-wiki/log.md`
- Create: `.pm-wiki/decisions/bet2-dedup-at-render.md`

- [ ] **Step 1: spec.md**

§0 切片表把 bet② 一列的 ✅ 标出对应行已完成的语义不变（表本身不改）。改三处契约描述：
- §3 表 `translate:paragraph` 出参改 `TranslateResult`（= `Translation & { cached: boolean }`），说明改"主进程查缓存 → 命中返回 / 未命中调 LLM 并写缓存"；`settings:status` 出参说明加"含 concurrency"。
- §5 新增 `5.4 translationCache.ts`：钥匙公式、文件位置 `userData/cache/translations.json`、`{ version: 1, entries }`、延迟 300ms 落盘 + `will-quit` 时 flush、损坏按空缓存。
- §6.1 `translateAll` 描述改"worker 池并发 = settings.concurrency（1–8）"，加 `visible` / `allTranslations` / `cachedCount` 三个状态与去重规则一句话。

- [ ] **Step 2: README.md**

功能列表加"译文本地缓存（重复打开不花钱）""并发 4""注释书内去重"；隐私/数据说明加缓存文件位置与"删除该文件即清空缓存"。

- [ ] **Step 3: 决策记录** `.pm-wiki/decisions/bet2-dedup-at-render.md`

```markdown
# bet②：注释去重在渲染时做，不写回缓存

日期：2026-11-27

## 背景
FR-16 要求同一术语在书内只显示一次。bet② 引入并发后，段落译文的到达顺序不再等于阅读顺序。

## 决定
- 缓存里存模型返回的原始注释；去重由 store 的 computed `visible` 按「章 → 段」顺序用 `filterNewNotes` 过滤。
- 去重范围 = 本次会话内已翻过的章；跨会话记忆归 bet④（进度记忆）。

## 备选与否决理由
- 主进程按到达顺序去重并写回缓存：结果依赖网络快慢，先到的那段"抢到"注释，不稳定；且缓存被阅读路径污染。
- 渲染层按到达顺序去重：同样不稳定。

## 后果
早段译文晚到时，后段同术语注释会消失一次（正确）。去重每次重算 O(本书注释数)，几千条量级可忽略。
```

- [ ] **Step 4: log.md 追加 bet② 执行记录**（Task 列表、测试数、与计划的偏差）。

- [ ] **Step 5: 提交**

```powershell
git add -A; git commit -m "docs: bet② 契约同步、README、决策与日志"
```

---

## 自审

- **Spec 覆盖**：FR-15 并发（Task 1 clamp + Task 5 worker）✅；FR-16 去重（Task 4 + Task 5 visible）✅；FR-17 缓存（Task 2 + Task 3）✅；FR-21 进度（Task 5 cachedCount + Task 6）✅；FR-22 切章中断（既有 runToken + Task 3 注释说明，主进程写缓存天然成立）✅；FR-18 重试（bet① 已有，不变）✅。
- **占位符**：无。
- **类型一致**：`TranslateResult`（Task 1）→ Task 3 返回、Task 5 解构 `cached`；`SettingsStatus.concurrency`（Task 1）→ Task 5 使用；`filterNewNotes(seen, notes)`（Task 4）→ Task 5；`TranslationCache` 四方法（Task 2）→ Task 3 假缓存实现齐全。
- **刻意不做**：缓存管理 UI / 清空按钮（FR-26，bet③）；并发调节 UI（bet③ 设置页，当前改 settings.json 即生效）；跨会话去重（bet④）。
