# bet④b「书架 + 进度记忆」技术规格

**Goal:** PRD FR-01 / FR-03 / FR-04 / FR-05 / FR-06 / FR-11——启动进书架；用户"导入"一本书时，把它**复制进固定的书库文件夹**，之后书架按书库里的路径记住它：书名、格式、章数、上次读到的位置；重新打开回到上次的章与段；可从书架移除。顺带补上 FR-15 里一直没做的"翻译从当前阅读位置开始"。

**Architecture:** 主进程新增两样东西——`library`（书库文件夹：导入 = 校验 → 复制 → 去重）与 `shelfService`（`userData/shelf.json`：只存"书库路径 + 书名 + 进度"，不存正文与目录，打开时重新解析）。`ipc/shelf.ts` 负责编排；渲染层新增 `useShelfStore` 与书架页，阅读 store 学会"当前段落"与"恢复位置"。

**Tech Stack:** 无新依赖。沿用 `settingsFile` 的同步读写与"损坏当空"的约定、设置页清空缓存的两步确认、设置页"打开用户数据目录"的现成写法。

来源：`docs/pm/prds/2026-11-27-bilingual-reader-prd.md` FR-01/03/04/05/06/11/15；全局契约 `docs/prototype/bet1-ugly-version/spec.md`。

---

## 1. 范围

做：
- 书库文件夹 `文档\Bilingual Reader Library`（`app.getPath('documents')` 下，第一次导入时创建）；导入时复制、同名去重。
- 书架文件、主进程存取服务、IPC 通道。
- 书架页：列表（书名、格式、章数、读到的章、相对时间）、空状态、失效书标灰与重新找到、两步确认移除、底部书库位置与「打开书库文件夹」。
- 阅读页：工具栏「书架」按钮；当前段落追踪；恢复到上次的章与段并把该段滚到视口顶部；翻译队列从该段开始。
- 进度按节流写盘：切章立刻写，滚动最多每秒一次，返回书架再写一次。

不做：封面、书架搜索 / 排序 / 拖拽、多书同时打开、把正文或目录存盘、跨设备同步、阅读百分比、修改书库位置、按内容查重（见决策记录）。

## 2. 书库与书架数据

### 2.1 书库文件夹

- 位置：`path.join(app.getPath('documents'), 'Bilingual Reader Library')`；不做成设置项。
- 导入 = **复制**，源文件不动。文件保留原名。
- 书库里的副本归应用管，但用户可以手动放进去 / 删掉 / 备份——书架的 `exists` 标记和「重新找到它」就是为这种情况准备的。

### 2.2 导入的去重规则

| 情况 | 处理 |
|---|---|
| 书库里已有**同名且内容相同**的文件 | 不重复复制，直接用书库里那份 |
| 书库里已有**同名但内容不同**的文件 | 存成 `文件名 (2).ext`，再冲突则 `(3)`，以此类推 |
| 不同文件名、内容相同 | 算两本（按内容查重不在本期范围，见决策记录） |

### 2.3 文件 `userData/shelf.json`

```json
{
  "version": 1,
  "books": [
    {
      "id": "3f9a1c0e7b2d4a55",
      "filePath": "C:/Users/me/Documents/Bilingual Reader Library/huckfinn.epub",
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

- `id` = `sha256(filePath).slice(0, 16)`，与 `bookService` 的 `bookId` 同一算法同一值（`bookIdOf` 提为共享函数）。因为路径固定在书库里，同一本书永远同一个 id。
- `progress` 为 `null` 表示没读过（刚导入）。
- **验收补充（2026-11-28）**：文件里另有一块 `remembered: { [id]: ReadingProgress }`，记被移除的书读到哪里。`remove` 把进度挪进去；同一本书（同 id）再导入、`touch` 新建记录时接回来并清掉那一项。形状不对的项丢弃。
- `chapterTitle` 随进度一起存，书架显示"读到 Chapter XII"不用重新解析。
- 文件不存在、JSON 损坏、字段形状不对的条目 → 跳过该条 / 当空书架，不抛错（与 `settings.json` 一致）；条目在但 `progress` 形状不对 → 这一条保留、进度当作 `null`（书不该因为进度坏了就从书架上消失）。

### 2.4 类型（`src/shared/types.ts`）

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

渲染进程拿不到任何一本书的 `filePath`（沿用 `BookMeta` 不带路径的边界）；书库文件夹的位置可以给（底部显示用）。

## 3. 主进程

### 3.1 `services/library.ts`——书库文件夹里的事

```ts
export interface Library {
  dir: string
  /** 确保书库文件夹存在；返回书库里的目标路径（已按 §2.2 去重），reused=true 表示书库里已有同一份、无需复制 */
  planTarget(srcPath: string): Promise<{ destPath: string; reused: boolean }>
  /** 把 src 复制到 dest；失败时清掉写了一半的文件再抛 FILE_UNREADABLE */
  copy(srcPath: string, destPath: string): Promise<void>
}
export function createLibrary(deps: {
  documentsDir: string
  /** 默认 node:fs/promises 的这几个方法，测试注入 */
  fs?: {
    mkdir: (p: string, options: { recursive: true }) => Promise<unknown>
    copyFile: (src: string, dest: string) => Promise<void>
    readFile: (p: string) => Promise<Uint8Array>   // 同名比对内容用
    unlink: (p: string) => Promise<void>
  }
}): Library
```

- `planTarget` 不读整本书的内容做哈希，同名文件直接逐字节比对（`Buffer.equals`）。
- 源文件就在书库里（用户从书库文件夹里又选了一次）：`destPath === srcPath`，`reused=true`，不复制。

### 3.2 `services/shelfService.ts`——只管记录，不碰对话框与文件复制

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
  /** 重新找到之后调用：旧 id 的记录改指向新路径，id 换成 newId（= 新路径的 bookId），progress 原样保留 */
  updatePath(oldId: string, newId: string, newPath: string): void
  remove(bookId: string): ShelfEntry[]
}
export function createShelfService(deps: { shelfPath: string; exists?: (p: string) => boolean }): ShelfService
```

- 读写同步（文件几 KB），每次改动整文件写回；`exists` 默认 `existsSync`，测试注入。
- `updatePath` 与书架里另一条撞 id（重新找到的那份在书架里已经有记录）：删掉旧条，进度写进那条（旧条没进度就保留那条原有的）。

### 3.3 `services/bookService.ts`

`bookId` 的计算改调共享的 `bookIdOf`；`openByDialog` 删除（对话框挪进导入流程，`pickFile` 依赖随之移除），其测试迁到 `ipc/shelf.test.ts`。其余不变。

### 3.4 `ipc/shelf.ts`——编排

| 通道 | 入参 | 出参 | 行为 |
|---|---|---|---|
| `dialog:importBook`（替代 `dialog:openBook`） | — | `BookOpenResult \| null` | 见下方"导入流程"；`progress` 取登记后书架里这一条的进度 |
| `shelf:list` | — | `ShelfEntry[]` | |
| `shelf:info` | — | `ShelfInfo` | 书库文件夹位置，书架底部显示用 |
| `shelf:open` | `{ bookId }` | `BookMeta` | 路径由主进程从书架取；不在书架 → `FILE_NOT_FOUND`「这本书不在书架里」；文件读不到 → `bookService` 原有的 `FILE_NOT_FOUND`。成功后 `touch`（更新 `lastOpenedAt`） |
| `shelf:relocate` | `{ bookId }` | `ShelfEntry \| null` | 弹文件对话框；取消返回 `null`；选中的文件走导入流程的 2–5 步（解析源文件 → 定目标 → 需要才复制 → 以书库路径打开），任一步失败 → 原样抛 `AppError`，书架不动；成功后改为 `updatePath` + `touch`，返回更新后的条目 |
| `shelf:remove` | `{ bookId }` | `ShelfEntry[]` | 删记录，返回新列表。不碰书库里的副本，也不碰译文缓存；进度挪进 `remembered`，再导入时接回 |
| `shelf:saveProgress` | `{ bookId, progress }` | `void` | 入参做形状校验（整数、非负），不合法直接忽略不抛 |
| `shell:openLibrary` | — | `void` | `shell.openPath(书库目录)`，与现有 `shell:openUserData` 同一写法 |

**导入流程**（`dialog:importBook`）：

1. 对话框选文件（复用现有过滤器 `txt / md / epub` 与"记住上次目录"）；取消 → 返回 `null`。
2. **先解析源文件**（`books.openFile(src)`）——坏文件在这里就被拒，不会进书库（FR-06）。
3. `library.planTarget(src)` 定目标路径。
4. `reused` 为 false 才 `library.copy`。
5. `books.openFile(dest)`：以书库里的路径登记这本书（这样 `bookId` 对得上书架记录）；`shelf.touch(meta, dest)`；返回 `{ meta, added }`。

所有通道经 `wrap()`。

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
notice: Ref<AppError | null>          // 重新找到失败时显示在书架顶部；每次动作开始时清空
```

### 4.3 `features/shelf/Bookshelf.vue`

- 头部：「书架」+ 右侧「导入书籍」按钮（调 `reader.importBook()`）。
- 空书架：说明文案——"导入一本 .txt / .md / .epub 书籍。导入会把书复制到「文档\Bilingual Reader Library」，原文件不动。"——和「导入书籍」按钮。
- 每行：书名；第二行 `格式 · N 章`、`读到 {chapterTitle}`、相对时间；右侧「移除」（`hover` / 键盘聚焦可见）。
- `exists === false`：整行弱化，第二行换成「文件不在书库里 · 重新找到它」，点击行触发 `relocate` 而不是打开。
- 「移除」两步确认：第一次点变成「确认移除？」（副文案：只从书架移除，不删书库里的副本；阅读进度和译文缓存保留，再导入可接着读），5 秒无操作复原；第二次点才删。同一时刻只有一行处于确认态。
- 点击行 → `open(id)`。
- 底部一行小字：「书库：{目录路径}」+「打开书库文件夹」。

### 4.4 `features/shelf/relativeTime.ts`

`relativeTime(ts: number, now: number): string` → `刚刚`（< 1 分钟）/ `N 分钟前` / `N 小时前` / `昨天` / `N 天前`（≤ 30 天）/ `M月D日` / `YYYY年M月D日`（非今年）。

### 4.5 阅读页

**工具栏**：原「打开书籍」改名「导入书籍」；它左边加「书架」按钮，发出 `backToShelf`。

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

**已在书架的提示与位置**：导入返回 `added === false` → 阅读 store 新增的 `hint: Ref<string | null>` 置为「这本书已在书架中，直接打开」，`ReaderView` 用现有的 `<InfoBanner kind="info">` 显示（与 `notice` 分开：`notice` 是 `AppError`，错误码里没有"提示"这一类）；并且按返回的 `progress` 回到上次的位置——否则"从第一个正文章开始"会把存好的进度覆盖掉。下次 `importBook` / `openFromShelf` 开始时清空 `hint`。

## 5. 边界与错误

| 情形 | 处理 |
|---|---|
| 选了个坏文件 / DRM 书 | 第 2 步解析失败，`AppError` 原样返回；书库里不会出现它 |
| 复制失败（磁盘满、没权限） | 清掉写了一半的文件，`FILE_UNREADABLE`「复制到书库失败：…」；不进书架 |
| 书的文件被改过，章数变了 | 以重新解析为准（`touch` 更新 `chapterCount`）；进度章号越界 → 回到"新导入"起点 |
| 段号越界（该章变短了） | 从该章第 0 段开始 |
| 书库里的副本被用户删了，点行 | 走「重新找到它」（会重新复制一份进书库）；取消则停在书架 |
| 重新找到时选了个坏文件 | `AppError` 显示在书架顶部横幅，书架不动 |
| `shelf.json` 损坏 | 当空书架；下次写入即修复。书库里的文件都还在，重新导入即可 |
| 直接关窗口 | 最多丢最后 1 秒的滚动位置 |

## 6. 测试

- `library.test.ts`：书库目录按需创建、同名同内容不复制、同名不同内容 `(2)` / `(3)`、源文件就在书库里、复制失败清残留并抛 `FILE_UNREADABLE`。
- `shelfService.test.ts`：空 / 损坏文件、touch 的新增与更新、倒序、`exists` 注入、`saveProgress` 只改一条、`updatePath` 重算 id 与撞 id 合并、`remove`。
- `ipc/shelf.test.ts`：导入流程五步的顺序与短路（取消、解析失败不复制、复制失败不进书架、reused 不复制、`added` 真假）、`shelf:open` 不传路径、不在书架的 `FILE_NOT_FOUND`、relocate 的取消 / 失败不动书架 / 成功、`saveProgress` 形状校验。
- `relativeTime.test.ts`、`readingPosition.test.ts`：边界值。
- `useShelfStore.test.ts`：load / remove / relocate 三种结果。
- `Bookshelf.test.ts`（jsdom）：空状态、行信息、失效样式与点击触发 relocate、两步确认（含超时复原、同时只有一行）。
- `useReaderStore.test.ts` 追加：从书架打开恢复到指定章段、越界回退、队列从该段开始、切章立刻写进度、滚动节流、返回书架写进度并作废队列、`added=false` 的提示。
- `ReaderView` 的 DOM 部分不写自动化测试（jsdom 没有布局），保持薄：只做"读 rect → 纯函数 → 调 store"。

## 7. PRD 覆盖

| 需求 | 落点 |
|---|---|
| FR-01 导入后 ≤ 3 秒出现在书架 | 导入即 `touch`；解析 + 复制一本几 MB 的书远小于 3 秒 |
| FR-03 书名 / 格式 / 章数 / 最近阅读时间、倒序、空状态 | §4.3 |
| FR-04 移除弹确认、不删原文件、缓存保留 | §4.3 两步确认；`remove` 只删记录 |
| FR-05 重复导入提示并直接打开 | §2.2 同名同内容去重 + `BookOpenResult.added` + `hint` |
| FR-06 非法文件不入库 | §3.4 第 2 步先解析后复制 |
| FR-11 记录章 + 段、重开定位并滚到视口顶部 | §4.5 |
| FR-15 从当前阅读位置开始翻译 | §4.5 `translateAll(段)` |
