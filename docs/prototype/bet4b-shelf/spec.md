# bet④b「书架 + 进度记忆」技术规格

**Goal:** PRD FR-01 / FR-03 / FR-04 / FR-05 / FR-11——启动进书架；导入过的书记在书架上，显示书名、格式、章数、上次读到的位置；重新打开回到上次的章与段；文件失效可重新定位；可从书架移除。顺带补上 FR-15 里一直没做的"翻译从当前阅读位置开始"。

**Architecture:** 书架是主进程里的一个小文件 `userData/shelf.json`，只存"文件路径 + 书名 + 进度"，不存正文与目录（打开时重新解析，EPUB < 70 ms）。主进程新增 `shelfService`（纯记录存取）与 `ipc/shelf.ts`（编排：打开、重定位）；渲染层新增 `useShelfStore` 与书架页，阅读 store 学会"当前段落"与"恢复位置"。

**Tech Stack:** 无新依赖。沿用 `settingsFile` 的同步读写与"损坏当空"的约定、`translationCache` 的"内存为主"思路、设置页清空缓存的两步确认。

来源：`docs/pm/prds/2026-11-27-bilingual-reader-prd.md` FR-01/03/04/05/11/15；全局契约 `docs/prototype/bet1-ugly-version/spec.md`。

---

## 1. 范围

做：
- 书架文件、主进程存取服务、五个 IPC 通道。
- 书架页：列表（书名、格式、章数、读到的章、相对时间）、空状态（现打开引导）、失效书标灰、重新定位、两步确认移除。
- 阅读页：工具栏「书架」按钮；当前段落追踪；恢复到上次的章与段并把该段滚到视口顶部；翻译队列从该段开始。
- 进度按节流写盘：切章立刻写，滚动最多每秒一次，返回书架再写一次。

不做：封面、书架搜索 / 排序 / 拖拽、多书同时打开、把正文或目录存盘、跨设备同步、按比例估算阅读百分比。

## 2. 数据

### 2.1 文件 `userData/shelf.json`

```json
{
  "version": 1,
  "books": [
    {
      "id": "3f9a1c0e7b2d4a55",
      "filePath": "D:/books/huckfinn.epub",
      "title": "The Adventures of Huckleberry Finn",
      "format": "epub",
      "chapterCount": 46,
      "addedAt": 1764300000000,
      "lastOpenedAt": 1764386400000,
      "progress": { "chapterIndex": 11, "paragraphIndex": 34, "chapterTitle": "Chapter XII" }
    }
  ]
}
```

- `id` = `sha256(filePath).slice(0, 16)`，与 `bookService` 的 `bookId` 同一算法同一值（`bookIdOf` 提为共享函数）。
- `progress` 为 `null` 表示没读过（刚导入）。
- `chapterTitle` 随进度一起存，书架显示"读到 Chapter XII"不用重新解析。
- 文件不存在、JSON 损坏、字段形状不对的条目 → 跳过该条 / 当空书架，不抛错（与 `settings.json` 一致）。

### 2.2 类型（`src/shared/types.ts`）

```ts
export interface ReadingProgress {
  chapterIndex: number
  paragraphIndex: number
  /** 存进度时的章名，给书架显示 */
  chapterTitle: string
}
/** 落盘的一条记录 */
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
  /** 主进程 list 时用 existsSync 现算，不落盘 */
  exists: boolean
}
/** dialog:openBook 的新出参；added=false 表示这本书本来就在书架 */
export interface BookOpenResult {
  meta: BookMeta
  added: boolean
}
```

渲染进程永远拿不到 `filePath`（沿用 `BookMeta` 不带路径的既有边界）。

## 3. 主进程

### 3.1 `services/shelfService.ts`——只管记录，不碰对话框与解析

```ts
export interface ShelfService {
  /** 按 lastOpenedAt 倒序（没打开过的按 addedAt）；每条带 exists */
  list(): ShelfEntry[]
  /** 取某条的路径；不在书架返回 undefined */
  pathOf(bookId: string): string | undefined
  /** 打开成功后调用：不在就加入返回 true；在就更新 title / format / chapterCount / lastOpenedAt 返回 false */
  touch(meta: BookMeta, filePath: string): boolean
  /** 只改这一条的 progress；不在书架则忽略 */
  saveProgress(bookId: string, p: ReadingProgress): void
  /** 重定位成功后调用：改路径；id 按新路径重算 */
  updatePath(oldId: string, meta: BookMeta, newPath: string): void
  remove(bookId: string): ShelfEntry[]
}
export function createShelfService(deps: { shelfPath: string; exists?: (p: string) => boolean }): ShelfService
```

- 读写同步（文件几 KB），每次改动整文件写回；`exists` 默认 `existsSync`，测试注入。
- `updatePath` 与书架里另一条撞 id（同一本书从新位置早就导入过）：删掉旧条，进度写进那条（旧条没进度就保留那条原有的）。

### 3.2 `services/bookService.ts`

加一个 `pathOf(bookId): string | undefined`（给"对话框打开后登记进书架"用）；`bookId` 的计算改调共享的 `bookIdOf`。其余不变。

### 3.3 `ipc/shelf.ts`——编排

| 通道 | 入参 | 出参 | 行为 |
|---|---|---|---|
| `dialog:openBook`（改） | — | `BookOpenResult \| null` | 原流程；成功后 `shelf.touch(meta, path)`，`added` 一并返回 |
| `shelf:open` | `{ bookId }` | `BookMeta` | 路径由主进程从书架取；不在书架 → `FILE_NOT_FOUND`「这本书不在书架里」；文件读不到 → `bookService` 原有的 `FILE_NOT_FOUND` |
| `shelf:relocate` | `{ bookId }` | `ShelfEntry \| null` | 弹文件对话框（复用同一个 `pickFile`，过滤器三种格式）；取消返回 `null`；选中的文件 `openFile` 解析失败 → 原样抛 `AppError`，书架不动；成功 → `updatePath` + `touch`，返回更新后的条目 |
| `shelf:remove` | `{ bookId }` | `ShelfEntry[]` | 删记录，返回新列表。不碰原文件与译文缓存 |
| `shelf:saveProgress` | `{ bookId, progress }` | `void` | 渲染层的入参做形状校验（整数、非负），不合法直接忽略不抛 |
| `shelf:list` | — | `ShelfEntry[]` | |

`shelf:open` 成功后同样 `touch`（更新 `lastOpenedAt`）。所有通道经 `wrap()`。

**安全边界**：渲染层只传 `bookId`，任何让主进程读磁盘的路径都来自书架文件或系统对话框。

## 4. 渲染层

### 4.1 页面切换（`App.vue`）

`ReaderView v-if="store.book"`，否则 `Bookshelf`。挂载时 `shelf.load()`。

### 4.2 `stores/useShelfStore.ts`

```ts
books: Ref<ShelfEntry[]>
load(): Promise<void>                 // shelf:list
open(id): Promise<void>               // 调 reader.openFromShelf(entry)
remove(id): Promise<void>             // shelf:remove → books
relocate(id): Promise<void>           // shelf:relocate；返回条目则 open(entry.id)；null（取消）不动
notice: Ref<AppError | null>          // 重定位解析失败时显示在书架顶部；每次动作开始时清空
```

### 4.3 `features/shelf/Bookshelf.vue`

- 头部：「书架」+ 右侧「导入书籍」按钮（调 `reader.openBook()`）。
- 空书架：渲染现有的 `OpenBookScreen`（它只剩标题、说明、「打开书籍」按钮）。
- 每行：书名；第二行 `格式 · N 章`、`读到 {chapterTitle}`、相对时间；右侧「移除」（`hover` / 键盘聚焦可见）。
- `exists === false`：整行弱化，第二行换成「文件不存在 · 重新找到它」，点击行触发 `relocate` 而不是打开。
- 「移除」两步确认：第一次点变成「确认移除？」（副文案：不删除原文件，译文缓存保留），5 秒无操作复原；第二次点才删。同一时刻只有一行处于确认态。
- 点击行 → `open(id)`。

### 4.4 `features/shelf/relativeTime.ts`

`relativeTime(ts: number, now: number): string` → `刚刚`（< 1 分钟）/ `N 分钟前` / `N 小时前` / `昨天` / `N 天前`（≤ 30 天）/ `M月D日` / `YYYY年M月D日`（非今年）。

### 4.5 阅读页

**工具栏**：「打开书籍」左边加「书架」按钮，发出 `backToShelf`。

**当前段落**（`shared/core/readingPosition.ts`，纯函数）：

```ts
/** edges[i] = 第 i 段底边相对滚动容器顶边的偏移；返回第一个还没完全滚出顶部的段，都滚出去了返回最后一段 */
export function topVisible(edges: number[]): number
```

`ReaderView` 在 `.content` 的 `scroll` 事件里用 `requestAnimationFrame` 节流：读每个 `ParagraphPair` 根元素（带 `data-para={index}`）的 `getBoundingClientRect().bottom - contentRect.top`，喂给 `topVisible`，结果调 `store.setCurrentParagraph(i)`。段落高度不一，不能按比例估。

**恢复位置**：`reader.openFromShelf(entry)` → `shelf:open` → `book = meta` → 起点章 = `progress.chapterIndex`（越界则同"新导入"规则：第一个正文章）→ `loadChapter(章, 段)`，段越界则 0 → `chapter` 就绪后 `translateAll(段)`（现有的"先向后、再向前"队列）→ `ReaderView` 看到 `store.scrollTarget` 变化，`nextTick` 后把 `[data-para=段]` `scrollIntoView({ block: 'start' })`。新导入（无进度）走现有路径：第一个正文章、第 0 段。

存的位置在「前言」就回到前言，不替用户跳到正文。

**进度写盘**（`saveProgress()`）：需要 `book` 与 `chapter` 都就绪；内容 `{ chapterIndex, paragraphIndex: currentParagraph, chapterTitle }`。
- `loadChapter` 开始时立刻写一次（新章、第 0 段）；
- `currentParagraph` 变化时标记脏，定时器 1 秒到了且仍脏才写；
- `backToShelf()`：先写，再 `runToken++` 让在途队列作废、`book = null`；
- 调用失败静默（进度丢一次不影响阅读）。

**已在书架的提示**：对话框导入返回 `added === false` → 阅读 store 新增的 `hint: Ref<string | null>` 置为「这本书已在书架中，直接打开」，`ReaderView` 用现有的 `<InfoBanner kind="info">` 显示（与 `notice` 分开：`notice` 是 `AppError`，错误码里没有"提示"这一类）；下次 `openBook` / `openFromShelf` 开始时清空。

## 5. 边界与错误

| 情形 | 处理 |
|---|---|
| 书的文件被改过，章数变了 | 以重新解析为准（`touch` 更新 `chapterCount`）；进度章号越界 → 回到"新导入"起点 |
| 段号越界（该章变短了） | 从该章第 0 段开始 |
| 文件不存在，点行 | 走重定位；取消则停在书架 |
| 重定位选了个坏文件 | `AppError` 原样显示在书架顶部横幅，书架不动 |
| 重定位到书架里已有的另一条 | 合并为一条，进度保留 |
| `shelf.json` 损坏 | 当空书架；下次写入即修复 |
| 直接关窗口 | 最多丢最后 1 秒的滚动位置 |

## 6. 测试

- `shelfService.test.ts`：空 / 损坏文件、touch 的新增与更新、倒序、`exists` 注入、`saveProgress` 只改一条、`updatePath` 重算 id 与撞 id 合并、`remove`。
- `ipc/shelf.test.ts`：`shelf:open` 不传路径、不在书架的 `FILE_NOT_FOUND`、relocate 的取消 / 失败不动书架 / 成功、`saveProgress` 形状校验、`dialog:openBook` 的 `added`。
- `relativeTime.test.ts`、`readingPosition.test.ts`：边界值。
- `useShelfStore.test.ts`：load / remove / relocate 三种结果。
- `Bookshelf.test.ts`（jsdom）：空状态、行信息、失效样式与点击触发 relocate、两步确认（含超时复原、同时只有一行）。
- `useReaderStore.test.ts` 追加：从书架打开恢复到指定章段、越界回退、队列从该段开始、切章立刻写进度、滚动节流、返回书架写进度并作废队列、`added=false` 的提示。
- `ReaderView` 的 DOM 部分不写自动化测试（jsdom 没有布局），保持薄：只做"读 rect → 纯函数 → 调 store"。

## 7. PRD 覆盖

| 需求 | 落点 |
|---|---|
| FR-01 导入后 ≤ 3 秒出现在书架 | 打开即 `touch`，解析本身 < 100 ms |
| FR-03 书名 / 格式 / 章数 / 最近阅读时间、倒序、空状态 | §4.3 |
| FR-04 移除弹确认、不删原文件、缓存保留 | §4.3 两步确认；`remove` 只删记录 |
| FR-05 重复导入提示并直接打开 | `BookOpenResult.added` + `notice` |
| FR-06 非法文件不入库 | 既有行为：`openFile` 抛错即不 `touch` |
| FR-11 记录章 + 段、重开定位并滚到视口顶部 | §4.5 |
| FR-15 从当前阅读位置开始翻译 | §4.5 `translateAll(段)` |
