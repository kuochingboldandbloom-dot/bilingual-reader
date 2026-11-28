# bet④a「EPUB 解析」技术规格

**Goal:** PRD FR-01 / FR-02 / FR-06 的 EPUB 部分——用户直接打开 `.epub`，按目录切成章节与段落，和 TXT/MD 走完全相同的对照阅读与翻译链路；DRM 与损坏文件给可读原因且不入库。

**Architecture:** 纯函数解析器放在 `shared/core/epub/`（无 Electron / Node 依赖，只收 `Uint8Array`），输出与 `parsePlainText` 同形的 `Chapter[]`；主进程 `bookService` 按扩展名分派。spike R1（`spikes/lib/epub.mjs`，3/3 通过）为参考实现，平移为 TS 并补 EPUB 3 `nav` 目录与 DRM 判断。

**Tech Stack:** `fflate`（解压）、`fast-xml-parser`（container / OPF / NCX / encryption）、`node-html-parser`（XHTML → 块）；现有 `splitLong`（> 700 字按句切）。

来源：`docs/pm/prds/2026-11-27-bilingual-reader-prd.md` FR-01/02/06；`spikes/r1-epub/RESULT.md`；全局契约 `docs/prototype/bet1-ugly-version/spec.md`。

---

## 1. 范围

做：
- 打开文件对话框接受 `.epub`；`bookService.openFile` 按扩展名分派到 `parseEpub`。
- 目录驱动切章、三级退路、目录页过滤、0 段章丢弃、前言归组、> 700 字按句切分（单句超长的处理见全局契约 4.3，2026-11-28 修订）。
- **被出版社拆散的一句话并回去**（2026-11-28 验收补，用户选"句子完整优先于排版保真"）：诗句单独成 `<blockquote>`、对话 / 诗行做成普通 `<p>`，前后正文各一段——`something about | Stormed at with shot and shell | sung out…`。规则：前一段没有句末标点（或句末标点后紧跟小写单词）→ 并；"像标题的短行"（≤ 5 词、无标点：`THE END`、`About the Author`）不算截断句；引用块与标题行自己不开头（章首题词安全）；前言与分部标题页检测不并。`<br>` 拆开的块保留父标签，引用块里的诗行才认得出来。
- DRM（字体以外的加密）与损坏文件 → `FILE_UNREADABLE`，带可读原因。
- 书名取 OPF `dc:title`，缺省用文件名。

不做：图片、CSS 排版、固定版式 EPUB、"部 / 卷"两级目录、书内搜索、书架 / 进度记忆（归 bet④b）。

## 2. 接口

```ts
// src/shared/core/epub/parseEpub.ts
export type EpubMode = 'toc' | 'headings' | 'single'
export interface EpubBook {
  title: string
  /** 章节边界是怎么定的：目录 / 正文标题 / 整本单章 */
  mode: EpubMode
  chapters: Chapter[]
}
/** 解析失败一律抛 AppError（FILE_UNREADABLE）；正文 0 段由调用方判 FILE_EMPTY */
export function parseEpub(bytes: Uint8Array): EpubBook
```

`Chapter` / `ChapterMeta` 新增可选字段（`src/shared/types.ts`）：

```ts
export type ChapterKind = 'body' | 'front'
export interface ChapterMeta {
  index: number
  title: string
  paragraphCount: number
  /** 缺省 = body；只有 EPUB 首章之前的版权页 / 献词合成的那一章是 front */
  kind?: ChapterKind
}
```

`Chapter` 同样加 `kind?`。TXT/MD 不填。

内部模块（都只在 `shared/core/epub/` 内互相引用）：

```ts
// zip.ts
export function unzip(bytes: Uint8Array): Map<string, Uint8Array>   // 非 zip 抛 FILE_UNREADABLE
export function findOpfPath(files: ReadonlyMap<string, Uint8Array>): string
export function hasDrm(files: ReadonlyMap<string, Uint8Array>): boolean
export function joinPath(base: string, href: string): string          // 处理 ../ 与 %20，不碰 #

// opf.ts
export interface SpineDoc { path: string }
export interface Opf { title: string; spine: SpineDoc[]; tocPath: string | null }
export function parseOpf(files: ReadonlyMap<string, Uint8Array>, opfPath: string): Opf

// toc.ts
export interface TocLeaf { label: string; src: string }              // src = 路径[#fragment]，已 joinPath
export function parseNcx(files, ncxPath): TocLeaf[]
export function parseNav(files, navPath): TocLeaf[]                  // EPUB 3：<nav epub:type="toc">

// html.ts
export interface Block { tag: string; text: string; ids: string[] }
export function docToBlocks(html: string): Block[]

// parseEpub.ts
export function parseEpub(bytes: Uint8Array): EpubBook
```

## 3. 解析规则

### 3.1 容器与包
1. `unzip` 失败、缺 `META-INF/container.xml`、缺 OPF 文件 → `FILE_UNREADABLE`「不是有效的 EPUB 文件」。
2. `container.xml` 的 `rootfile full-path`；没有就取第一个 `.opf`。
3. DRM：存在 `META-INF/encryption.xml` 时，收集所有 `CipherReference URI`；**只要有一个 URI 不是字体**（扩展名 `ttf|otf|woff|woff2` 或路径以 `Fonts/` 开头）→ `FILE_UNREADABLE`「这本 EPUB 带 DRM 加密，无法读取」。只加密字体的正常读。
4. OPF：`metadata/dc:title`（去空白；空串视为没有）→ 书名；`manifest/item`（`id → href, media-type, properties`）；`spine/itemref` 的 `idref` 顺序 = 阅读顺序，manifest 里找不到的 itemref 跳过；目录文件 = `media-type` 为 `application/x-dtbncx+xml` 的 NCX，否则 `properties` 含 `nav` 的文档，都没有 → `tocPath = null`。spine 为空 → `FILE_UNREADABLE`。

### 3.2 XHTML → 块（`docToBlocks`）
- 删除 `script / style / head / nav`。
- `h1–h6`：一块，tag = 标签名。作锚点 / 退路标题；进不进正文见 §3 第 5 条（章名与装饰不进，其余进）。
- 块级 `p / blockquote / pre / dd / dt / td / th / figcaption`：一块 = 元素全文（空白压成单空格）。`p` 内含 `<br>` → 按 `<br>` 切成多块。
- 容器 `div / section / article / aside / body / main / header / footer / li / blockquote / td / dd / dt`：没有块级子元素 → 自身一块；有 → 直接文本子节点合成一块，再递归子元素。
- 其余元素（`span / a / em …` 出现在非块上下文）→ 递归子节点。
- 每块记录它自己和子孙的 `id`（给目录 fragment 定位）。

### 3.3 目录叶子
- NCX：递归 `navPoint`，**没有子 navPoint 的**才是叶子；`label = navLabel/text`，`src = content/@src`。空 label / 空 src 丢弃。
- EPUB 3 nav：`nav[epub:type~=toc]` 里递归 `ol > li`，`li` 没有子 `ol` 的才是叶子；`label = a` 文本，`src = a/@href`。
- 两个都没有 → 退路。

### 3.4 定位与切章（`parseEpub`）
1. 按 spine 顺序把所有文档的块串成一个数组；锚点表：`path` → 该文档第一块的下标，`path#id` → 该 id 所在块的下标。
2. 叶子定位优先级：`path#frag` 命中锚点 → 该块；`path` 命中 → 文档首块；都没命中 → **丢弃该叶子**。定位后按块下标升序；下标相同的只留第一个。
3. **退路**：叶子数为 0 → 取正文里 `h1–h3` 且 ≤ 60 字的块当叶子，数量在 2–200 之间才用（`mode = 'headings'`）；还不行 → 整本单章，标题 = 书名或「全文」（`mode = 'single'`）。有 NCX/nav 且至少一个叶子定位成功 → `mode = 'toc'`。
4. 第一个叶子之前的块 = 前言：有内容就合成第 0 章「前言」，`kind = 'front'`，段落按 `splitLong` 切。前言按文件拼，其中整页是目录条目的文件（判定同第 6 条）剔除；前言里没有章名，标题一律保留。
   **分部标题页**（验收补充）：NCX 常是平的、没有"部"，而书里有一页只写着 `The Window` 的文件。`mode = 'toc'` 时，**没被任何叶子引用、正文 1–2 段且总共 ≤ 60 字、末段不以句末标点收尾**的文件自成一章（标题 = 其文字，正文就是那一两行）。首章之前更严：书的第一个有内容的文件（书名页）永远不算，其余短页须紧挨第一章。已知误判面：紧挨第一章的献词页、书末单独成页的 `THE END` 会被当成短章——可接受，比部名页落成普通段落好。
5. 相邻两个叶子之间的块 = 一章：标题 = 叶子 label（空则「第 N 节」），段落 = 各块文本经 `splitLong`。**标题块**：切片第 0 块（章标记本身）不进；文本等于章名（忽略大小写，页眉重复的章名）不进；只含标点符号的（`* * *` 场景分隔）不进；**其余标题进正文**——出版社常拿 `h4` 当加粗放大排版（广告语、网址、作者名），整块丢弃就是丢内容（验收发现）。
6. **目录页过滤**：章标题匹配 `/^(contents|table of contents|目录)$/i`， 或段数 ≥ 5 且 ≥ 80% 段落是目录标签或匹配 `/^chapter\s+[ivxlc\d]+$/i` → 整章丢弃。
7. **0 段的章丢弃**（空隔页文件）。
8. 剩余章重新编号 `index = 0..n-1`，段落编号 `index = 0..m-1`；全部丢弃 → `chapters = []`。

### 3.5 不变量
- 任意块文本经 `splitLong` 后拼起来（空白压缩后）等于原文本——不丢字。
- `chapters[i].index === i`；`chapters[i].paragraphs[j].index === j`。
- 只有第 0 章可能是 `front`，且它后面至少有一个 `body` 章（否则前言也丢弃）。

## 4. 主进程接入

`bookService.openFile`：
- `SUPPORTED` 加 `.epub`；错误文案改为「请选择 .txt / .md / .epub」。
- `format === 'epub'`：`const { title, chapters } = parseEpub(bytes)`；`title` 为空才用文件名；`chapters.length === 0` → `FILE_EMPTY`。
- `Book.chapters` 带 `kind`。
- 文件对话框 filters：`{ name: '文本文件', extensions: ['txt', 'md', 'epub'] }`。

渲染进程：`openBook()` 打开后 `loadChapter(firstBodyChapter)`，不进「前言」（`ChapterMeta.kind === 'front'` 的跳过）。目录栏（`ChapterList`）对 `front` 章不显示序号、灰字。

## 5. 错误矩阵

| 情况 | 错误码 | 文案 |
|------|--------|------|
| 非 zip / 缺 container / 缺 OPF / spine 为空 | `FILE_UNREADABLE` | 不是有效的 EPUB 文件 |
| encryption.xml 含非字体资源 | `FILE_UNREADABLE` | 这本 EPUB 带 DRM 加密，无法读取 |
| 解析成功但 0 章 | `FILE_EMPTY` | 文件里没有可读的段落 |
| 扩展名不支持 | `FILE_UNREADABLE` | 暂不支持 .xxx 文件，请选择 .txt / .md / .epub |

## 6. 测试策略

- 单测（`*.test.ts`，测试内用 `zipSync` 现场打包最小 EPUB）：zip / DRM 两种 / joinPath；OPF（NCX 优先、nav 次之、无目录、缺 itemref）；NCX 嵌套取叶子；EPUB 3 nav 嵌套；`docToBlocks`（br 切分、容器、标题 ids）；`parseEpub` 全链路（多文件一章、三级退路、目录页过滤、0 段章丢弃、前言、重新编号、不变量）。
- 真书集成（`parseEpub.fixtures.test.ts`）：`tests/fixtures/epub/` 三本——Huck Finn 46 个正文章（目录 47 叶子，去掉目录页 Contents）、Lighthouse 46 个正文章（目录 43 叶子 + 3 个分部标题页）+ 1 前言、Old Man 1 章（均为 `body` 章数，前言另算），`mode` 分别 `toc / toc / single`；另断言三本共同的不变量：索引连续、无空段、正文里没有目录页。
- `bookService.test.ts`：`.epub` 走 `parseEpub`、书名取 dc:title、0 章 → `FILE_EMPTY`、`.xyz` → `FILE_UNREADABLE`。
- `useReaderStore.test.ts`：打开带前言的书，初始章 = 第一个 `body` 章。
- `ChapterList.test.ts`：front 章无序号。

手工验收（用户）：三本 EPUB 各开一次核对章数与目录；翻一章能出译文；`.txt` 改名 `.epub` 报「不是有效的 EPUB 文件」；商店买的 DRM 书报「带 DRM 加密」（有则验）。

## 7. 目录与职责

```
src/shared/core/epub/
  zip.ts         unzip / findOpfPath / hasDrm / joinPath
  opf.ts         OPF → { title, spine, tocPath }
  toc.ts         NCX / EPUB 3 nav → TocLeaf[]
  html.ts        XHTML → Block[]
  parseEpub.ts   编排 + 退路 + 过滤 + 前言 + 重新编号
tests/fixtures/epub/   huckfinn.epub  lighthouse.epub  oldman.epub（不入库，gitignore；本机自备，缺失时该测试跳过）
src/main/services/bookService.ts   按扩展名分派
src/main/index.ts                  对话框 filters
src/renderer/src/features/reader/ChapterList.vue   front 章样式
src/renderer/src/stores/useReaderStore.ts          初始章跳过前言
```

依赖：`fflate ^0.8`、`fast-xml-parser ^5`、`node-html-parser ^9`（运行时依赖，只在主进程被打包）。

## 8. 自审

- PRD 覆盖：FR-01（.epub）→ bookService + filters；FR-02（目录驱动、空目录退路、长段切分、目录页过滤、前言分组）→ §3；FR-06（DRM / 解析异常）→ §5。书架顶部 Toast 归 bet④b。
- 无占位符。类型：`ChapterKind` 在 types.ts 定义，`Chapter` / `ChapterMeta` 同步。
- 已知未覆盖：OPF 用 `dc:title` 带命名空间前缀变体（`<title>` 无前缀）→ `fast-xml-parser` 下两种都试；XHTML 非 UTF-8 编码不处理（三本样本与绝大多数 EPUB 都是 UTF-8）。
