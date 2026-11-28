# 双语对照阅读器 技术规格（bet① 丑版本 + 全局契约）

**Goal:** 用一本真实 TXT/MD 读一章，左侧英文原文、右侧中文译文逐段对齐，译文与语境注释由用户自配的 OpenAI 兼容模型生成（bet① 结束时必须能真的用）。
**Architecture:** Electron 三进程 + 一层共享纯逻辑。`shared` 放类型、IPC 契约、解析/提示词纯函数（零 Electron/Node/浏览器依赖，可迁小程序）；`main` 做文件读取、LLM 调用、设置读写；`renderer` 只做界面与队列调度，所有跨进程调用经 `renderer/api` 一层封装。
**Tech Stack:** Electron 45 + electron-vite 6 + Vue 3.5 + TypeScript + Pinia；Vitest 5 + @vue/test-utils；无 UI 组件库（样式全部手写，颜色只来自色卡变量）。
**Input:** PRD v1.3（`docs/pm/prds/2026-11-27-bilingual-reader-prd.md`）、设计文档（`docs/pm/specs/2026-11-27-bilingual-reader-design.md`）、UI Spec（`docs/mockups/reader-v1-ui-spec.md`）、spike 结论（`spikes/*/RESULT.md`）。

---

## 0. 范围与切片

本规格定义**全局契约**（类型、IPC 通道、目录边界、色卡变量），bet① 只实现其中标 ① 的部分。这样 bet②–⑤ 往里填实现即可，不改契约。

| 模块 | bet① ① | bet② ② | bet③ ③ | bet④ ④ | bet⑤ ⑤ |
|------|--------|--------|--------|--------|--------|
| 脚手架、别名、测试基建 | ✅ | | | | |
| TXT / MD 解析（分章、段落、BOM/CRLF、GB18030 回退） | ✅ | | | | |
| EPUB 解析（目录驱动、空目录退路、目录页过滤、前言分组） | | | | ✅ | |
| > 700 字段落按句切分（含不变量自检） | ✅ | | | | |
| 打开文件（系统对话框）→ 内存中的 Book | ✅ | | | | |
| 书架 / 最近阅读 / 进度记忆（FR-03/04/05/11） | | | | ✅ | |
| 成对行式对照 + 译文四态 + 注释列表 | ✅ | | | | |
| 章节切换（按钮 + ←/→） | ✅ | | | | |
| 自动逐段翻译队列（从阅读位置起、先向后） | ✅（并发 1，顺序） | ✅（并发 4、缓存、重试、切章中断、进度） | | | |
| 注释书内去重 | | ✅ | | | |
| 设置页（baseUrl / model / apiKey / 并发 / 字号 / 行距 / 主题 / 色卡） | 读本地 settings.json | | ✅（UI + safeStorage） | | |
| 色卡变量与默认「纸上书房」卡组（浅/深） | ✅（仅默认卡组，无切换 UI） | | ✅（切换） | | |
| 打包 exe | | | | | ✅ |

bet① 刻意不做：缓存、并发、书架、EPUB、设置页、快捷键以外的排版功能。它们的契约在本规格里已占位，但 bet① 不写空实现（YAGNI）。

## 1. 目录与职责

```
bilingual-reader/
  package.json / electron.vite.config.ts / tsconfig.*.json / vitest.config.ts
  src/
    main/
      index.ts                      app 生命周期、createWindow（1200×800，min 900×600）、register*Handlers()；③ 接线 safeStorage / nativeTheme / migrateApiKey
      ipc/book.ts                   dialog:open → 解析 → 返回 BookMeta；book:getChapter
      ipc/translate.ts              translate:paragraph（bet② 起带缓存）
      ipc/translate.ts / ipc/settings.ts / ipc/wrap.ts   handler 一律用 wrap() 包成 Result
      ipc/settings.ts               ③ settings:status/get/save/testConnection/listModels、cache:stats/clear、shell:openUserData
      services/bookService.ts       读文件 → 按扩展名分派：txt/md → decodeBuffer → parsePlainText；epub → parseEpub → 内存 Map<bookId, Book>
      services/llmClient.ts         OpenAI 兼容请求、重试、错误分类（fetch 可注入）；thinking 仅对 deepseek.com 发
      services/connectionTest.ts    ③ 测试连接：max_tokens 8 最小请求
      services/modelList.ts         ③.1 GET /models 拉取模型列表
      services/settingsFile.ts      读 userData/settings.json，合并默认值；③ saveSettings；③.1 keyring 存取 / 迁移
      services/secretStore.ts       ③ safeStorage 薄封装，不可用时 available=false
      services/translationCache.ts  ② 译文缓存（延迟落盘）；③ clear / stats
    preload/index.ts (+ index.d.ts) contextBridge 暴露 window.api
    shared/
      types.ts                      Book / ChapterMeta / Chapter / Paragraph / Translation / Note / Settings / SettingsView / SettingsPatch / AppError
      ipc-contract.ts               IPC 通道常量 + 请求/响应类型 + AppApi
      appearance.ts                 ③ 字号夹取、行距表、主题解析、色卡/主题/行距清单（纯函数）
      settingsForm.ts               ③ LLM_PRESETS（DeepSeek / 豆包 / 智谱 GLM / Kimi / Ollama / 自定义，各带静态模型候选与填写提示）、presetIdOf、applyPreset、hostOf、modelOptions、sanitizeLlm/sanitizeReader、maskKey、formatBytes
      core/text.ts                  stripBom / normalizeNewlines
      core/encoding.ts              decodeBuffer（UTF-8 严格 → GB18030 回退）
      core/parsePlainText.ts        TXT/MD → Chapter[]
      core/splitLong.ts             > 700 字按句切分（无丢失）
      core/epub/{zip,opf,toc,html,parseEpub}.ts  ④a EPUB → Chapter[]（纯函数，无 Node 依赖；fflate + fast-xml-parser + node-html-parser）
      core/parseTranslation.ts      模型输出 → { translation, notes }，含兜底
      core/concurrency.ts ②         clampConcurrency；core/notes.ts ② filterNewNotes
      prompts/index.ts              SYSTEM_PROMPT（v3 定稿）、buildUserPrompt、PROMPT_VERSION
    renderer/src/
      main.ts / App.vue             应用壳：空状态 / 阅读页 / 设置抽屉（③）
      api/guard.ts                  统一错误包装：IpcError → AppError
      api/index.ts                  window.api 薄封装（唯一允许出现 window.api 的目录）：bookApi / translateApi / settingsApi / cacheApi / shellApi
      stores/useReaderStore.ts      当前书 / 章节 / 段落译文状态 / 翻译队列
      stores/useSettingsStore.ts    ③ 设置视图、保存、测试、缓存统计、外观动作
      styles/tokens.css             字体、尺寸、三套色卡 × 浅深变量（唯一允许出现色值的文件）
      styles/base.css               reset 与全局排版
      features/reader/
        OpenBookScreen.vue          无书首页
        ReaderView.vue              阅读页：工具栏 + 段落对列表 + 状态栏
        ParagraphPair.vue           一行：左原文 / 右 TranslationBlock
        TranslationBlock.vue        译文四态 + 注释列表
        SkeletonLines.vue（components/）、ChapterList.vue、InfoBanner.vue
        Toolbar.vue / StatusBar.vue
      features/settings/
        SettingsPanel.vue           ③ 设置抽屉
        appearance.ts               ③ applyAppearance：写 <html data-palette/data-theme> 与字号/行距变量
```

**依赖方向（硬约束，`npm run lint:arch` 检查）：**
`renderer/features → renderer/api → shared ← main/services ← main/ipc`。
禁止：renderer 出现 `electron` / `window.api`（api 目录除外）；shared 出现 `electron` / `fs` / `path` / `window` / `document`。

## 2. 数据模型（`src/shared/types.ts`）

```ts
export type BookFormat = 'txt' | 'md' | 'epub'
export type ParaState = 'idle' | 'loading' | 'ready' | 'error'

export interface Note { term: string; note: string }
export interface Translation { translation: string; notes: Note[]; model: string; promptVersion: number }
export interface Paragraph { index: number; text: string }
export interface ChapterMeta { index: number; title: string; paragraphCount: number }
/** 下发给渲染进程的书的元信息，不含正文 */
export interface BookMeta { id: string; title: string; format: BookFormat; chapterCount: number; chapters: ChapterMeta[] }
/** 只存在于主进程内存 */
export interface Book extends BookMeta { filePath: string; chapterBodies: Paragraph[][] }
export interface Chapter { index: number; title: string; paragraphs: Paragraph[] }

export interface LlmSettings { baseUrl: string; model: string; apiKey: string; temperature: number; timeoutMs: number; concurrency: number }
export interface Settings { llm: LlmSettings; reader: ReaderSettings; lastDir: string }
export const DEFAULT_SETTINGS: Settings = {
  llm: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', apiKey: '', temperature: 0.3, timeoutMs: 30000, concurrency: 4 },
  reader: DEFAULT_READER,            // ③ { fontSize: 17, lineSpacing: 'normal', theme: 'system', palette: 'paper' }
  lastDir: ''
}
/** 给渲染进程看的状态：永远不含 apiKey */
export interface SettingsStatus { configured: boolean; model: string; concurrency: number; settingsPath: string }
/** ③ 设置页可见的配置；③.1 起密钥按接口主机名分组，只给掩码 */
export interface SettingsView {
  llm: Omit<LlmSettings, 'apiKey'>; reader: ReaderSettings; settingsPath: string
  secureStorage: boolean                                   // false = 本机不支持系统加密，密钥明文落盘（plain: 前缀）
  keyMasks: Record<string, string>                         // 'api.deepseek.com' → 'sk-****1234'
}
export interface SettingsPatch { llm?: Partial<Omit<LlmSettings, 'apiKey'>>; apiKey?: string; reader?: Partial<ReaderSettings> }  // apiKey 写进 hostOf(llm.baseUrl) 的槽位；省略/空 = 不改
export interface ConnectionTestForm { baseUrl: string; model: string; temperature: number; timeoutMs: number; apiKey?: string }  // apiKey 省略 = 用该主机已保存的
export interface ListModelsForm { baseUrl: string; apiKey?: string }                                              // ③.1 拉取模型列表，同上回退规则
export interface ConnectionTestResult { model: string; ms: number }
export interface CacheStats { count: number; bytes: number }

export type ErrorCode = 'FILE_NOT_FOUND' | 'FILE_EMPTY' | 'FILE_UNREADABLE' | 'CONFIG' | 'NETWORK' | 'RATE_LIMIT' | 'SERVER' | 'BAD_OUTPUT'
export interface AppError { code: ErrorCode; message: string; retryable: boolean; status?: number }
```

## 3. IPC 契约（`src/shared/ipc-contract.ts`）

| 通道 | 入参 | 出参 | 说明 |
|------|------|------|------|
| `dialog:openBook` | — | `BookMeta \| null`（用户取消返回 null） | 主进程弹对话框（过滤器 txt/md），解析并缓存到内存 |
| `book:getChapter` | `{ bookId, chapterIndex }` | `Chapter` | 越界 → `AppError{code:'FILE_UNREADABLE'}` |
| `translate:paragraph` | `TranslateRequest` | `TranslateResult`（= `Translation & { cached: boolean }`） | 主进程查设置 → 查缓存 → 命中返回（`cached: true`）/ 未命中调 LLM 并写缓存；错误抛 `AppError`（bet②） |
| `settings:status` | — | `SettingsStatus` | 阅读页用：configured / model / concurrency / settingsPath |
| `settings:get` ③ | — | `SettingsView` | 设置页打开时取：公开配置 + 密钥掩码 |
| `settings:save` ③ | `SettingsPatch` | `SettingsView` | 校验（`CONFIG`）→ 落盘 → 密钥经 safeStorage 加密 → 返回新视图；主题变化时同步 `nativeTheme.themeSource` |
| `settings:testConnection` ③ | `ConnectionTestForm` | `ConnectionTestResult` | 用表单值（key 留空用**该主机**已存的）发 `max_tokens 8` 最小请求，返回模型名与耗时 |
| `settings:listModels` ③.1 | `ListModelsForm` | `string[]` | `GET {baseUrl}/models`（Bearer = 表单 key 或该主机已存的），取 `data[].id` 排序去重，只留能输出文本的模型（剔掉 `domain` 为视频 / 图片 / 3D / 向量的，或 `modalities.output_modalities` 不含 `text` 的——方舟会把 48 个模型一起返回）；失败 → `CONFIG` 并带服务器原因，面板退回手动输入 |
| `cache:stats` ③ | — | `CacheStats` | 先 flush 再读文件大小：条数 + 字节 |
| `cache:clear` ③ | — | `void` | 清空内存与 `translations.json` |
| `shell:openUserData` ③ | — | `void` | 在资源管理器中打开 `%APPDATA%\bilingual-reader` |

```ts
export const IPC = {
  DIALOG_OPEN_BOOK: 'dialog:openBook',
  BOOK_GET_CHAPTER: 'book:getChapter',
  TRANSLATE_PARAGRAPH: 'translate:paragraph',
  SETTINGS_STATUS: 'settings:status',
  SETTINGS_GET: 'settings:get',
  SETTINGS_SAVE: 'settings:save',
  SETTINGS_TEST: 'settings:testConnection',
  SETTINGS_LIST_MODELS: 'settings:listModels',
  CACHE_STATS: 'cache:stats',
  CACHE_CLEAR: 'cache:clear',
  SHELL_OPEN_USERDATA: 'shell:openUserData'
} as const

export interface TranslateRequest {
  bookId: string
  bookTitle: string
  chapterIndex: number
  chapterTitle: string
  paragraphIndex: number
  text: string
  prevTail: string   // 上一段末尾 ≤ 200 字符，首段为 ''
}

export interface AppApi {
  book: {
    open: () => Promise<Result<BookMeta | null>>
    getChapter: (req: { bookId: string; chapterIndex: number }) => Promise<Result<Chapter>>
  }
  translate: { paragraph: (req: TranslateRequest) => Promise<Result<TranslateResult>> }
  settings: {
    status: () => Promise<Result<SettingsStatus>>
    get: () => Promise<Result<SettingsView>>                               // ③
    save: (patch: SettingsPatch) => Promise<Result<SettingsView>>          // ③
    test: (form: ConnectionTestForm) => Promise<Result<ConnectionTestResult>>  // ③
    listModels: (form: ListModelsForm) => Promise<Result<string[]>>             // ③.1
  }
  cache: { stats: () => Promise<Result<CacheStats>>; clear: () => Promise<Result<void>> }        // ③
  shell: { openUserData: () => Promise<Result<void>> }                     // ③（替代已删除的 settings:showFile）
}
```

**错误传递约定（结果包，不在 IPC 边界抛异常）**：Electron 把主进程 handler 抛出的错误转发到渲染进程时只保留 `message`（并加 "Error invoking remote method 'x':" 前缀），自定义的 `code` 字段会丢失。因此所有 handler 统一返回：

```ts
export type Result<T> = { ok: true; value: T } | { ok: false; error: AppError }
```

主进程用 `wrap(fn)` 包住业务函数把异常转成 `AppError`；渲染层 `api/` 用 `unwrap(result)` 把 `ok:false` 再抛成 `AppError`，store 只 catch 一种形状。`AppError.retryable` 由 `shared/errors.ts` 的 `appError(code, message, status?)` 按错误码推导（`RATE_LIMIT / SERVER / NETWORK` 可重试，其余不可重试）。

**安全约束**：`apiKey` 明文只存在于主进程内存；落盘为 `keyring: { <接口主机名>: <密文或 plain:key> }`（③.1 起，替代 `llm.apiKeyEnc`，启动时自动迁移）；任何 IPC 出参不得包含它，入参只在 `settings:save / testConnection / listModels` 里出现（用户刚输入的新值）。

## 4. 核心纯函数（`src/shared/core`）

### 4.1 `decodeBuffer(buf: Uint8Array): string`
先 `new TextDecoder('utf-8', { fatal: true })`，失败则 `new TextDecoder('gb18030')`。两者都是运行时内置，不引入依赖。

### 4.2 `parsePlainText(raw: string, format: 'txt' | 'md'): Chapter[]`
1. `stripBom` → `normalizeNewlines`（`\r\n`/`\r` → `\n`）。
2. 分章：
   - MD：行匹配 `^#{1,3}\s+(.+)$` 为章标题；
   - TXT：行匹配 `^(?:chapter|part|book|prologue|epilogue)\s+([ivxlc\d]+|[a-z][a-z' -]{0,30})\s*$`（忽略大小写）为章标题；
   - 命中的标题数 < 2 → 退路：连续 ≥ 3 个空行作为分隔；仍 < 2 章 → 单章「全文」。
3. 每章正文按空行切段；MD 去除行首 `>`、`- `、`* `、`+ `、`#`，代码围栏 ```` ``` ```` 内整体保留；每段 `trim`，空段丢弃。
4. 每段过 `splitLong`（≤ 700 字符）后 flatten；重编 `index` 从 0 连续。
5. 返回 `Chapter[]`，`title` 取标题行文本（无标题时「第 N 节」）。

### 4.3 `splitLong(text, maxLen = 700): string[]`
移植 `spikes/lib/epub.mjs` 的无丢失版本：惰性匹配句末标点 → 合并到 ≤ maxLen → 单句超长在空格处硬切。
**不变量**：`squash(pieces.join(' ')) === squash(text)`，测试必含 `(括号)、“引号”、Mr. 缩写、无句号长句` 四种探针。

### 4.4 `parseTranslation(raw: string): { translation: string; notes: Note[]; strict: boolean }`
依次尝试：直接 `JSON.parse` → 剥 ```` ``` ```` 围栏 → 抽取第一个 `{…}`。都失败则 `{ translation: raw.trim(), notes: [], strict: false }`。notes 只保留同时有 `term` 与 `note` 的项，最多 2 条。

### 4.5 提示词（`src/shared/prompts/index.ts`）
`PROMPT_VERSION = 3`（bet① 验收时加了「term ≤ 6 词」约束后升版），`SYSTEM_PROMPT` 基于 `spikes/lib/llm.mjs` 的 `PROMPTS.v2`。改提示词必须升版本，缓存钥匙含版本号。
`buildUserPrompt(req)`：
```
书名：{bookTitle}
章节：{chapterTitle}
上一段结尾（仅供理解指代，不要翻译）：…{prevTail}     ← prevTail 为空则不输出此行

待译段落：
{text}
```
LLM 请求体固定：`response_format: { type: 'json_object' }`、`max_tokens: 2000`、`temperature` 取设置；`thinking: { type: 'disabled' }` **只对主机名为 `deepseek.com`（含子域）的接口发送**（bet③ 修正，其他服务不再收到未知字段）。

## 5. 主进程服务（`src/main/services`）

### 5.1 `settingsFile.ts`
```ts
export function loadSettings(userDataPath: string, secrets?: SecretStore): Settings          // 每次读盘；apiKey = keyring[hostOf(llm.baseUrl)] 解密后的值
export function saveSettings(userDataPath: string, patch: SettingsPatch, secrets?: SecretStore): Settings   // 校验失败抛 CONFIG；patch.apiKey 写进（新）baseUrl 主机名的槽位
export function migrateKeyring(userDataPath: string, secrets: SecretStore): void   // ③.1 启动时把旧 llm.apiKeyEnc / 明文 apiKey 挪进 keyring[host]，幂等
export function readKeyring(userDataPath, secrets?): Record<host, plainKey>        // 主进程内部用
export function keyMasks(userDataPath, secrets?): Record<host, mask>                // 给设置页
export function keyFor(userDataPath, secrets, baseUrl): string                      // 测试连接 / 拉取列表的 key 回退
export function settingsPath(userDataPath: string): string
```
文件位置 `%APPDATA%/bilingual-reader/settings.json`。落盘形状 `{ llm: {…公开字段}, keyring, reader, lastDir }`。密文 = `safeStorage.encryptString` 后的 base64（不带前缀）；加密不可用时写 `plain:<key>`。槽位按接口主机名（`shared/settingsForm.hostOf`），不按预设：自定义服务天然分开，预设换地址不用迁数据。渲染层每次要用设置都重新 `loadSettings`（设置页保存后无需重启）。

### 5.2 `llmClient.ts`
```ts
export interface LlmDeps { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void> }
export async function translateParagraph(req: TranslateRequest, settings: LlmSettings, deps: LlmDeps = {}): Promise<Translation>
```
- POST `{baseUrl}/chat/completions`，Authorization Bearer。
- 状态码分类：401/403/404/402/400 → `CONFIG`（不可重试）；429 → `RATE_LIMIT`；5xx → `SERVER`；网络异常/超时（AbortController）→ `NETWORK`。错误信息尽量附带服务器返回的 `error.message`（去掉 request_id，≤120 字），用户才看得出是 key、模型名还是请求参数的问题。
- `response_format: json_object` 默认发送（`jsonMode !== false`）；提示词不含 "json" 的调用（如测试连接）必须 `jsonMode: false`，否则 DeepSeek 直接 400。
- `RATE_LIMIT / SERVER / NETWORK` 自动重试 2 次，间隔 1s、3s；`CONFIG` 立即抛出。
- 成功后 `parseTranslation`，返回带 `model`、`promptVersion`。

### 5.3 `bookService.ts`
```ts
export function createBookService(deps: { pickFile: () => Promise<string | undefined>; readBytes?: (p: string) => Promise<Uint8Array> }) {
  openByDialog(): Promise<BookMeta | null>     // pickFile → openFile(path)，取消返回 null
  openFile(filePath: string): Promise<BookMeta>
  getChapter(bookId: string, chapterIndex: number): Chapter
}
```
Electron 的 `dialog` 由 `main/ipc` 注入（`pickFile`），服务本身不 import electron，可用内存假数据测试。
```
`bookId = sha256(filePath).slice(0, 16)`（稳定可复现，bet④ 进度记忆按它存）。解析异常 → `FILE_UNREADABLE`；正文为 0 段 → `FILE_EMPTY`。
④a 起 `openFile` 按扩展名分派：`.epub` 走 `parseEpub(bytes)`（书名优先取 `dc:title`，缺失用文件名；DRM → `FILE_UNREADABLE`），`.txt` / `.md` 走 `parsePlainText`。`ChapterMeta.kind`（`'front'`）随元信息与 `getChapter` 透传，`front` 表示首章之前合成的前言。详见 `docs/prototype/bet4a-epub/spec.md`。

### 5.4 `translationCache.ts`（bet②）
```ts
export interface CacheEntry { translation: string; notes: Note[]; model: string; promptVersion: number }
export interface TranslationCache { get(key): CacheEntry | undefined; set(key, entry): void; flush(): void; clear(): void; stats(): CacheStats }
export function cacheKey(req: PromptInput, model: string): string   // sha256(PROMPT_VERSION + '\n' + model + '\n' + buildUserPrompt(req))
export function createTranslationCache(filePath: string): TranslationCache
```
文件 `userData/cache/translations.json`，形状 `{ version: 1, entries: Record<key, CacheEntry> }`。内存为主，`set` 后 300 ms 合并落盘，`app.on('will-quit')` 时 `flush()`。文件缺失 / 损坏 / 条目形状不对一律按未命中处理，不抛错。缓存里存模型返回的**原始注释**，去重不写回。`clear / stats`（③）供设置页的缓存管理使用（FR-26）。

### 5.5 `secretStore.ts`（③）
```ts
export interface SecretStore { available: boolean; set(v: string): string /* base64 */; get(enc: string): string }
export function createSecretStore(safeStorage: Electron.SafeStorage): SecretStore
```
`safeStorage.isEncryptionAvailable()` 为 false 时 `available=false`，settingsFile 据此走明文回退并在 `SettingsView.secureStorage` 里告知渲染层。

### 5.6 `connectionTest.ts`（③）
```ts
export async function testConnection(form: ConnectionTestForm, savedKey: string, deps?: LlmDeps): Promise<ConnectionTestResult>
```
复用 `llmClient.chatContent` 发 `max_tokens: 8` 的最小 chat 请求，不解析 JSON；返回实际模型名与耗时。错误走同一套错误码（401 → `CONFIG` 等）。

### 5.7 `main/ipc/settings.ts`（③）
`registerSettingsHandlers(deps: { userDataPath, secrets, cache, onThemeChange })`：`status / get / save / test / listModels`、`cache:stats / clear`、`shell:openUserData`。`save` 校验通过后写盘，再调 `onThemeChange(settings.reader.theme)` 同步 `nativeTheme.themeSource`（`system | dark | light`）。`test / listModels` 的 key 回退统一为 `keyFor(form.baseUrl)`——按表单里的服务取，不再取"整个配置唯一那把"。

### 5.8 `modelList.ts`（③.1）
```ts
export async function listModels(baseUrl: string, apiKey: string, fetchImpl = fetch, timeoutMs = 10000): Promise<string[]>
```
`GET {baseUrl}/models`，`Authorization: Bearer`；取 `data[].id`，只留聊天 / 文本模型（方舟实测返回 48 个，混着视频、图片、3D、向量模型），去重排序。没 key → `CONFIG`；非 2xx → `CONFIG` 并带服务器 `error.message`；响应没有 `data` 数组 → `BAD_OUTPUT`；网络 / 超时 → `NETWORK`。任何失败在面板上都只是一条提示，模型名退回手动输入。已实测：DeepSeek 返回 `deepseek-flash, deepseek-v4-pro`；方舟支持该接口，未开通的模型调用时返回 404 `ModelNotOpen`（所以方舟不做静态候选，只能拉取或手动输入）。

## 6. 渲染层

### 6.1 `useReaderStore`
```ts
state: { book: BookMeta | null; chapterIndex: number; chapter: Chapter | null
         translations: Record<number, Translation>; states: Record<number, ParaState>; errors: Record<number, AppError>
         banner: AppError | null; notice: AppError | null; settings: SettingsStatus | null; busy: boolean
         /* bet② */ cachedCount: number; allTranslations: Record<chapterIndex, Record<paraIndex, Translation>>
         visible: computed<Record<number, Translation>> }
actions:
  openBook()                       // 调 api.book.open；成功后 loadChapter(0)；换书时清空 allTranslations
  loadChapter(i)                   // 取章节；清空 translations/states/banner/cachedCount；调 translateAll()
  translateAll(startIndex = 0)     // 队列：先 [startIndex..末]，再 [0..startIndex-1]；开 N=clampConcurrency(settings.concurrency) 个 worker 轮流取段
  translateOne(paragraphIndex)     // states[i]=loading → api.translate → 写 translations 与 allTranslations；cached 则 cachedCount+1
  retry(paragraphIndex)
  nextChapter() / prevChapter()
```
遇到 `CONFIG` 错误：置 `banner`，`runToken+1` 停掉所有 worker，并把仍处于 `loading` 的段收回 `idle`，不再发请求。
`visible` = 当前章译文，注释按「章 → 段」顺序用 `shared/core/notes.filterNewNotes` 去重（术语不区分大小写，书内只显示一次，FR-16）；与请求返回顺序无关。

### 6.2 组件
| 组件 | Props | Emits | 要点 |
|------|-------|-------|------|
| `ReaderView` | — | — | 组合 Toolbar / ErrorBanner / 段落对列表 / StatusBar；监听 ←/→ |
| `ParagraphPair` | `original: string; translation?: Translation; state: ParaState; errorMessage?: string` | `retry` | `display:flex`，两栏各 `flex: 1 1 50%; min-width: 0`，行高取较高者 |
| `TranslationBlock` | 同上（去掉 original） | `retry` | idle：无内容；loading：骨架 2 行；error：红字 + 「重试」按钮；ready：译文 + 可选注释列表 |
| `SkeletonLines` | `lines?: number` | — | 流光动画 1.4s |
| `Toolbar` | `bookTitle, chapterTitle; chapterIndex/chapterCount; canPrev/canNext; tocOpen; fontSize; dark` | `prev/next/open/toggleToc/zoomIn/zoomOut/toggleTheme/openSettings` | `-webkit-app-region: drag` 只在外壳；按钮 `no-drag`；③ 加 A−/A+ · ☾/☀ · 「设置」 |
| `StatusBar` | `done/total/cached: number; model: string; busy; configured` | `openSettings` | 「已译 n / m 段 · 缓存 k · 模型」；未配置时「去设置」→ 打开设置页 |
| `InfoBanner` | `message: string; actionLabel?: string; kind?: 'error' \| 'info'` | `action` | 错误横幅与提示共用一个组件；CONFIG 错误的「打开设置」= 打开设置页（③，替代 showFile） |
| `OpenBookScreen` | — | — | 无书时的首页；未配置时「打开设置」 |
| `SettingsPanel` ③ | — | `close` | 右侧抽屉（440px，Esc / 点遮罩关闭）。三组：**模型**（预设下拉 = DeepSeek / 豆包 / 智谱 GLM / Kimi / Ollama / 自定义，切换时地址与默认模型名一起换、用户自填的保留；模型名是**下拉** = 预设静态候选 ∪ 该主机「拉取列表」结果 ∪ 末项「手动输入…」，当前模型不在候选里时自动落到手动输入并预填；预设没有静态候选（豆包 / Ollama / 自定义）且该主机存过 key 时，面板打开或切到该预设会**自动拉取一次**，拉过（含失败）不再自动拉；key 输入框留空 = 不改，提示"这家服务已保存：sk-\*\*\*\*1234"按表单里的地址显示；「测试连接」「保存模型设置」）、**阅读**（A−/A+ · 行距三档 · 主题三档 · 色卡三套，点即生效）、**数据**（缓存条数 / 大小、两步确认清空、打开数据文件夹、配置文件路径）。保存失败不关闭，显示 `settings.error` |

### 6.3 `useSettingsStore`（③）
```ts
state: { open: boolean; view: SettingsView | null; cache: CacheStats | null; saving; error: string
         testState: 'idle' | 'running' | 'ok' | 'error'; testMessage: string
         /* ③.1 */ modelsByHost: Record<host, string[]>; modelsState; modelsMessage }
getters: configured（= 当前配置主机的 keyMasks 非空）/ reader / isDark
actions:
  load()                 // settingsApi.get() + loadCache()
  save(patch)            // settingsApi.save → 更新 view → applyAppearance(view.reader) → useReaderStore().loadSettings()
  test(form) / clearCache() / zoom(delta) / toggleTheme() / setTheme(mode)
  keyMask(baseUrl)       // ③.1 按表单地址查掩码
  modelsFor(baseUrl) / listModels(form)   // ③.1 拉取结果按主机缓存在内存，重开清空
```
外观落地（`features/settings/appearance.ts`）：在 `<html>` 上写 `data-palette` / `data-theme`，并设置 `--font-size-body` / `--line-height-body`；`theme='system'` 时渲染层用 `matchMedia('(prefers-color-scheme: dark)')` 解析实际明暗并监听变化。

### 6.4 样式
- `tokens.css`：字体 / 尺寸变量 + 三套色卡 `[data-palette="paper"（纸上书房） | "indigo"（青黛） | "pine"（松烟）]` × `[data-theme="light" | "dark"]` 的角色变量（值取自 `docs/mockups/reader-v1.html`、`palettes.html`）。
- `base.css`：`reset`、正文 17px/1.75 衬线、界面 13px 无衬线、`:focus-visible` 2px accent 外框。
- 组件内只允许 `var(--xxx)`，出现 `#rrggbb` 即 lint 失败（自定义 Grep 检查，列入 `npm run lint:arch`）。

## 7. 错误处理矩阵（bet① 覆盖部分）

| 场景 | 主进程 | 渲染层 |
|------|--------|--------|
| 文件不存在 / 不可读 | `FILE_NOT_FOUND` / `FILE_UNREADABLE` | 顶部 Toast 3 秒（bet① 用 ErrorBanner 复用） |
| 解析后 0 段 | `FILE_EMPTY` | 同上 |
| 未配置 apiKey | `settings.status.configured=false` | 不发请求；每段译文区显示「尚未配置模型 · 去设置」；状态栏「去设置」打开设置页（③） |
| 401/404 | `CONFIG` | banner + 停队列 |
| 429/5xx/超时 | 重试 2 次后抛 `RATE_LIMIT/SERVER/NETWORK` | 该段 error 态 + 重试按钮 |
| 非 JSON 输出 | `parseTranslation` 兜底为整段译文 | 正常显示 |

## 8. 测试策略

| 层 | 测什么 | 不测什么 |
|----|--------|---------|
| `shared/core` | 全部纯函数：BOM/CRLF、三类分章、三种退路、splitLong 不变量、parseTranslation 四种输入、buildUserPrompt 两分支 | — |
| `main/services/llmClient` | 注入 fetch：成功、CONFIG 不重试、429 重试两次后成功、超时 → NETWORK | 真实网络 |
| `main/services/settingsFile` | 缺文件 → 默认模板；缺字段补齐 | — |
| `main/services/bookService` | 注入 readBytes：正常解析、文件不存在、0 段、未知 bookId | Electron dialog |
| `main/ipc/wrap` | 异常 → `{ ok:false, error }`，成功 → `{ ok:true, value }` | — |
| renderer `api/guard` | `unwrap` 对 ok/false 两种结果 | IPC 本身 |
| renderer `ParagraphPair` | 四态渲染 + retry 事件 | IPC、Electron |

质量门：`npm run typecheck && npm run lint && npm test` 全绿，另加 `npm run lint:arch`（依赖方向 + 色值检查）。

## 9. Mock 数据策略

- 解析测试用内联字符串 fixture（`src/shared/core/__fixtures__/`）：
  - `chapters-txt.ts`：3 章 TXT（含 CRLF + BOM）
  - `chapters-md.ts`：带 `#` 标题、列表、代码块
  - `no-heading.ts`：无标题、空行分隔
  - `gb18030.txt`：GB18030 编码字节（用 Buffer 字面量构造）
- LLM 用注入的假 fetch 返回 spike 真实输出样本（取 `spikes/r2-llm/out/r2-samples-v2.json` 前 3 条 raw）。
- 渲染层不 mock：bet① 在 `npm run dev` 下用真实 IPC 跑通；组件测试只传 props。
- 手工验收用书：`spikes/fixtures` 三本 EPUB 在 bet④ 才能用；bet① 用一本公版 TXT（如 Gutenberg《The Old Man and the Sea》不在公版，改用《Adventures of Huckleberry Finn》纯文本，由 spike 脚本导出为 `spikes/fixtures/huckfinn.txt`）。

## 10. 自审

**PRD 覆盖（bet① 内）**：FR-01（限 TXT/MD）→ `dialog:openBook`；FR-02（TXT/MD 部分）→ `parsePlainText` + `splitLong`；FR-06 → 错误矩阵；FR-07（无目录栏，bet④ 补）→ `Toolbar` 章节名 + 切换；FR-08 → `ParagraphPair`；FR-09（按钮 + ←/→）→ `ReaderView`；FR-15（并发 1）→ `translateAll`；FR-16（去重在 bet②）→ `TranslationBlock`；FR-18（自动重试 + 手动重试）→ `llmClient` + `retry`；FR-19 → `ErrorBanner`；FR-20 → `SettingsStatus`；FR-21（缓存计数在 bet②）→ `StatusBar`。
**bet① 明确不覆盖**：FR-03/04/05/10/11/12/13/14/17/21(缓存)/22–28 → 见 §0 切片表。
**占位符扫描**：无 TBD。
**类型一致性**：`TranslateRequest` / `Translation` / `AppError` / `SettingsStatus` 在 §2–§6 名称一致；`ParaState` 四值与组件 Props 一致。

## 11. 与 spike / 设计文档的偏差记录

| 项 | 原文档 | 本规格 | 原因 |
|----|--------|--------|------|
| bet① 并发 | 设计文档 §15 写"单段翻译" | 队列并发 1、顺序推进 | 先走通再加速；bet② 改 4 |
| 密钥存储 | 设计文档 §5 写 safeStorage | bet① 读明文 `settings.json` | safeStorage 在 bet③ 验证可用性后再上；明文文件位于用户目录、已 gitignore |
| 色卡变量名 | 开发技能 `ui-design.md` 旧名（`--bg-elevated` 等） | 采用 UI Spec 12 角色名 | 技能文档待同步更新（bet① Task 1 顺手改） |
| 章节目录栏 | FR-07 要求 | bet① 只在工具栏显示章节名与上下章 | 目录栏依赖章节元信息展示，bet④ 做书架时一起做 |
