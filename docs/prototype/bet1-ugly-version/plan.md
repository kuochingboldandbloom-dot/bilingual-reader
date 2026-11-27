# bet①「丑版本」实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use pm-executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 跑起一个 Electron 窗口，能打开一本 .txt / .md 书，左侧原文右侧译文逐段对齐，译文由 DeepSeek（OpenAI 兼容接口）顺序生成并带语境注释；失败可重试、未配置 key 有引导。
**Architecture:** Electron 三进程 + `src/shared` 纯逻辑层。主进程读文件、调模型；渲染进程只经 `renderer/api` 调 IPC；所有跨进程返回统一结果包 `{ ok, value | error }`。
**Tech Stack:** electron-vite 6 + Electron 45 + Vue 3.5 + TypeScript + Pinia；Vitest 5 + @vue/test-utils + jsdom。无 UI 库。
**Input Spec:** `docs/prototype/bet1-ugly-version/spec.md`

**与 pm-skills 默认流程的偏差（已定）**：本计划 GREEN 阶段写**真实最小实现**而不是 stub——设计文档 §15 规定 bet① 结束必须"用一本真实 TXT 读一章"。bet②–⑤ 的模块在本计划里连文件都不创建（YAGNI）。

**全局约定**

- 项目根：`D:\豆包工作\个人项目\personal program\bilingual-reader`，下文相对路径以此为根。路径含中文与空格，Task 0 Step 7 有应对。
- 所有命令在 PowerShell 7 执行。`npm run qa` = `typecheck + lint + lint:arch + test`，每个 Task 结束必须全绿再提交。
- 测试文件与被测文件同目录，命名 `*.test.ts`；组件测试文件首行 `// @vitest-environment jsdom`。
- 提交信息：`<type>(<scope>): <中文描述>`，type 取 feat / test / chore / fix / docs。
- 改模板已有文件时，以仓库里的**实际文件**为准对照本文的"目标内容"；本文给的是完整目标内容，不是 diff。

---

### Task 0: 脚手架（官方 electron-vite vue-ts 模板）

**Files:**
- Create: 应用骨架（`package.json`、`src/`、`electron.vite.config.ts`、`tsconfig.*.json`、`eslint.config.mjs`、`resources/`）
- Modify: `.gitignore`

- [ ] **Step 1: 设镜像（避免 Electron 二进制下载卡住）**

```powershell
npm config set registry https://registry.npmmirror.com
$env:ELECTRON_MIRROR = "https://npmmirror.com/mirrors/electron/"
```
每次新开终端都要重设 `$env:ELECTRON_MIRROR`（或写入用户环境变量）。

- [ ] **Step 2: 在临时目录生成模板（项目根已有 docs/spikes，不能直接生成到根）**

```powershell
cd "D:\豆包工作\个人项目\personal program\bilingual-reader"
npm create @quick-start/electron@latest .scaffold-tmp -- --template vue-ts
```
Expected: 出现 `.scaffold-tmp/package.json`。若命令进入交互选择，选 `Vue` → `TypeScript`。**不要**用 `create-electron-vite` 包（同名的非官方模板）。

- [ ] **Step 3: 模板文件移到项目根**

```powershell
Get-ChildItem .scaffold-tmp -Force | Where-Object { $_.Name -notin '.git','.gitignore' } | Move-Item -Destination .
Remove-Item .scaffold-tmp -Recurse -Force
```
Expected: 根目录出现 `src/main/index.ts`、`src/preload/index.ts`、`src/renderer/index.html`、`electron.vite.config.ts`。

- [ ] **Step 4: .gitignore 追加（已有同名条目则跳过）**

```
node_modules/
out/
dist/
.scaffold-tmp/
```

- [ ] **Step 5: 安装并首次启动**

```powershell
npm install
npm run dev
```
Expected: 弹出 Electron 窗口显示模板首页。关闭窗口，终端进程退出。

- [ ] **Step 6: 看一眼后面要改的模板文件**

```powershell
Get-Content package.json, electron.vite.config.ts, src\main\index.ts, tsconfig.node.json, tsconfig.web.json
```
Expected: `scripts` 含 `dev / build / typecheck / lint`；`tsconfig.web.json` 有 `@renderer/*` 别名。记下 `tsconfig.*.json` 所在目录层级（Task 1 算相对路径用）。

- [ ] **Step 7: 仅当 Step 5 因中文/空格路径报错时执行**

```powershell
subst B: "D:\豆包工作\个人项目\personal program\bilingual-reader"
cd B:\
npm run dev
```
此后所有命令在 `B:\` 下执行，并在 `.pm-wiki/constraints/` 记一笔"项目以 B: 盘符开发"。

- [ ] **Step 8: 提交**

```powershell
git add -A
git commit -m "chore(scaffold): 官方 electron-vite vue-ts 模板"
```

---

### Task 1: 别名 @shared、Vitest、架构检查脚本

**Files:**
- Modify: `electron.vite.config.ts`、`tsconfig.node.json`、`tsconfig.web.json`、`package.json`
- Create: `vitest.config.ts`、`scripts/check-arch.mjs`

- [ ] **Step 1: 写架构检查脚本**

`scripts/check-arch.mjs`：

```js
// 依赖方向 + 色值规范检查。规则来源：docs/prototype/bet1-ugly-version/spec.md §1、§6.3
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const files = []
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p)
    else if (/\.(ts|vue|css)$/.test(p) && !p.endsWith('.test.ts')) files.push(p)
  }
}
walk('src')

const problems = []
const norm = (p) => p.replace(/\\/g, '/')
for (const file of files) {
  const src = readFileSync(file, 'utf8')
  const p = norm(file)
  if (p.startsWith('src/renderer/') && !p.includes('/renderer/src/api/') && /window\.api\./.test(src)) {
    problems.push(`${p}: 只有 renderer/src/api/ 可以访问 window.api`)
  }
  if (p.startsWith('src/renderer/') && /from ['"](electron|src\/(main|preload))/.test(src)) {
    problems.push(`${p}: renderer 不能 import electron / main / preload`)
  }
  if (p.startsWith('src/main/') && /from ['"][^'"]*renderer\//.test(src)) {
    problems.push(`${p}: main 不能 import renderer`)
  }
  if (p.startsWith('src/shared/') && (/from ['"](electron|fs|path|os|node:[a-z]+)['"]/.test(src) || /\bwindow\.|\bdocument\./.test(src))) {
    problems.push(`${p}: shared 不能依赖 Electron / Node / 浏览器 API`)
  }
  const styleOnly = p.endsWith('.vue') ? src.replace(/<script[\s\S]*?<\/script>/g, '') : src
  if ((p.endsWith('.vue') || (p.endsWith('.css') && !p.endsWith('tokens.css'))) && /#[0-9a-fA-F]{3,8}\b/.test(styleOnly)) {
    problems.push(`${p}: 不能写色值，颜色只能用 var(--xxx)；色值只允许出现在 tokens.css`)
  }
}

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
console.log(`lint:arch ok (${files.length} files)`)
```

- [ ] **Step 2: 验证脚本能抓问题**

Run: `node scripts/check-arch.mjs` → Expected: `lint:arch ok (N files)`，exit 0。
临时在 `src/renderer/src/App.vue` 的 `<style>` 里加 `color: #123456;` 再跑 → Expected: 报 `不能写色值`，exit 1。删掉这一行。

- [ ] **Step 3: electron.vite.config.ts 目标内容**

```ts
import { resolve } from 'path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import vue from '@vitejs/plugin-vue'

const alias = { '@shared': resolve('src/shared') }

export default defineConfig({
  main: { resolve: { alias }, plugins: [externalizeDepsPlugin()] },
  preload: { resolve: { alias }, plugins: [externalizeDepsPlugin()] },
  renderer: {
    resolve: { alias: { ...alias, '@renderer': resolve('src/renderer/src') } },
    plugins: [vue()]
  }
})
```

- [ ] **Step 4: 两个 tsconfig 的 compilerOptions.paths 加 `@shared`**

`tsconfig.node.json` 与 `tsconfig.web.json` 都加一条 `"@shared/*": ["<到 src/shared 的相对路径>/*"]`。tsconfig 在根目录时写 `"src/shared/*"`；在 `tsconfig/` 子目录时写 `"../src/shared/*"`。保留模板已有的 `@renderer/*`。以 `npm run typecheck` 通过为准。

- [ ] **Step 5: 安装测试依赖并写 Vitest 配置**

```powershell
npm install -D vitest @vue/test-utils jsdom
```

`vitest.config.ts`：

```ts
import { resolve } from 'path'
import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  resolve: {
    alias: { '@shared': resolve('src/shared'), '@renderer': resolve('src/renderer/src') }
  },
  plugins: [vue()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts']
  }
})
```

- [ ] **Step 6: package.json 的 scripts 加入（保留模板原有脚本）**

```json
"test": "vitest run --passWithNoTests",
"lint:arch": "node scripts/check-arch.mjs",
"qa": "npm run typecheck && npm run lint && npm run lint:arch && npm test"
```

- [ ] **Step 7: 验证**

Run: `npm run qa`
Expected: typecheck、lint、lint:arch 通过；vitest 输出 `No test files found`；exit 0。

- [ ] **Step 8: 同步开发技能里的旧变量名**

把 `.user_skills/electron-vue-desktop-dev/references/ui-design.md` 第 4 节的 tokens 示例替换为 Task 11 的 `tokens.css` 内容，并删掉"每个段落对包含：序号"里的"序号"（评审已去掉段号）。

- [ ] **Step 9: 提交**

```powershell
git add -A
git commit -m "chore(tooling): @shared 别名、Vitest、架构与色值检查脚本"
```

---

### Task 2: 类型、错误工厂、文本与编码（shared）

**Files:**
- Create: `src/shared/types.ts`、`src/shared/errors.ts`、`src/shared/errors.test.ts`、`src/shared/core/text.ts`、`src/shared/core/text.test.ts`、`src/shared/core/encoding.ts`、`src/shared/core/encoding.test.ts`

- [ ] **Step 1: 写失败测试**

`src/shared/core/text.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { stripBom, normalizeNewlines } from './text'

describe('stripBom', () => {
  it('去掉开头的 UTF-8 BOM', () => {
    expect(stripBom('\uFEFFHello')).toBe('Hello')
  })
  it('中间的 BOM 不动，无 BOM 原样返回', () => {
    expect(stripBom('a\uFEFFb')).toBe('a\uFEFFb')
    expect(stripBom('plain')).toBe('plain')
  })
})

describe('normalizeNewlines', () => {
  it('CRLF 与 CR 都变成 LF', () => {
    expect(normalizeNewlines('a\r\nb\rc\nd')).toBe('a\nb\nc\nd')
  })
})
```

`src/shared/core/encoding.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { decodeBuffer } from './encoding'

describe('decodeBuffer', () => {
  it('合法 UTF-8 按 UTF-8 解码', () => {
    expect(decodeBuffer(new TextEncoder().encode('héllo 中文'))).toBe('héllo 中文')
  })
  it('非法 UTF-8 回退到 GB18030', () => {
    // "中文" 的 GB18030 编码是 D6 D0 CE C4，不是合法 UTF-8
    expect(decodeBuffer(new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]))).toBe('中文')
  })
})
```

`src/shared/errors.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { appError, isAppError } from './errors'

describe('appError', () => {
  it('网络类错误可重试，其余不可重试', () => {
    expect(appError('RATE_LIMIT', 'x').retryable).toBe(true)
    expect(appError('SERVER', 'x').retryable).toBe(true)
    expect(appError('NETWORK', 'x').retryable).toBe(true)
    expect(appError('CONFIG', 'x').retryable).toBe(false)
    expect(appError('FILE_EMPTY', 'x').retryable).toBe(false)
  })
  it('保留 status 并可被 isAppError 识别', () => {
    const e = appError('CONFIG', 'bad key', 401)
    expect(e.status).toBe(401)
    expect(isAppError(e)).toBe(true)
    expect(isAppError(new Error('x'))).toBe(false)
    expect(isAppError(null)).toBe(false)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/shared` → Expected: FAIL，`Failed to resolve import "./text"` 等。

- [ ] **Step 3: 实现**

`src/shared/types.ts`：

```ts
export type BookFormat = 'txt' | 'md' | 'epub'
export type ParaState = 'idle' | 'loading' | 'ready' | 'error'

export interface Note {
  term: string
  note: string
}

export interface Translation {
  translation: string
  notes: Note[]
  model: string
  promptVersion: number
}

export interface Paragraph {
  index: number
  text: string
}

export interface ChapterMeta {
  index: number
  title: string
  paragraphCount: number
}

/** 下发给渲染进程的书的元信息，不含正文 */
export interface BookMeta {
  id: string
  title: string
  format: BookFormat
  chapterCount: number
  chapters: ChapterMeta[]
}

/** 只存在于主进程内存 */
export interface Book extends BookMeta {
  filePath: string
  chapterBodies: Paragraph[][]
}

export interface Chapter {
  index: number
  title: string
  paragraphs: Paragraph[]
}

export interface LlmSettings {
  baseUrl: string
  model: string
  apiKey: string
  temperature: number
  timeoutMs: number
  concurrency: number
}

export interface Settings {
  llm: LlmSettings
}

export const DEFAULT_SETTINGS: Settings = {
  llm: {
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    apiKey: '',
    temperature: 0.3,
    timeoutMs: 30000,
    concurrency: 4
  }
}

/** 给渲染进程看的配置状态：永远不含 apiKey */
export interface SettingsStatus {
  configured: boolean
  model: string
  settingsPath: string
}

export type ErrorCode =
  | 'FILE_NOT_FOUND'
  | 'FILE_EMPTY'
  | 'FILE_UNREADABLE'
  | 'CONFIG'
  | 'NETWORK'
  | 'RATE_LIMIT'
  | 'SERVER'
  | 'BAD_OUTPUT'

export interface AppError {
  code: ErrorCode
  message: string
  retryable: boolean
  status?: number
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: AppError }
```

`src/shared/errors.ts`：

```ts
import type { AppError, ErrorCode } from './types'

const RETRYABLE: ReadonlySet<ErrorCode> = new Set(['RATE_LIMIT', 'SERVER', 'NETWORK'])

export function appError(code: ErrorCode, message: string, status?: number): AppError {
  return { code, message, retryable: RETRYABLE.has(code), ...(status !== undefined ? { status } : {}) }
}

export function isAppError(e: unknown): e is AppError {
  if (typeof e !== 'object' || e === null) return false
  const c = e as AppError
  return typeof c.code === 'string' && typeof c.message === 'string' && typeof c.retryable === 'boolean'
}
```

`src/shared/core/text.ts`：

```ts
export function stripBom(s: string): string {
  return s.charCodeAt(0) === 0xfeff ? s.slice(1) : s
}

export function normalizeNewlines(s: string): string {
  return s.replace(/\r\n?/g, '\n')
}
```

`src/shared/core/encoding.ts`：

```ts
/** 先按 UTF-8 严格解码，失败回退 GB18030。TextDecoder 在 Node 与浏览器都是内置，不引入依赖。 */
export function decodeBuffer(buf: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('gb18030').decode(buf)
  }
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/shared` → Expected: 3 个文件 7 个用例 PASS。

- [ ] **Step 5: 提交**

```powershell
git add src/shared
git commit -m "feat(shared): 类型、错误工厂、BOM/换行、UTF-8/GB18030 解码"
```

---

### Task 3: 超长段落按句切分（含无丢失不变量）

**Files:**
- Create: `src/shared/core/splitLong.ts`、`src/shared/core/splitLong.test.ts`

- [ ] **Step 1: 写失败测试**

`src/shared/core/splitLong.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { splitLong } from './splitLong'

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()

describe('splitLong', () => {
  it('不超过上限的段落原样返回', () => {
    expect(splitLong('short text', 700)).toEqual(['short text'])
  })

  it('按句末标点合并成不超过上限的片段，且不丢字', () => {
    const sentence = 'Such were the extremes of emotion that Mr. Ramsay excited in his children’s breasts (James thought), but also with some secret conceit. '
    const text = sentence.repeat(6)
    const pieces = splitLong(text, 700)
    expect(pieces.length).toBeGreaterThan(1)
    for (const p of pieces) expect(p.length).toBeLessThanOrEqual(700)
    expect(squash(pieces.join(' '))).toBe(squash(text))
  })

  it('700 字内没有句末标点时在空格处硬切，仍不丢字', () => {
    const text = Array.from({ length: 150 }, (_, i) => `word${i}`).join(' ')
    const pieces = splitLong(text, 700)
    expect(pieces.length).toBeGreaterThan(1)
    for (const p of pieces) expect(p.length).toBeLessThanOrEqual(700)
    expect(squash(pieces.join(' '))).toBe(squash(text))
  })

  it('含引号与右括号的句子不会被整句吞掉（spike 期间的真实 bug）', () => {
    const text = '“The atheist,” they called him; “the little atheist.” Rose mocked him; Prue mocked him. ' + 'x'.repeat(700) + '.'
    const pieces = splitLong(text, 700)
    expect(squash(pieces.join(' '))).toBe(squash(text))
    expect(pieces.join(' ')).toContain('Rose mocked him')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/shared/core/splitLong.test.ts` → Expected: FAIL，模块找不到。

- [ ] **Step 3: 实现（移植自 spikes/lib/epub.mjs 的无丢失版本）**

`src/shared/core/splitLong.ts`：

```ts
export const MAX_PARA_LEN = 700

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()

/**
 * 把超过 maxLen 的段落在句边界处切开。
 * 关键性质：不跳过任何字符。匹配是惰性的，每个片段要么停在"句末标点 + 闭合引号/括号 + 空白"，
 * 要么一直到文本末尾，所以不会像排除型字符类那样遇到 ")" "”" 就把整句吞掉。
 */
export function splitLong(text: string, maxLen: number = MAX_PARA_LEN): string[] {
  if (text.length <= maxLen) return [text]

  const sentences = text.match(/.+?(?:[.!?…]+[”"’)\]]*(?=\s|$)|$)/gs) ?? [text]
  if (squash(sentences.join(' ')) !== squash(text)) {
    // 兜底：宁可切断句子也不能丢字
    const out: string[] = []
    for (let i = 0; i < text.length; i += maxLen) out.push(squash(text.slice(i, i + maxLen)))
    return out
  }

  const out: string[] = []
  let cur = ''
  for (const s of sentences) {
    const t = squash(s)
    if (!t) continue
    if (cur && cur.length + 1 + t.length > maxLen) {
      out.push(cur)
      cur = t
    } else {
      cur = cur ? `${cur} ${t}` : t
    }
  }
  if (cur) out.push(cur)

  // 单句本身超长（意识流 / 对话密集）→ 在中间最近的空格处硬切
  const hard = (piece: string): string[] => {
    if (piece.length <= maxLen) return [piece]
    const cut = piece.lastIndexOf(' ', Math.floor(piece.length / 2))
    return cut > 0 ? [piece.slice(0, cut), ...hard(piece.slice(cut + 1))] : [piece]
  }
  return out.flatMap(hard)
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/shared/core/splitLong.test.ts` → Expected: 4 个用例 PASS。

- [ ] **Step 5: 提交**

```powershell
git add src/shared/core/splitLong.ts src/shared/core/splitLong.test.ts
git commit -m "feat(shared): 超长段落按句切分，带无丢失不变量测试"
```

---

### Task 4: TXT / MD 分章与切段（shared）

**Files:**
- Create: `src/shared/core/parsePlainText.ts`、`src/shared/core/parsePlainText.test.ts`

- [ ] **Step 1: 写失败测试**

`src/shared/core/parsePlainText.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { parsePlainText } from './parsePlainText'

describe('parsePlainText · TXT', () => {
  it('按 Chapter 标题分章，处理 BOM 与 CRLF，空行切段', () => {
    const raw = '\uFEFFCHAPTER I\r\n\r\nPara one.\r\n\r\nPara two.\r\n\r\nChapter 2\r\n\r\nPara three.\r\n'
    const chapters = parsePlainText(raw, 'txt')
    expect(chapters.map((c) => c.title)).toEqual(['CHAPTER I', 'Chapter 2'])
    expect(chapters[0].paragraphs.map((p) => p.text)).toEqual(['Para one.', 'Para two.'])
    expect(chapters[1].paragraphs).toEqual([{ index: 0, text: 'Para three.' }])
    expect(chapters[1].index).toBe(1)
  })

  it('首章标题之前的内容归入「前言」', () => {
    const raw = 'Copyright 2020\n\nSomeone\n\nChapter 1\n\nBody.'
    const chapters = parsePlainText(raw, 'txt')
    expect(chapters.map((c) => c.title)).toEqual(['前言', 'Chapter 1'])
    expect(chapters[0].paragraphs.map((p) => p.text)).toEqual(['Copyright 2020', 'Someone'])
  })

  it('正文中以 book/part 开头的普通句子不会被当成标题', () => {
    const raw = 'Chapter 1\n\nBook by the name of Tom Sawyer was written by Mr. Mark Twain.\n\nPart of it was true.'
    const chapters = parsePlainText(raw, 'txt')
    expect(chapters).toHaveLength(1)
    expect(chapters[0].paragraphs).toHaveLength(2)
  })

  it('没有标题但有 3 个以上连续空行时按空行分节', () => {
    const raw = 'first section\n\n\n\n\nsecond section'
    const chapters = parsePlainText(raw, 'txt')
    expect(chapters.map((c) => c.title)).toEqual(['第 1 节', '第 2 节'])
    expect(chapters[0].paragraphs[0].text).toBe('first section')
  })

  it('完全没有结构时归为单章「全文」', () => {
    const chapters = parsePlainText('just one paragraph\n\nand another', 'txt')
    expect(chapters.map((c) => c.title)).toEqual(['全文'])
    expect(chapters[0].paragraphs).toHaveLength(2)
  })

  it('超长段落被切成多段并重新编号', () => {
    const raw = 'Chapter 1\n\n' + 'A very long sentence goes here. '.repeat(40) + '\n\nshort.'
    const chapters = parsePlainText(raw, 'txt')
    const texts = chapters[0].paragraphs.map((p) => p.text)
    expect(texts.length).toBeGreaterThan(2)
    expect(chapters[0].paragraphs.map((p) => p.index)).toEqual(texts.map((_, i) => i))
    expect(texts.every((t) => t.length <= 700)).toBe(true)
  })
})

describe('parsePlainText · MD', () => {
  it('按 # 标题分章，去除行内 Markdown，代码块整体保留', () => {
    const raw = [
      '# Title',
      '',
      '> quote line',
      '',
      '- item one',
      '',
      '```js',
      'const a = 1',
      'const b = 2',
      '```',
      '',
      '## Next',
      '',
      'text with **bold** and `code`'
    ].join('\n')
    const chapters = parsePlainText(raw, 'md')
    expect(chapters.map((c) => c.title)).toEqual(['Title', 'Next'])
    expect(chapters[0].paragraphs.map((p) => p.text)).toEqual(['quote line', 'item one', 'const a = 1\nconst b = 2'])
    expect(chapters[1].paragraphs[0].text).toBe('text with bold and code')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/shared/core/parsePlainText.test.ts` → Expected: FAIL，模块找不到。

- [ ] **Step 3: 实现**

`src/shared/core/parsePlainText.ts`：

```ts
import type { Chapter } from '../types'
import { splitLong } from './splitLong'
import { normalizeNewlines, stripBom } from './text'

const MD_HEADING = /^(#{1,3})\s+(.+?)\s*#*\s*$/
// 只接受罗马数字 / 阿拉伯数字 / 全大写词，避免把 "Book by the name of…" 这类句子误判为标题
const TXT_HEADING =
  /^(?:[Cc]hapter|[Pp]art|[Bb]ook|[Pp]rologue|[Ee]pilogue)\s+(?:[IVXLC]+|[ivxlc]+|\d+|[A-Z][A-Z' -]{0,30})\s*$/

interface Section {
  title: string
  lines: string[]
}

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()

const isHeading = (line: string, format: 'txt' | 'md'): boolean =>
  format === 'md' ? MD_HEADING.test(line) : TXT_HEADING.test(line)

const titleOf = (line: string, format: 'txt' | 'md'): string =>
  format === 'md' ? (line.match(MD_HEADING)?.[2] ?? line) : line.trim()

function stripMd(line: string): string {
  return line
    .replace(/^\s*(?:>|[-*+]|\d+\.)\s+/, '')
    .replace(/\*\*?|__?|`/g, '')
    .trim()
}

/** 一行行文本 → 段落文本：空行分段；MD 代码围栏内整体一段并保留换行 */
function toParagraphTexts(lines: string[], format: 'txt' | 'md'): string[] {
  const texts: string[] = []
  let buf: string[] = []
  let fence = false
  let code: string[] = []
  const flush = (): void => {
    const t = squash(buf.join(' '))
    if (t) texts.push(t)
    buf = []
  }
  for (const line of lines) {
    if (format === 'md' && /^\s*```/.test(line)) {
      if (fence) {
        texts.push(code.join('\n'))
        code = []
        fence = false
      } else {
        flush()
        fence = true
      }
      continue
    }
    if (fence) {
      code.push(line)
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    buf.push(format === 'md' ? stripMd(line) : line)
  }
  if (fence && code.length) texts.push(code.join('\n'))
  flush()
  return texts
}

/** 退路：连续 ≥ 3 个空行作为节与节的分隔；节内保留单个空行，供 toParagraphTexts 分段 */
function splitByBlankLines(lines: string[]): Section[] {
  const sections: Section[] = []
  let cur: string[] = []
  let blankRun = 0
  const hasText = (arr: string[]): boolean => arr.some((l) => l.trim())
  for (const line of lines) {
    if (!line.trim()) {
      blankRun++
      cur.push(line)
      continue
    }
    if (blankRun >= 3 && hasText(cur)) {
      sections.push({ title: '', lines: cur })
      cur = []
    }
    blankRun = 0
    cur.push(line)
  }
  if (hasText(cur)) sections.push({ title: '', lines: cur })
  return sections
}

export function parsePlainText(raw: string, format: 'txt' | 'md'): Chapter[] {
  const lines = normalizeNewlines(stripBom(raw)).split('\n')

  // 1. 标题切章
  let sections: Section[] = []
  let cur: Section | null = null
  for (const line of lines) {
    if (isHeading(line, format)) {
      if (cur) sections.push(cur)
      cur = { title: titleOf(line, format), lines: [] }
    } else if (cur) {
      cur.lines.push(line)
    }
  }
  if (cur) sections.push(cur)

  // 标题之前若有正文，归入「前言」
  const firstHeading = lines.findIndex((l) => isHeading(l, format))
  if (sections.length >= 2 && firstHeading > 0 && lines.slice(0, firstHeading).join('').trim()) {
    sections = [{ title: '前言', lines: lines.slice(0, firstHeading) }, ...sections]
  }

  // 2. 退路：标题不足两章 → 按连续空行分节；仍不足 → 单章「全文」
  if (sections.length < 2) sections = splitByBlankLines(lines)

  // 3. 段落
  const chapters: Chapter[] = []
  for (const s of sections) {
    const paragraphs = toParagraphTexts(s.lines, format)
      .flatMap((t) => splitLong(t))
      .map((text, i) => ({ index: i, text }))
    if (!paragraphs.length) continue
    chapters.push({ index: chapters.length, title: s.title || `第 ${chapters.length + 1} 节`, paragraphs })
  }
  if (chapters.length === 1 && !sections[0]?.title) chapters[0].title = '全文'
  return chapters
}
```

说明：`splitByBlankLines` 只负责找"节"的边界，节内的单个空行原样保留，由 `toParagraphTexts` 的"遇到空行 flush"切段。代价是：段落内部硬换行（每行一句、段间无空行）的 TXT 会被并成一段——这类书在 bet② 若遇到再按"行尾无标点则续行"的规则处理，bet① 不做。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/shared/core/parsePlainText.test.ts` → Expected: 7 个用例 PASS。

- [ ] **Step 5: 提交**

```powershell
git add src/shared/core/parsePlainText.ts src/shared/core/parsePlainText.test.ts
git commit -m "feat(shared): TXT/MD 分章与切段，含前言与空行退路"
```

---

### Task 5: 提示词与模型输出解析（shared）

**Files:**
- Create: `src/shared/ipc-contract.ts`（先只放 `TranslateRequest`，Task 6 补全）、`src/shared/prompts/index.ts`、`src/shared/prompts/index.test.ts`、`src/shared/core/parseTranslation.ts`、`src/shared/core/parseTranslation.test.ts`

- [ ] **Step 1: 写失败测试**

`src/shared/core/parseTranslation.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { parseTranslation } from './parseTranslation'

describe('parseTranslation', () => {
  it('严格 JSON 直接解析，notes 保留', () => {
    const r = parseTranslation('{"translation":"你好","notes":[{"term":"hi","note":"问候"}]}')
    expect(r).toEqual({ translation: '你好', notes: [{ term: 'hi', note: '问候' }], strict: true })
  })

  it('剥掉 ```json 围栏后能解析，标记为非严格', () => {
    const r = parseTranslation('```json\n{"translation":"你好","notes":[]}\n```')
    expect(r.translation).toBe('你好')
    expect(r.strict).toBe(false)
  })

  it('前后有多余文字时抽取第一个 JSON 对象', () => {
    const r = parseTranslation('好的，译文如下：{"translation":"你好","notes":[]} 希望有帮助')
    expect(r.translation).toBe('你好')
    expect(r.strict).toBe(false)
  })

  it('完全不是 JSON 时整段作为译文、无注释', () => {
    expect(parseTranslation('这不是 JSON')).toEqual({ translation: '这不是 JSON', notes: [], strict: false })
  })

  it('丢弃缺字段或超量的 notes', () => {
    const raw = JSON.stringify({
      translation: 'x',
      notes: [{ term: 'a', note: '1' }, { term: '', note: '2' }, { term: 'c', note: '3' }, { term: 'd', note: '4' }]
    })
    expect(parseTranslation(raw).notes).toEqual([{ term: 'a', note: '1' }, { term: 'c', note: '3' }])
  })
})
```

`src/shared/prompts/index.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { PROMPT_VERSION, SYSTEM_PROMPT, buildUserPrompt } from './index'

describe('prompts', () => {
  it('系统提示词是 spike 定稿的 v2，包含读者画像与 2 条上限', () => {
    expect(PROMPT_VERSION).toBe(2)
    expect(SYSTEM_PROMPT).toContain('已通过英语六级')
    expect(SYSTEM_PROMPT).toContain('每段最多 2 条')
    expect(SYSTEM_PROMPT).toContain('"translation"')
  })

  it('有上一段时带上下文行，没有时不带', () => {
    const base = { bookTitle: 'Book', chapterTitle: 'Chapter 1', text: 'Hello world.' }
    const withCtx = buildUserPrompt({ ...base, prevTail: 'previous end.' })
    const noCtx = buildUserPrompt({ ...base, prevTail: '' })
    expect(withCtx).toContain('书名：Book')
    expect(withCtx).toContain('章节：Chapter 1')
    expect(withCtx).toContain('…previous end.')
    expect(withCtx).toContain('待译段落：\nHello world.')
    expect(noCtx).not.toContain('上一段结尾')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/shared/prompts src/shared/core/parseTranslation.test.ts` → Expected: FAIL，模块找不到。

- [ ] **Step 3: 实现**

`src/shared/ipc-contract.ts`（临时版）：

```ts
export interface TranslateRequest {
  bookId: string
  bookTitle: string
  chapterIndex: number
  chapterTitle: string
  paragraphIndex: number
  text: string
  /** 上一段末尾 ≤ 200 字符，首段为 '' */
  prevTail: string
}
```

`src/shared/core/parseTranslation.ts`：

```ts
import type { Note } from '../types'

export interface ParsedTranslation {
  translation: string
  notes: Note[]
  /** true 表示第一次 JSON.parse 就成功 */
  strict: boolean
}

export const MAX_NOTES_PER_PARAGRAPH = 2

/** 依次尝试：直接解析 → 剥 ``` 围栏 → 抽取第一个 {...}；都失败则整段当译文 */
export function parseTranslation(raw: string): ParsedTranslation {
  const candidates = [raw, raw.replace(/^```(?:json)?\s*|\s*```$/g, ''), raw.match(/\{[\s\S]*\}/)?.[0] ?? '']
  for (let i = 0; i < candidates.length; i++) {
    try {
      const o = JSON.parse(candidates[i]) as { translation?: unknown; notes?: unknown }
      if (typeof o.translation !== 'string' || !o.translation.trim()) continue
      const notes: Note[] = Array.isArray(o.notes)
        ? o.notes
            .filter((n): n is { term: string; note: string } => {
              const c = n as { term?: unknown; note?: unknown }
              return typeof c?.term === 'string' && typeof c.note === 'string' && !!c.term.trim()
            })
            .map((n) => ({ term: n.term.trim(), note: n.note.trim() }))
            .slice(0, MAX_NOTES_PER_PARAGRAPH)
        : []
      return { translation: o.translation.trim(), notes, strict: i === 0 }
    } catch {
      /* 试下一种 */
    }
  }
  return { translation: raw.trim(), notes: [], strict: false }
}
```

`src/shared/prompts/index.ts`（`SYSTEM_PROMPT` 原文取自 `spikes/lib/llm.mjs` 的 `PROMPTS.v2`，一字不改；若两处不一致以 spike 文件为准）：

```ts
import type { TranslateRequest } from '../ipc-contract'

type PromptInput = Pick<TranslateRequest, 'bookTitle' | 'chapterTitle' | 'prevTail' | 'text'>

/** 改提示词必须升版本：它进入缓存键（bet②） */
export const PROMPT_VERSION = 2

export const SYSTEM_PROMPT = `你是资深文学翻译。把用户给出的英文段落译成自然、准确、贴合中文阅读习惯的简体中文。
要求：
1. 只输出一个 JSON 对象，格式：{"translation":"中文译文","notes":[{"term":"原文词或短语","note":"解释"}]}
2. 读者画像：已通过英语六级，常见词汇和句式都懂，缺的是对英语世界"本土常识"的了解。注释的唯一目的：补上这块常识。
3. 判断标准——这位读者如果不查资料，会不会"误解"或"完全读不出味道"？会 → 注；只是"不认识某个词" → 不注，直接在译文里译到位即可。
   该注：方言与故意拼错的词、宗教/历史/文学典故、时代特有的器物与制度、双关与反讽、字面意思会误导的习语。
   不该注：普通名词与生词、人名地名、六级词汇表内的短语、字面就能看懂的比喻、读者自己能从译文看出的内容。
   宁缺毋滥：没有该注的就给空数组。每段最多 2 条。只注释"待译段落"正文里出现的词，上下文里出现的不算。
4. note 不超过 60 字，先说"是什么"，必要时说"为什么重要"。译文保持原文语气和口语感，不为通顺而删减；专有名词首次出现可写"中文（English）"。
5. 译文与原文段落一一对应：不拆段、不合并、不增删内容，不输出 JSON 以外的任何文字。`

export function buildUserPrompt(req: PromptInput): string {
  const lines = [`书名：${req.bookTitle}`, `章节：${req.chapterTitle}`]
  if (req.prevTail) lines.push(`上一段结尾（仅供理解指代，不要翻译）：…${req.prevTail}`)
  lines.push('', '待译段落：', req.text)
  return lines.join('\n')
}

/** OpenAI 兼容 chat/completions 的 messages 数组 */
export function buildMessages(req: PromptInput): { role: 'system' | 'user'; content: string }[] {
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(req) }
  ]
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/shared` → Expected: Task 2–5 全部 PASS。

- [ ] **Step 5: 提交**

```powershell
git add src/shared
git commit -m "feat(shared): 提示词 v2 与模型输出解析（围栏/包裹/兜底）"
```

---

### Task 6: IPC 契约、preload、设置文件、结果包

**Files:**
- Create: `src/shared/ipc-contract.ts`（补全）、`src/shared/ipc-contract.test.ts`、`src/preload/index.ts`（覆盖模板）、`src/preload/index.d.ts`（覆盖）、`src/main/ipc/wrap.ts`、`src/main/ipc/wrap.test.ts`、`src/main/services/settingsFile.ts`、`src/main/services/settingsFile.test.ts`、`src/main/ipc/settings.ts`
- Modify: `src/main/index.ts`

- [ ] **Step 1: 写失败测试**

`src/shared/ipc-contract.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { IPC } from './ipc-contract'

describe('IPC 通道常量', () => {
  it('通道名互不重复且带领域前缀', () => {
    const values = Object.values(IPC)
    expect(new Set(values).size).toBe(values.length)
    for (const v of values) expect(v).toMatch(/^[a-z]+:[A-Za-z]+$/)
  })
})
```

`src/main/ipc/wrap.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { wrap } from './wrap'
import { appError } from '@shared/errors'

describe('wrap', () => {
  it('成功返回 ok 与 value（同步与异步）', async () => {
    expect(await wrap(() => 1)).toEqual({ ok: true, value: 1 })
    expect(await wrap(async () => 'x')).toEqual({ ok: true, value: 'x' })
  })
  it('AppError 原样放进 error', async () => {
    const e = appError('FILE_EMPTY', 'empty')
    expect(await wrap(() => { throw e })).toEqual({ ok: false, error: e })
  })
  it('普通异常转成 FILE_UNREADABLE', async () => {
    const r = await wrap(() => { throw new Error('boom') })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.code).toBe('FILE_UNREADABLE')
  })
})
```

`src/main/services/settingsFile.test.ts`：

```ts
import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadSettings, ensureSettingsFile } from './settingsFile'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'br-settings-'))
})

describe('settingsFile', () => {
  it('文件不存在时写入默认模板并返回路径', () => {
    const p = ensureSettingsFile(dir)
    expect(p.endsWith('settings.json')).toBe(true)
    const onDisk = JSON.parse(readFileSync(p, 'utf8'))
    expect(onDisk.llm.model).toBe('deepseek-flash')
    expect(onDisk.llm.apiKey).toBe('')
    expect(loadSettings(dir).llm.baseUrl).toBe('https://api.deepseek.com')
  })

  it('缺字段时用默认值补齐，不改用户填的值', () => {
    ensureSettingsFile(dir)
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ llm: { apiKey: 'sk-test', model: 'my-model' } }))
    const s = loadSettings(dir).llm
    expect(s.apiKey).toBe('sk-test')
    expect(s.model).toBe('my-model')
    expect(s.baseUrl).toBe('https://api.deepseek.com')
    expect(s.timeoutMs).toBe(30000)
  })

  it('文件损坏时回退默认值', () => {
    writeFileSync(join(dir, 'settings.json'), '{not json')
    expect(loadSettings(dir).llm.model).toBe('deepseek-flash')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/main src/shared/ipc-contract.test.ts` → Expected: FAIL，模块找不到。

- [ ] **Step 3: 实现**

`src/shared/ipc-contract.ts`（覆盖临时版）：

```ts
import type { BookMeta, Chapter, Result, SettingsStatus, Translation } from './types'

export const IPC = {
  DIALOG_OPEN_BOOK: 'dialog:openBook',
  BOOK_GET_CHAPTER: 'book:getChapter',
  TRANSLATE_PARAGRAPH: 'translate:paragraph',
  SETTINGS_STATUS: 'settings:status',
  SETTINGS_SHOW_FILE: 'settings:showFile'
} as const

export interface TranslateRequest {
  bookId: string
  bookTitle: string
  chapterIndex: number
  chapterTitle: string
  paragraphIndex: number
  text: string
  /** 上一段末尾 ≤ 200 字符，首段为 '' */
  prevTail: string
}

export interface ChapterRequest {
  bookId: string
  chapterIndex: number
}

/** 渲染进程可用的全部能力。apiKey 永远不在这里出现。 */
export interface AppApi {
  book: {
    open: () => Promise<Result<BookMeta | null>>
    getChapter: (req: ChapterRequest) => Promise<Result<Chapter>>
  }
  translate: {
    paragraph: (req: TranslateRequest) => Promise<Result<Translation>>
  }
  settings: {
    status: () => Promise<Result<SettingsStatus>>
    showFile: () => Promise<Result<void>>
  }
}
```

`src/preload/index.ts`（覆盖模板）：

```ts
import { contextBridge, ipcRenderer } from 'electron'
import { IPC, type AppApi, type ChapterRequest, type TranslateRequest } from '@shared/ipc-contract'

const api: AppApi = {
  book: {
    open: () => ipcRenderer.invoke(IPC.DIALOG_OPEN_BOOK),
    getChapter: (req: ChapterRequest) => ipcRenderer.invoke(IPC.BOOK_GET_CHAPTER, req)
  },
  translate: {
    paragraph: (req: TranslateRequest) => ipcRenderer.invoke(IPC.TRANSLATE_PARAGRAPH, req)
  },
  settings: {
    status: () => ipcRenderer.invoke(IPC.SETTINGS_STATUS),
    showFile: () => ipcRenderer.invoke(IPC.SETTINGS_SHOW_FILE)
  }
}

contextBridge.exposeInMainWorld('api', api)
```

`src/preload/index.d.ts`（覆盖模板）：

```ts
import type { AppApi } from '@shared/ipc-contract'

declare global {
  interface Window {
    api: AppApi
  }
}

export {}
```

`src/main/ipc/wrap.ts`：

```ts
import type { Result } from '@shared/types'
import { appError, isAppError } from '@shared/errors'

/** 主进程 handler 统一出口：成功 { ok, value }，异常 { ok:false, error }。不在 IPC 边界抛异常。 */
export async function wrap<T>(fn: () => T | Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (e) {
    if (isAppError(e)) return { ok: false, error: e }
    return { ok: false, error: appError('FILE_UNREADABLE', e instanceof Error ? e.message : String(e)) }
  }
}
```

`src/main/services/settingsFile.ts`：

```ts
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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
    return { llm: { ...DEFAULT_SETTINGS.llm, ...(raw.llm ?? {}) } }
  } catch {
    return { llm: { ...DEFAULT_SETTINGS.llm } }
  }
}
```

`src/main/ipc/settings.ts`：

```ts
import { ipcMain, shell } from 'electron'
import { IPC } from '@shared/ipc-contract'
import { loadSettings, settingsPath } from '../services/settingsFile'
import { wrap } from './wrap'

export function registerSettingsHandlers(userDataPath: string): void {
  ipcMain.handle(IPC.SETTINGS_STATUS, () =>
    wrap(() => {
      const llm = loadSettings(userDataPath).llm
      return { configured: llm.apiKey.trim().length > 0, model: llm.model, settingsPath: settingsPath(userDataPath) }
    })
  )
  ipcMain.handle(IPC.SETTINGS_SHOW_FILE, () => wrap(() => shell.showItemInFolder(settingsPath(userDataPath))))
}
```

`src/main/index.ts`：顶部加

```ts
import { ensureSettingsFile } from './services/settingsFile'
import { registerSettingsHandlers } from './ipc/settings'
```
`app.whenReady().then(() => { ... })` 回调的第一行加

```ts
  const userData = app.getPath('userData')
  ensureSettingsFile(userData)
  registerSettingsHandlers(userData)
```

- [ ] **Step 4: 验证**

Run: `npm run qa` → Expected: 全绿；新增 7 个用例 PASS。

- [ ] **Step 5: 提交**

```powershell
git add -A
git commit -m "feat(ipc): 契约、preload 白名单、结果包 wrap、settings.json 读写"
```

---

### Task 7: LLM 客户端（重试与错误分类）

**Files:**
- Create: `src/main/services/llmClient.ts`、`src/main/services/llmClient.test.ts`

- [ ] **Step 1: 写失败测试**

`src/main/services/llmClient.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { translateParagraph } from './llmClient'
import { DEFAULT_SETTINGS, type TranslateRequest } from '@shared/types'

const req: TranslateRequest = {
  bookId: 'b1', bookTitle: 'Book', chapterIndex: 0, chapterTitle: 'Ch1', paragraphIndex: 0, text: 'Hello world.', prevTail: ''
}
const settings = { ...DEFAULT_SETTINGS.llm, apiKey: 'sk-test' }
const noSleep = { sleep: () => Promise.resolve() }

const okResponse = (content: string): Response =>
  new Response(JSON.stringify({ choices: [{ message: { content } }], model: 'deepseek-flash' }), { status: 200 })

describe('translateParagraph', () => {
  it('成功：发 JSON 请求并解析译文与注释', async () => {
    const calls: { url: string; body: Record<string, unknown> }[] = []
    const fetchMock: typeof fetch = async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) })
      return okResponse('{"translation":"你好，世界。","notes":[{"term":"world","note":"世界"}]}')
    }
    const r = await translateParagraph(req, settings, { ...noSleep, fetch: fetchMock })
    expect(r.translation).toBe('你好，世界。')
    expect(r.notes).toEqual([{ term: 'world', note: '世界' }])
    expect(r.model).toBe('deepseek-flash')
    expect(r.promptVersion).toBe(2)
    expect(calls[0].url).toBe('https://api.deepseek.com/chat/completions')
    expect(calls[0].body.thinking).toEqual({ type: 'disabled' })
    expect(calls[0].body.response_format).toEqual({ type: 'json_object' })
  })

  it('401 不重试，抛 CONFIG', async () => {
    let n = 0
    const fetchMock: typeof fetch = async () => { n++; return new Response('unauthorized', { status: 401 }) }
    await expect(translateParagraph(req, settings, { ...noSleep, fetch: fetchMock })).rejects.toMatchObject({ code: 'CONFIG', retryable: false })
    expect(n).toBe(1)
  })

  it('429 自动重试，两次后成功', async () => {
    const statuses = [429, 429]
    const fetchMock: typeof fetch = async () => statuses.length ? new Response('', { status: statuses.shift() }) : okResponse('{"translation":"ok","notes":[]}')
    const r = await translateParagraph(req, settings, { ...noSleep, fetch: fetchMock })
    expect(r.translation).toBe('ok')
  })

  it('连续 429 三次后抛 RATE_LIMIT', async () => {
    let n = 0
    const fetchMock: typeof fetch = async () => { n++; return new Response('', { status: 429 }) }
    await expect(translateParagraph(req, settings, { ...noSleep, fetch: fetchMock })).rejects.toMatchObject({ code: 'RATE_LIMIT', retryable: true })
    expect(n).toBe(3)
  })

  it('超时抛 NETWORK', async () => {
    const fetchMock: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })
    await expect(translateParagraph(req, { ...settings, timeoutMs: 10 }, { ...noSleep, fetch: fetchMock })).rejects.toMatchObject({ code: 'NETWORK' })
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/main/services/llmClient.test.ts` → Expected: FAIL，模块找不到。

- [ ] **Step 3: 实现**

`src/main/services/llmClient.ts`：

```ts
import type { AppError, LlmSettings, TranslateRequest, Translation } from '@shared/types'
import { appError, isAppError } from '@shared/errors'
import { parseTranslation } from '@shared/core/parseTranslation'
import { PROMPT_VERSION, buildMessages } from '@shared/prompts'

export interface LlmDeps {
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

const RETRY_DELAYS_MS = [0, 1000, 3000]

function classifyByStatus(status: number): AppError {
  if (status === 401 || status === 403 || status === 404) {
    return appError('CONFIG', `模型配置有误（HTTP ${status}）：请检查 baseUrl、model 与 apiKey`, status)
  }
  if (status === 429) return appError('RATE_LIMIT', '请求过于频繁（429）', status)
  return appError('SERVER', `模型服务错误（HTTP ${status}）`, status)
}

/**
 * 调 OpenAI 兼容 /chat/completions 翻译一段。
 * RATE_LIMIT / SERVER / NETWORK 自动重试 2 次（1s、3s）；CONFIG 立即失败。
 */
export async function translateParagraph(req: TranslateRequest, settings: LlmSettings, deps: LlmDeps = {}): Promise<Translation> {
  const f = deps.fetch ?? fetch
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const url = `${settings.baseUrl.replace(/\/+$/, '')}/chat/completions`
  const body = JSON.stringify({
    model: settings.model,
    temperature: settings.temperature,
    max_tokens: 2000,
    response_format: { type: 'json_object' },
    thinking: { type: 'disabled' },
    messages: buildMessages(req)
  })
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${settings.apiKey}` }

  let last: AppError | null = null
  for (const delay of RETRY_DELAYS_MS) {
    if (delay > 0) await sleep(delay)
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), settings.timeoutMs)
    try {
      const res = await f(url, { method: 'POST', headers, body, signal: ctrl.signal })
      clearTimeout(timer)
      if (!res.ok) {
        last = classifyByStatus(res.status)
        if (!last.retryable) throw last
        continue
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; model?: string }
      const raw = data.choices?.[0]?.message?.content ?? ''
      if (!raw.trim()) throw appError('BAD_OUTPUT', '模型返回了空内容')
      return { ...parseTranslation(raw), model: data.model ?? settings.model, promptVersion: PROMPT_VERSION }
    } catch (e) {
      clearTimeout(timer)
      if (isAppError(e)) {
        if (!e.retryable) throw e
        last = e
        continue
      }
      last = appError('NETWORK', e instanceof Error ? e.message : String(e))
    }
  }
  throw last ?? appError('NETWORK', '请求失败')
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/main/services/llmClient.test.ts` → Expected: 5 个用例 PASS。

- [ ] **Step 5: 提交**

```powershell
git add src/main/services/llmClient.ts src/main/services/llmClient.test.ts
git commit -m "feat(main): OpenAI 兼容翻译客户端，重试与错误分类"
```

---

### Task 8: 书籍服务与 book / translate IPC

**Files:**
- Create: `src/main/services/bookService.ts`、`src/main/services/bookService.test.ts`、`src/main/ipc/book.ts`、`src/main/ipc/translate.ts`
- Modify: `src/main/index.ts`

- [ ] **Step 1: 写失败测试**

`src/main/services/bookService.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { createBookService } from './bookService'

const enc = (s: string): Uint8Array => new TextEncoder().encode(s)
const BOOK = 'Chapter 1\n\nAlpha one.\n\nAlpha two.\n\nChapter 2\n\nBeta.'

function makeService(files: Record<string, Uint8Array>) {
  return createBookService({
    pickFile: async () => undefined,
    readBytes: async (p) => { if (!(p in files)) throw new Error('ENOENT'); return files[p] }
  })
}

describe('bookService', () => {
  it('openFile 解析章节并返回不含正文的元信息', async () => {
    const svc = makeService({ 'C:/books/a.txt': enc(BOOK) })
    const meta = await svc.openFile('C:/books/a.txt')
    expect(meta.title).toBe('a')
    expect(meta.format).toBe('txt')
    expect(meta.chapterCount).toBe(2)
    expect(meta.chapters.map((c) => [c.title, c.paragraphCount])).toEqual([['Chapter 1', 2], ['Chapter 2', 1]])
    expect(meta).not.toHaveProperty('chapterBodies')
  })

  it('getChapter 返回段落正文', async () => {
    const svc = makeService({ 'C:/books/a.txt': enc(BOOK) })
    const meta = await svc.openFile('C:/books/a.txt')
    const ch = await svc.getChapter(meta.id, 1)
    expect(ch.title).toBe('Chapter 2')
    expect(ch.paragraphs[0].text).toBe('Beta.')
  })

  it('文件不存在 → FILE_NOT_FOUND', async () => {
    await expect(makeService({}).openFile('C:/books/missing.txt')).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' })
  })

  it('空文件 → FILE_EMPTY', async () => {
    await expect(makeService({ 'C:/books/e.txt': enc('   \n\n  ') }).openFile('C:/books/e.txt')).rejects.toMatchObject({ code: 'FILE_EMPTY' })
  })

  it('不支持的扩展名 → FILE_UNREADABLE', async () => {
    await expect(makeService({ 'C:/books/a.pdf': enc('x') }).openFile('C:/books/a.pdf')).rejects.toMatchObject({ code: 'FILE_UNREADABLE' })
  })

  it('未知 bookId → FILE_UNREADABLE', async () => {
    await expect(makeService({}).getChapter('nope', 0)).rejects.toMatchObject({ code: 'FILE_UNREADABLE' })
  })

  it('openByDialog：取消返回 null，选中则打开', async () => {
    expect(await makeService({}).openByDialog()).toBeNull()
    const svc = createBookService({ pickFile: async () => 'C:/books/a.txt', readBytes: async () => enc(BOOK) })
    expect((await svc.openByDialog())?.title).toBe('a')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/main/services/bookService.test.ts` → Expected: FAIL，模块找不到。

- [ ] **Step 3: 实现服务**

`src/main/services/bookService.ts`：

```ts
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { basename, extname } from 'node:path'
import type { Book, BookFormat, BookMeta, Chapter } from '@shared/types'
import { appError } from '@shared/errors'
import { decodeBuffer } from '@shared/core/encoding'
import { parsePlainText } from '@shared/core/parsePlainText'

export interface BookServiceDeps {
  /** 返回用户选中的文件路径；取消返回 undefined。由 ipc 层注入系统对话框 */
  pickFile: () => Promise<string | undefined>
  readBytes?: (path: string) => Promise<Uint8Array>
}

const SUPPORTED: ReadonlySet<string> = new Set(['.txt', '.md'])

const metaOf = (book: Book): BookMeta => ({
  id: book.id,
  title: book.title,
  format: book.format,
  chapterCount: book.chapterCount,
  chapters: book.chapters
})

export function createBookService(deps: BookServiceDeps) {
  const books = new Map<string, Book>()
  const readBytes = deps.readBytes ?? ((p: string) => readFile(p))

  async function openFile(filePath: string): Promise<BookMeta> {
    const ext = extname(filePath).toLowerCase()
    if (!SUPPORTED.has(ext)) throw appError('FILE_UNREADABLE', `暂不支持 ${ext || '无扩展名'} 文件，请选择 .txt 或 .md`)
    let bytes: Uint8Array
    try {
      bytes = await readBytes(filePath)
    } catch {
      throw appError('FILE_NOT_FOUND', `无法读取文件：${filePath}`)
    }
    const format = ext.slice(1) as BookFormat
    const chapters = parsePlainText(decodeBuffer(bytes), format)
    if (!chapters.length) throw appError('FILE_EMPTY', '文件里没有可读的段落')
    const id = createHash('sha256').update(filePath).digest('hex').slice(0, 16)
    const book: Book = {
      id,
      title: basename(filePath, extname(filePath)),
      format,
      filePath,
      chapterCount: chapters.length,
      chapters: chapters.map((c) => ({ index: c.index, title: c.title, paragraphCount: c.paragraphs.length })),
      chapterBodies: chapters.map((c) => c.paragraphs)
    }
    books.set(id, book)
    return metaOf(book)
  }

  async function openByDialog(): Promise<BookMeta | null> {
    const picked = await deps.pickFile()
    return picked ? openFile(picked) : null
  }

  function getChapter(bookId: string, chapterIndex: number): Chapter {
    const book = books.get(bookId)
    const paragraphs = book?.chapterBodies[chapterIndex]
    if (!book || !paragraphs) throw appError('FILE_UNREADABLE', '找不到该章节')
    return { index: chapterIndex, title: book.chapters[chapterIndex].title, paragraphs }
  }

  return { openByDialog, openFile, getChapter }
}

export type BookService = ReturnType<typeof createBookService>
```

- [ ] **Step 4: IPC 处理器**

`src/main/ipc/book.ts`：

```ts
import { BrowserWindow, dialog, ipcMain } from 'electron'
import { IPC, type ChapterRequest } from '@shared/ipc-contract'
import type { BookService } from '../services/bookService'
import { wrap } from './wrap'

export function registerBookHandlers(books: BookService, getWindow: () => BrowserWindow | null): void {
  ipcMain.handle(IPC.DIALOG_OPEN_BOOK, () =>
    wrap(async () => {
      const win = getWindow()
      if (!win) return null
      const picked = await dialog.showOpenDialog(win, {
        title: '打开书籍',
        properties: ['openFile'],
        filters: [{ name: '书籍', extensions: ['txt', 'md'] }]
      })
      if (picked.canceled || !picked.filePaths[0]) return null
      return books.openFile(picked.filePaths[0])
    })
  )
  ipcMain.handle(IPC.BOOK_GET_CHAPTER, (_e, req: ChapterRequest) => wrap(() => books.getChapter(req.bookId, req.chapterIndex)))
}
```

`src/main/ipc/translate.ts`：

```ts
import { ipcMain } from 'electron'
import { IPC, type TranslateRequest } from '@shared/ipc-contract'
import type { LlmSettings } from '@shared/types'
import { appError } from '@shared/errors'
import { translateParagraph } from '../services/llmClient'

export function registerTranslateHandlers(getSettings: () => LlmSettings): void {
  ipcMain.handle(IPC.TRANSLATE_PARAGRAPH, (_e, req: TranslateRequest) => {
    const settings = getSettings()
    if (!settings.apiKey.trim()) {
      return Promise.resolve({ ok: false as const, error: appError('CONFIG', '尚未配置 apiKey') })
    }
    return translateParagraph(req, settings).then(
      (value) => ({ ok: true as const, value }),
      (error) => ({ ok: false as const, error })
    )
  })
}
```

- [ ] **Step 5: 主进程接线与窗口尺寸**

`src/main/index.ts`：顶部加

```ts
import { createBookService } from './services/bookService'
import { registerBookHandlers } from './ipc/book'
import { registerTranslateHandlers } from './ipc/translate'
import { loadSettings } from './services/settingsFile'
```
`whenReady` 回调里、`registerSettingsHandlers(userData)` 之后加

```ts
  const books = createBookService({ pickFile: async () => undefined })
  registerBookHandlers(books, () => BrowserWindow.getAllWindows()[0] ?? null)
  registerTranslateHandlers(() => loadSettings(userData).llm)
```
`createWindow` 里 `new BrowserWindow({ ... })` 的参数改为 `width: 1200, height: 800, minWidth: 900, minHeight: 600, show: false, autoHideMenuBar: true, backgroundColor: '#f6f1e7'`；`webPreferences` 保持模板原样（`sandbox: false` 与 preload 路径）。

- [ ] **Step 6: 验证**

Run: `npm run qa` → Expected: 全绿；新增 7 个用例 PASS。

- [ ] **Step 7: 冒烟**

Run: `npm run dev` → Expected: 窗口仍显示模板页，但 `%APPDATA%\bilingual-reader\settings.json` 已生成（若 productName 不是 `bilingual-reader`，以实际目录为准）。关闭窗口。

- [ ] **Step 8: 提交**

```powershell
git add -A
git commit -m "feat(main): 书籍服务与 book/translate IPC，窗口 1200×800"
```

---

### Task 9: 渲染层 API 封装

**Files:**
- Create: `src/renderer/src/api/guard.ts`、`src/renderer/src/api/guard.test.ts`、`src/renderer/src/api/index.ts`

- [ ] **Step 1: 写失败测试**

`src/renderer/src/api/guard.test.ts`：

```ts
import { describe, it, expect } from 'vitest'
import { unwrap } from './guard'

describe('unwrap', () => {
  it('ok 时返回 value', async () => {
    expect(await unwrap(Promise.resolve({ ok: true as const, value: 42 }))).toBe(42)
  })
  it('ok:false 时抛出 AppError 本身', async () => {
    const error = { code: 'CONFIG' as const, message: 'bad', retryable: false }
    await expect(unwrap(Promise.resolve({ ok: false as const, error }))).rejects.toEqual(error)
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/renderer/src/api` → Expected: FAIL，模块找不到。

- [ ] **Step 3: 实现**

`src/renderer/src/api/guard.ts`：

```ts
import type { Result } from '@shared/types'

/** 拆主进程的结果包：成功给 value，失败把 AppError 抛出去，调用方只 catch 一种形状 */
export async function unwrap<T>(p: Promise<Result<T>>): Promise<T> {
  const r = await p
  if (r.ok) return r.value
  throw r.error
}
```

`src/renderer/src/api/index.ts`：

```ts
import type { ChapterRequest, TranslateRequest } from '@shared/ipc-contract'
import type { BookMeta, Chapter, SettingsStatus, Translation } from '@shared/types'
import { unwrap } from './guard'

export const bookApi = {
  open: (): Promise<BookMeta | null> => unwrap(window.api.book.open()),
  getChapter: (req: ChapterRequest): Promise<Chapter> => unwrap(window.api.book.getChapter(req))
}

export const translateApi = {
  paragraph: (req: TranslateRequest): Promise<Translation> => unwrap(window.api.translate.paragraph(req))
}

export const settingsApi = {
  status: (): Promise<SettingsStatus> => unwrap(window.api.settings.status()),
  showFile: (): Promise<void> => unwrap(window.api.settings.showFile())
}
```

- [ ] **Step 4: 验证**

Run: `npm run qa` → Expected: 全绿；`lint:arch ok`。

- [ ] **Step 5: 提交**

```powershell
git add src/renderer/src/api
git commit -m "feat(renderer): IPC 调用收敛到 api 层，统一拆结果包"
```

---

### Task 10: 阅读状态仓库 useReaderStore

**Files:**
- Create: `src/renderer/src/stores/useReaderStore.ts`、`src/renderer/src/stores/useReaderStore.test.ts`

- [ ] **Step 1: 写失败测试**

`src/renderer/src/stores/useReaderStore.test.ts`：

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useReaderStore } from './useReaderStore'
import { bookApi, translateApi, settingsApi } from '@renderer/api'
import type { AppError } from '@shared/types'

vi.mock('@renderer/api', () => ({
  bookApi: { open: vi.fn(), getChapter: vi.fn() },
  translateApi: { paragraph: vi.fn() },
  settingsApi: { status: vi.fn(), showFile: vi.fn() }
}))

const meta = {
  id: 'b1', title: 'Book', format: 'txt' as const, chapterCount: 2,
  chapters: [{ index: 0, title: 'Ch1', paragraphCount: 3 }, { index: 1, title: 'Ch2', paragraphCount: 1 }]
}
const ch1 = { index: 0, title: 'Ch1', paragraphs: [{ index: 0, text: 'p0' }, { index: 1, text: 'p1' }, { index: 2, text: 'p2' }] }
const ch2 = { index: 1, title: 'Ch2', paragraphs: [{ index: 0, text: 'q0' }] }
const configured = { configured: true, model: 'm', settingsPath: 'x' }
const serverError: AppError = { code: 'SERVER', message: 'boom', retryable: true }
const configError: AppError = { code: 'CONFIG', message: 'bad key', retryable: false }

const okTranslate = async (req: { text: string }) => ({ translation: `译 ${req.text}`, notes: [], model: 'm', promptVersion: 2 })

describe('useReaderStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(settingsApi.status).mockResolvedValue(configured)
    vi.mocked(bookApi.open).mockResolvedValue(meta)
    vi.mocked(bookApi.getChapter).mockImplementation(async (req) => (req.chapterIndex === 0 ? ch1 : ch2))
    vi.mocked(translateApi.paragraph).mockImplementation(okTranslate)
  })

  it('openBook：加载设置、打开书、从第 0 段顺序翻译全部段落', async () => {
    const s = useReaderStore()
    await s.openBook()
    expect(s.book?.id).toBe('b1')
    expect(s.chapter?.paragraphs.length).toBe(3)
    await vi.waitFor(() => expect(s.done).toBe(3))
    expect(translateApi.paragraph).toHaveBeenCalledTimes(3)
    expect(s.translations[0].translation).toBe('译 p0')
    expect(s.states[2]).toBe('ready')
    const first = vi.mocked(translateApi.paragraph).mock.calls[0][0]
    expect(first.text).toBe('p0')
    expect(first.prevTail).toBe('')
    expect(vi.mocked(translateApi.paragraph).mock.calls[1][0].prevTail).toBe('p0')
  })

  it('未配置模型时不发请求', async () => {
    vi.mocked(settingsApi.status).mockResolvedValue({ ...configured, configured: false })
    const s = useReaderStore()
    await s.openBook()
    expect(translateApi.paragraph).not.toHaveBeenCalled()
    expect(s.settings?.configured).toBe(false)
  })

  it('单段失败只影响该段，可手动重试', async () => {
    vi.mocked(translateApi.paragraph).mockRejectedValueOnce(serverError)
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.done).toBe(2))
    expect(s.states[0]).toBe('error')
    expect(s.errors[0]?.code).toBe('SERVER')
    expect(s.banner).toBeNull()
    await s.retry(0)
    expect(s.states[0]).toBe('ready')
    expect(s.done).toBe(3)
  })

  it('CONFIG 错误停止队列并显示横幅', async () => {
    vi.mocked(translateApi.paragraph).mockRejectedValue(configError)
    const s = useReaderStore()
    await s.openBook()
    await vi.waitFor(() => expect(s.banner?.code).toBe('CONFIG'))
    expect(translateApi.paragraph).toHaveBeenCalledTimes(1)
    expect(s.states[0]).toBe('error')
    expect(s.states[1]).toBe('idle')
  })

  it('切章后旧队列失效、译文清空', async () => {
    let release: (v: { translation: string; notes: []; model: string; promptVersion: number }) => void = () => {}
    vi.mocked(translateApi.paragraph).mockImplementationOnce(() => new Promise((r) => { release = r }))
    const s = useReaderStore()
    await s.openBook()
    await s.next()
    expect(s.chapterIndex).toBe(1)
    expect(s.chapter?.title).toBe('Ch2')
    release({ translation: '迟到的 p0', notes: [], model: 'm', promptVersion: 2 })
    await Promise.resolve()
    expect(s.translations[0]).toBeUndefined()
    await vi.waitFor(() => expect(s.done).toBe(1))
    expect(s.translations[0].translation).toBe('译 q0')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/renderer/src/stores` → Expected: FAIL，模块找不到。

- [ ] **Step 3: 实现**

`src/renderer/src/stores/useReaderStore.ts`：

```ts
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { AppError, BookMeta, Chapter, ParaState, SettingsStatus, Translation } from '@shared/types'
import { bookApi, settingsApi, translateApi } from '@renderer/api'

/**
 * 阅读页状态。bet① 队列为顺序、并发 1；bet② 换成并发 4 + 缓存，state 形状不变。
 */
export const useReaderStore = defineStore('reader', () => {
  const book = ref<BookMeta | null>(null)
  const chapterIndex = ref(0)
  const chapter = ref<Chapter | null>(null)
  const translations = ref<Record<number, Translation>>({})
  const states = ref<Record<number, ParaState>>({})
  const errors = ref<Record<number, AppError>>({})
  const settings = ref<SettingsStatus | null>(null)
  const banner = ref<AppError | null>(null)
  const notice = ref<AppError | null>(null)
  const queueBusy = ref(false)
  /** 每次切章或遇 CONFIG 错误时 +1，让旧队列的后续循环自行退出 */
  let runToken = 0

  const canPrev = computed(() => chapterIndex.value > 0)
  const canNext = computed(() => !!book.value && chapterIndex.value < book.value.chapterCount - 1)
  const total = computed(() => chapter.value?.paragraphs.length ?? 0)
  const done = computed(() => Object.values(states.value).filter((s) => s === 'ready').length)

  const setState = (i: number, s: ParaState): void => {
    states.value = { ...states.value, [i]: s }
  }

  async function loadSettings(): Promise<void> {
    settings.value = await settingsApi.status()
  }

  async function openBook(): Promise<void> {
    notice.value = null
    const meta = await bookApi.open()
    if (!meta) return
    book.value = meta
    await loadChapter(0)
  }

  async function loadChapter(i: number): Promise<void> {
    if (!book.value) return
    const token = ++runToken
    chapterIndex.value = i
    translations.value = {}
    states.value = {}
    errors.value = {}
    banner.value = null
    try {
      const next = await bookApi.getChapter({ bookId: book.value.id, chapterIndex: i })
      if (token !== runToken) return
      chapter.value = next
    } catch (e) {
      notice.value = e as AppError
      chapter.value = null
      return
    }
    void translateAll(0)
  }

  /** 从 start 起：先向后再向前；并发 1 */
  async function translateAll(start: number): Promise<void> {
    const ch = chapter.value
    if (!ch || !book.value || !settings.value?.configured) return
    const token = ++runToken
    const n = ch.paragraphs.length
    const order = [...Array.from({ length: n - start }, (_, k) => start + k), ...Array.from({ length: start }, (_, k) => k)]
    queueBusy.value = true
    try {
      for (const i of order) {
        if (token !== runToken) return
        await translateOne(i)
      }
    } finally {
      if (token === runToken) queueBusy.value = false
    }
  }

  async function translateOne(i: number): Promise<void> {
    const ch = chapter.value
    const meta = book.value
    if (!ch || !meta || translations.value[i] || states.value[i] === 'loading') return
    setState(i, 'loading')
    try {
      const t = await translateApi.paragraph({
        bookId: meta.id,
        bookTitle: meta.title,
        chapterIndex: ch.index,
        chapterTitle: ch.title,
        paragraphIndex: i,
        text: ch.paragraphs[i].text,
        prevTail: ch.paragraphs[i - 1]?.text.slice(-200) ?? ''
      })
      translations.value = { ...translations.value, [i]: t }
      setState(i, 'ready')
    } catch (e) {
      const err = e as AppError
      errors.value = { ...errors.value, [i]: err }
      setState(i, 'error')
      if (!err.retryable) {
        banner.value = err
        runToken++
      }
    }
  }

  async function retry(i: number): Promise<void> {
    if (banner.value) return
    await translateOne(i)
  }

  function prev(): void {
    if (canPrev.value) void loadChapter(chapterIndex.value - 1)
  }

  function next(): void {
    if (canNext.value) void loadChapter(chapterIndex.value + 1)
  }

  return {
    book, chapterIndex, chapter, translations, states, errors, settings, banner, notice, queueBusy,
    canPrev, canNext, total, done,
    loadSettings, openBook, retry, prev, next
  }
})
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/renderer/src/stores` → Expected: 5 个用例 PASS。

- [ ] **Step 5: 架构检查要能抓到越界访问**

临时在 store 里加一行 `void window.api.book.open()`，Run: `npm run lint:arch` → Expected: 报 `只有 renderer/src/api/ 可以访问 window.api`。删掉这一行，再跑 → Expected: `lint:arch ok`。

- [ ] **Step 6: 提交**

```powershell
git add src/renderer/src/stores
git commit -m "feat(renderer): 阅读状态仓库，顺序翻译队列与错误分级"
```

---

### Task 11: 样式变量与段落对组件

**Files:**
- Create: `src/renderer/src/styles/tokens.css`、`src/renderer/src/styles/base.css`、`src/renderer/src/components/SkeletonLines.vue`、`src/renderer/src/features/reader/TranslationBlock.vue`、`src/renderer/src/features/reader/ParagraphPair.vue`、`src/renderer/src/features/reader/ParagraphPair.test.ts`
- Modify: `src/renderer/src/main.ts`（引入两个 css）

- [ ] **Step 1: 写失败测试**

`src/renderer/src/features/reader/ParagraphPair.test.ts`：

```ts
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ParagraphPair from './ParagraphPair.vue'

describe('ParagraphPair', () => {
  it('loading：显示骨架，原文可见，不显示译文', () => {
    const w = mount(ParagraphPair, { props: { original: 'Hello.', state: 'loading' } })
    expect(w.find('.sk').exists()).toBe(true)
    expect(w.find('.original').text()).toBe('Hello.')
    expect(w.find('.tb-text').exists()).toBe(false)
  })

  it('ready：显示译文与注释列表', () => {
    const w = mount(ParagraphPair, {
      props: {
        original: 'Hello.',
        state: 'ready',
        translation: { translation: '你好。', notes: [{ term: 'Hello', note: '问候语' }], model: 'm', promptVersion: 2 }
      }
    })
    expect(w.find('.tb-text').text()).toBe('你好。')
    expect(w.findAll('.tb-notes li')).toHaveLength(1)
    expect(w.text()).toContain('〔1〕Hello')
    expect(w.text()).toContain('问候语')
  })

  it('error：显示原因，点击重试触发 retry 事件', async () => {
    const w = mount(ParagraphPair, { props: { original: 'Hello.', state: 'error', errorMessage: 'HTTP 500' } })
    expect(w.text()).toContain('翻译失败（HTTP 500）')
    await w.find('.tb-retry').trigger('click')
    expect(w.emitted('retry')).toHaveLength(1)
  })

  it('idle：有占位文案时显示占位', () => {
    const w = mount(ParagraphPair, { props: { original: 'Hello.', state: 'idle', placeholder: '尚未配置模型' } })
    expect(w.find('.tb-idle').text()).toBe('尚未配置模型')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/renderer/src/features` → Expected: FAIL，找不到 `ParagraphPair.vue`。

- [ ] **Step 3: 样式变量（色值只能出现在这个文件）**

`src/renderer/src/styles/tokens.css`：

```css
/* 字体与尺寸独立于色卡；颜色全部走 [data-palette] 角色变量 */
:root {
  --font-en: "Source Serif 4", Georgia, "Noto Serif SC", "Songti SC", SimSun, serif;
  --font-ui: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  --font-size-body: 17px;
  --line-height-body: 1.75;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 24px;
  --space-6: 32px;
  --radius-sm: 6px;
  --radius-md: 10px;
  --toolbar-h: 48px;
  --statusbar-h: 32px;
}

/* A 纸上书房（默认）：暖纸底 + 铜棕强调 */
[data-palette="paper"] {
  --bg: #f6f1e7;
  --surface: #fbf8f1;
  --surface-2: #efe8da;
  --text: #1f1b16;
  --text-2: #4a433b;
  --text-3: #9a8f82;
  --accent: #8b5e34;
  --accent-soft: rgba(139, 94, 52, 0.12);
  --accent-2: #4f7a5a;
  --rule: #e3d9c8;
  --rule-strong: #cfc2ad;
  --ok: var(--accent-2);
  --err: #a0432f;
  --shadow: 0 1px 2px rgba(31, 27, 22, 0.06);
}

[data-palette="paper"][data-theme="dark"] {
  --bg: #161418;
  --surface: #1d1a20;
  --surface-2: #26222a;
  --text: #e9e2d6;
  --text-2: #bfb5a7;
  --text-3: #7c7369;
  --accent: #d4a670;
  --accent-soft: rgba(212, 166, 112, 0.14);
  --accent-2: #8fbf9c;
  --rule: #2f2a33;
  --rule-strong: #3d3742;
  --ok: var(--accent-2);
  --err: #e08a74;
  --shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
}
```
色值来源：`docs/mockups/reader-v1.html` 第 21–37 行；若 mockup 后续改动，以 mockup 为准同步。

`src/renderer/src/styles/base.css`：

```css
*,
*::before,
*::after {
  box-sizing: border-box;
}

html,
body,
#app {
  height: 100%;
  margin: 0;
}

body {
  font-family: var(--font-ui);
  font-size: 13px;
  color: var(--text);
  background: var(--bg);
  -webkit-font-smoothing: antialiased;
}

button {
  font: inherit;
  color: inherit;
  background: none;
  border: 0;
  padding: 0;
  cursor: pointer;
}

button:disabled {
  opacity: 0.35;
  cursor: default;
}

:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
```

`src/renderer/src/main.ts`：在创建应用之前引入

```ts
import './styles/tokens.css'
import './styles/base.css'
```
并删掉模板的 `src/renderer/src/assets/main.css` 引用与文件（若存在）。在 `index.html` 的 `<html>` 标签加 `data-palette="paper" data-theme="light"`。

- [ ] **Step 4: 三个组件**

`src/renderer/src/components/SkeletonLines.vue`：

```vue
<script setup lang="ts">
withDefaults(defineProps<{ lines?: number }>(), { lines: 2 })
</script>

<template>
  <div class="sk" aria-hidden="true">
    <div v-for="i in lines" :key="i" class="sk-line" :class="{ short: i === lines && lines > 1 }" />
  </div>
</template>

<style scoped>
.sk {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.sk-line {
  height: 1em;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  animation: shimmer 1.4s linear infinite;
}
.sk-line.short {
  width: 62%;
}
@keyframes shimmer {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 1;
  }
}
</style>
```

`src/renderer/src/features/reader/TranslationBlock.vue`：

```vue
<script setup lang="ts">
import type { ParaState, Translation } from '@shared/types'
import SkeletonLines from '@renderer/components/SkeletonLines.vue'

defineProps<{
  translation?: Translation
  state: ParaState
  errorMessage?: string
  placeholder?: string
}>()

const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="tb" :data-state="state">
    <SkeletonLines v-if="state === 'loading'" :lines="2" />
    <div v-else-if="state === 'error'" class="tb-error" role="alert">
      <span>翻译失败{{ errorMessage ? `（${errorMessage}）` : '' }}</span>
      <button type="button" class="tb-retry" @click="emit('retry')">重试</button>
    </div>
    <template v-else-if="state === 'ready' && translation">
      <p class="tb-text">{{ translation.translation }}</p>
      <ul v-if="translation.notes.length" class="tb-notes">
        <li v-for="(n, i) in translation.notes" :key="i">
          <span class="tb-term">〔{{ i + 1 }}〕{{ n.term }}</span>
          <span class="tb-note">{{ n.note }}</span>
        </li>
      </ul>
    </template>
    <span v-else-if="state === 'idle' && placeholder" class="tb-idle">{{ placeholder }}</span>
  </div>
</template>

<style scoped>
.tb-text {
  margin: 0;
  font-family: var(--font-en);
  font-size: var(--font-size-body);
  line-height: var(--line-height-body);
  color: var(--text-2);
}
.tb-notes {
  margin: var(--space-3) 0 0;
  padding: var(--space-3) 0 0;
  list-style: none;
  border-top: 1px dashed var(--rule-strong);
  font-size: 13px;
  color: var(--text-3);
}
.tb-notes li {
  display: flex;
  gap: var(--space-2);
  margin-bottom: var(--space-1);
}
.tb-term {
  flex: 0 0 auto;
  color: var(--accent);
}
.tb-note {
  flex: 1 1 auto;
  min-width: 0;
}
.tb-error {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--err);
}
.tb-retry {
  padding: 2px var(--space-2);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  color: var(--text-2);
}
.tb-retry:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.tb-idle {
  color: var(--text-3);
}
</style>
```

`src/renderer/src/features/reader/ParagraphPair.vue`：

```vue
<script setup lang="ts">
import type { ParaState, Translation } from '@shared/types'
import TranslationBlock from './TranslationBlock.vue'

defineProps<{
  original: string
  translation?: Translation
  state: ParaState
  errorMessage?: string
  placeholder?: string
}>()

const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="pair" :data-state="state">
    <div class="original" lang="en">{{ original }}</div>
    <div class="translated" lang="zh-CN">
      <TranslationBlock
        :translation="translation"
        :state="state"
        :error-message="errorMessage"
        :placeholder="placeholder"
        @retry="emit('retry')"
      />
    </div>
  </div>
</template>

<style scoped>
.pair {
  display: flex;
  align-items: stretch;
  padding: var(--space-4) var(--space-5);
  border-bottom: 1px solid var(--rule);
  transition: background-color 0.15s;
}
.pair:hover {
  background: var(--surface);
}
.original,
.translated {
  flex: 1 1 50%;
  min-width: 0;
}
.original {
  padding-right: var(--space-5);
  font-family: var(--font-en);
  font-size: var(--font-size-body);
  line-height: var(--line-height-body);
  color: var(--text);
  white-space: pre-wrap;
}
.translated {
  padding-left: var(--space-5);
  border-left: 1px solid var(--rule);
}
</style>
```

- [ ] **Step 5: 跑测试确认通过**

Run: `npm run qa` → Expected: 全绿；`lint:arch ok`（组件里没有色值）。

- [ ] **Step 6: 提交**

```powershell
git add -A
git commit -m "feat(renderer): 色卡变量、基础样式、段落对与译文四态组件"
```

---

### Task 12: 阅读页、空状态与手工验收

**Files:**
- Create: `src/renderer/src/features/reader/Toolbar.vue`、`StatusBar.vue`、`InfoBanner.vue`、`ReaderView.vue`、`OpenBookScreen.vue`
- Modify: `src/renderer/src/App.vue`（覆盖）、`src/renderer/index.html`（title）

- [ ] **Step 1: 组件**

`src/renderer/src/features/reader/InfoBanner.vue`（错误 / 提示共用）：

```vue
<script setup lang="ts">
defineProps<{ message: string; actionLabel?: string; kind?: 'error' | 'info' }>()
const emit = defineEmits<{ action: [] }>()
</script>

<template>
  <div class="banner" :data-kind="kind ?? 'error'" role="status">
    <span class="banner-text">{{ message }}</span>
    <button v-if="actionLabel" type="button" class="banner-action" @click="emit('action')">
      {{ actionLabel }}
    </button>
  </div>
</template>

<style scoped>
.banner {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-5);
  border-bottom: 1px solid var(--rule-strong);
  background: var(--surface);
  font-size: 13px;
}
.banner[data-kind="error"] .banner-text {
  color: var(--err);
}
.banner[data-kind="info"] .banner-text {
  color: var(--text-2);
}
.banner-text {
  flex: 1 1 auto;
  min-width: 0;
}
.banner-action {
  flex: 0 0 auto;
  padding: 2px var(--space-3);
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  color: var(--accent);
}
</style>
```

`src/renderer/src/features/reader/Toolbar.vue`：

```vue
<script setup lang="ts">
defineProps<{
  bookTitle: string
  chapterTitle: string
  chapterIndex: number
  chapterCount: number
  canPrev: boolean
  canNext: boolean
}>()
const emit = defineEmits<{ prev: []; next: []; open: [] }>()
</script>

<template>
  <header class="toolbar">
    <button type="button" class="tb-open no-drag" title="打开其他书籍" @click="emit('open')">打开书籍</button>
    <div class="tb-book" :title="bookTitle">{{ bookTitle }}</div>
    <div class="tb-chapter">
      <button type="button" class="no-drag" :disabled="!canPrev" title="上一章（←）" @click="emit('prev')">‹</button>
      <span class="tb-chapter-title">{{ chapterIndex + 1 }} / {{ chapterCount }} · {{ chapterTitle }}</span>
      <button type="button" class="no-drag" :disabled="!canNext" title="下一章（→）" @click="emit('next')">›</button>
    </div>
  </header>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  height: var(--toolbar-h);
  padding: 0 var(--space-5);
  border-bottom: 1px solid var(--rule);
  background: var(--surface);
  -webkit-app-region: drag;
  user-select: none;
}
.toolbar button {
  -webkit-app-region: no-drag;
}
.tb-open {
  padding: 2px var(--space-3);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
}
.tb-book {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.tb-chapter {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-left: auto;
  color: var(--text-2);
}
.tb-chapter button {
  width: 24px;
  height: 24px;
  border-radius: var(--radius-sm);
  color: var(--accent);
  font-size: 18px;
  line-height: 1;
}
</style>
```

`src/renderer/src/features/reader/StatusBar.vue`：

```vue
<script setup lang="ts">
defineProps<{ done: number; total: number; model: string; busy: boolean; configured: boolean; settingsPath: string }>()
const emit = defineEmits<{ openSettings: [] }>()
</script>

<template>
  <footer class="status">
    <span v-if="!configured">
      尚未配置模型
      <button type="button" class="status-link" title="在资源管理器中显示 settings.json" @click="emit('openSettings')">
        去设置（{{ settingsPath }}）
      </button>
    </span>
    <span v-else-if="total === 0">本章无内容</span>
    <span v-else-if="done >= total">本章翻译完成 · {{ model }}</span>
    <span v-else>已译 {{ done }} / {{ total }} 段 · {{ model }}{{ busy ? '' : ' · 已暂停' }}</span>
  </footer>
</template>

<style scoped>
.status {
  display: flex;
  align-items: center;
  height: var(--statusbar-h);
  padding: 0 var(--space-5);
  border-top: 1px solid var(--rule);
  background: var(--surface);
  color: var(--text-3);
  font-size: 12px;
}
.status-link {
  color: var(--accent);
}
</style>
```

`src/renderer/src/features/reader/ReaderView.vue`：

```vue
<script setup lang="ts">
import { onMounted, onUnmounted } from 'vue'
import { useReaderStore } from '@renderer/stores/useReaderStore'
import { settingsApi } from '@renderer/api'
import Toolbar from './Toolbar.vue'
import StatusBar from './StatusBar.vue'
import InfoBanner from './InfoBanner.vue'
import ParagraphPair from './ParagraphPair.vue'
import type { AppError } from '@shared/types'

const store = useReaderStore()

function onKey(e: KeyboardEvent): void {
  if (e.key === 'ArrowLeft') store.prev()
  if (e.key === 'ArrowRight') store.next()
}
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))

const CONFIG_ACTION = '模型配置有误，请检查 settings.json 里的 baseUrl、model 与 apiKey'
function describe(e: AppError | null): string {
  if (!e) return ''
  return e.code === 'CONFIG' ? `${e.message}。${CONFIG_ACTION}` : e.message
}
</script>

<template>
  <div class="reader">
    <Toolbar
      :book-title="store.book?.title ?? ''"
      :chapter-title="store.chapter?.title ?? ''"
      :chapter-index="store.chapterIndex"
      :chapter-count="store.book?.chapterCount ?? 0"
      :can-prev="store.canPrev"
      :can-next="store.canNext"
      @prev="store.prev()"
      @next="store.next()"
      @open="store.openBook()"
    />
    <InfoBanner v-if="store.banner" :message="describe(store.banner)" action-label="打开 settings.json" @action="settingsApi.showFile()" />
    <InfoBanner v-else-if="store.notice" :message="describe(store.notice)" kind="info" />
    <main class="content">
      <ParagraphPair
        v-for="p in store.chapter?.paragraphs ?? []"
        :key="p.index"
        :original="p.text"
        :translation="store.translations[p.index]"
        :state="store.states[p.index] ?? 'idle'"
        :error-message="store.errors[p.index]?.message"
        :placeholder="store.settings && !store.settings.configured ? '尚未配置模型' : ''"
        @retry="store.retry(p.index)"
      />
    </main>
    <StatusBar
      :done="store.done"
      :total="store.total"
      :model="store.settings?.model ?? ''"
      :busy="store.queueBusy"
      :configured="store.settings?.configured ?? false"
      :settings-path="store.settings?.settingsPath ?? ''"
      @open-settings="settingsApi.showFile()"
    />
  </div>
</template>

<style scoped>
.reader {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.content {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  max-width: 1180px;
  width: 100%;
  margin: 0 auto;
}
</style>
```

`src/renderer/src/features/reader/OpenBookScreen.vue`：

```vue
<script setup lang="ts">
import { useReaderStore } from '@renderer/stores/useReaderStore'
import { settingsApi } from '@renderer/api'
import InfoBanner from './InfoBanner.vue'

const store = useReaderStore()
</script>

<template>
  <div class="open">
    <h1>双语对照阅读器</h1>
    <p>打开一本 .txt 或 .md 书籍：左侧英文原文，右侧中文译文与语境注释。</p>
    <button type="button" class="open-btn" @click="store.openBook()">打开书籍</button>
    <InfoBanner v-if="store.notice" :message="store.notice.message" />
    <p v-if="store.settings && !store.settings.configured" class="hint">
      尚未配置模型：请在
      <button type="button" class="hint-link" @click="settingsApi.showFile()">settings.json</button>
      中填入 apiKey。
    </p>
  </div>
</template>

<style scoped>
.open {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  height: 100%;
  text-align: center;
  color: var(--text-2);
}
.open h1 {
  margin: 0;
  font-family: var(--font-en);
  font-size: 28px;
  color: var(--text);
}
.open-btn {
  padding: var(--space-2) var(--space-5);
  border: 1px solid var(--accent);
  border-radius: var(--radius-md);
  color: var(--accent);
  font-size: 14px;
}
.open-btn:hover {
  background: var(--accent-soft);
}
.hint {
  font-size: 12px;
  color: var(--text-3);
}
.hint-link {
  color: var(--accent);
}
</style>
```

- [ ] **Step 2: 应用壳**

`src/renderer/src/App.vue`（覆盖模板）：

```vue
<script setup lang="ts">
import { onMounted } from 'vue'
import { useReaderStore } from '@renderer/stores/useReaderStore'
import ReaderView from '@renderer/features/reader/ReaderView.vue'
import OpenBookScreen from '@renderer/features/reader/OpenBookScreen.vue'

const store = useReaderStore()
onMounted(() => store.loadSettings())
</script>

<template>
  <ReaderView v-if="store.book" />
  <OpenBookScreen v-else />
</template>
```

`src/renderer/src/main.ts`：确认 `app.use(createPinia())` 在 `app.mount('#app')` 之前（模板默认已有）。`index.html` 的 `<title>` 改为 `双语对照阅读器`。删除模板里的 `components/HelloWorld.vue`、`assets/` 等未用文件，直到 `npm run lint` 不再报 unused。

- [ ] **Step 3: 质量门**

Run: `npm run qa` → Expected: 全绿。

- [ ] **Step 4: 手工验收（bet① 的完成定义）**

准备一本 TXT：从 `spikes/fixtures/huckfinn.epub` 导出（在 `spikes/` 目录执行一次）：

```powershell
cd spikes
node -e "import('./lib/epub.mjs').then(async m=>{const fs=await import('node:fs');const b=m.extractChapters('fixtures/huckfinn.epub');fs.writeFileSync('fixtures/huckfinn.txt',b.chapters.map(c=>c.paragraphs.map(p=>p.text).join('\n\n')).join('\n\n\n\n'))})"
cd ..
```
注意：导出时章节标题被去掉了，所以打开后会是多节（按 3 空行）而不是多章。bet① 验收只需"能读一章"即可。

```powershell
npm run dev
```
逐项核对并记录在 `.pm-wiki/log.md`：
1. 启动后显示空状态与「打开书籍」按钮；状态栏提示尚未配置时给出 settings.json 路径。
2. 点「打开书籍」选 `spikes/fixtures/huckfinn.txt` → 1 秒内左侧出现原文，右侧骨架屏。
3. 填入 key 后（Task 8 Step 7 已做）首段译文 ≤ 1 秒出现，随后逐段填充；注释段落下方出现虚线列表。
4. 关闭窗口再打开同一文件：译文重新生成（bet① 无缓存，这是预期）。
5. 把 settings.json 的 apiKey 改错 → 顶部出现红色横幅，译文停止，原文仍可读；改回后点「重试」恢复。
6. 按 `→` 切到下一节：原文切换，旧译文清空，新节从第 0 段开始翻译。
7. 窗口缩到 900×600：两栏仍各 50%，无横向滚动条。

Expected: 7 项全部符合。任何一项不符 → 修复后重跑 `npm run qa` 再测。

- [ ] **Step 5: 记录与提交**

在 `.pm-wiki/log.md` 追加：bet① 完成情况、验收 7 项结果、发现的 bug 与处理。
`.pm-wiki/decisions/` 新增 `ipc-result-envelope.md`（IPC 结果包代替抛异常的理由）与 `bet1-sequential-queue.md`（并发 1 → bet② 并发 4 的过渡设计）。

```powershell
git add -A
git commit -m "feat(renderer): 阅读页、空状态、章节切换与快捷键；bet① 完成"
```

---

## 自审记录

**Spec 覆盖（bet① 范围）**：dialog:openBook → Task 8；book:getChapter → Task 8；translate:paragraph → Task 7/8；settings:status / showFile → Task 6；parsePlainText / splitLong / decodeBuffer / parseTranslation / prompts → Task 2–5；useReaderStore → Task 10；ParagraphPair / TranslationBlock / SkeletonLines / Toolbar / StatusBar / ErrorBanner（本文命名 InfoBanner，错误与提示共用）→ Task 11–12；tokens / base → Task 11；错误矩阵七行 → Task 7（429/5xx/超时、CONFIG）、Task 8（文件三类）、Task 10（CONFIG 停队列、单段失败）、Task 12（未配置引导）；lint:arch → Task 1。无缺口。
**占位符扫描**：无 TBD / "稍后实现"。
**类型一致性**：`TranslateRequest`（Task 5 定义，Task 6 保持同字段）、`Result<T>`、`AppError`、`SettingsStatus`、`ParaState`、`ChapterRequest`、`BookService` 在各 Task 中同名同形；store 暴露的字段与 Task 12 模板引用一致（`book / chapter / chapterIndex / translations / states / errors / settings / banner / notice / queueBusy / canPrev / canNext / total / done / loadSettings / openBook / retry / prev / next`）。
