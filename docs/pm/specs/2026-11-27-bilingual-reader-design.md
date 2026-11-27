# 双语对照阅读器 — 设计文档

| 字段 | 值 |
|------|----|
| 版本 | v1.0 |
| 日期 | 2026-11-27 |
| 状态 | 已确认（设计决策经用户逐项选定） |
| 代码名 | `bilingual-reader` |

## 1. 问题与定位

**问题**：已通过英语六级、掌握常见词汇与句式的中文读者，读英文原版书时卡在"本土语境"——俚语、双关、典故、时代与地域背景、制度与品牌名词。普通词典和机翻只给字面意思，不给语境。

**定位**：一款 Windows 桌面阅读器。左侧英文原文、右侧中文译文，段落级对齐；译文由用户自配的大模型生成，并**显式标注文化语境注释**。功能克制，只做"读原文 + 看懂语境"这一件事。

**一句话**：导入你自己的英文书，左边读原文，右边看懂。

## 2. 目标用户与核心场景

- 用户画像：六级水平、想读原版书、不愿频繁切词典。
- 场景 A：睡前读两章小说，想流畅读完，遇到不懂的梗顺便看注释。
- 场景 B：读非虚构/技术类英文书，需要准确译文对照理解。
- 场景 C：同一本书多次打开，译文不该重复付费。

## 3. 范围

### 首版（v1.0）做

- 导入 `.txt` / `.epub` / `.md`，解析章节与段落
- 成对行式左右对照阅读，当前段落高亮
- 打开章节后自动逐段翻译，译文带〔n〕语境注释
- 译文本地缓存、进度记忆、字号/行距/主题
- OpenAI 兼容接口配置（豆包 / DeepSeek / Ollama 等），密钥加密存储
- Windows 安装包（.exe）

### 明确不做（非目标）

- 内置书库、在线搜书、任何版权内容分发
- 生词本、笔记、划线、朗读、AI 对话
- 逐句对照（列为 v1.1 候选）
- PDF、MOBI、DRM 电子书
- 账号、云同步、多端
- 自动更新、代码签名分发
- 移动端（后续另立项迁微信小程序）

## 4. 核心用户流程

```
首次：设置 → 填 baseUrl / apiKey / model → 测试连接 → 保存
日常：书架 → 导入文件 → 打开书 → 选章节 → 左右对照阅读
       （译文自动生成，缓存命中即时显示）
结束：关窗口，进度自动保存
```

## 5. 关键设计决策

| 决策点 | 选择 | 备选与否决理由 |
|--------|------|---------------|
| 技术形态 | Electron + Vue 3 + TS（electron-vite） | PySide6 界面成本高且迁小程序要重写；纯 Web 版不像桌面软件 |
| 段落对齐 | **成对行式布局**：每个「原文段 + 译文段」渲染为一行并排，行高取较高者 | 两栏独立滚动同步算法易错位；上下折叠不是用户要的左右对照 |
| 翻译触发 | **打开章节自动逐段翻译**，并发 2，按序推进 | 点段才翻打断阅读；可视区域检测增加复杂度，v1.1 再议 |
| 书籍格式 | EPUB + TXT + Markdown | PDF 提取对齐质量差，明确不做 |
| 模型接入 | OpenAI 兼容 `/chat/completions`，三项可配 | 固定一家厂商限制用户；本地模型作备选而非首选 |
| 密钥 | 主进程 `safeStorage` 加密，绝不下发渲染进程 | 明文存 JSON 不安全 |
| 译注形式 | 译文内〔n〕标记 + 段落下折叠注释列表 | 脚注式 hover 在桌面端不易发现 |
| 缓存键 | `sha256(PROMPT_VERSION + model + 原文 + 上下文摘要)` | 不含 model 会串模型；不含版本会在改提示词后污染 |

## 6. 架构概览

三进程 + 一层共享纯逻辑（详见技能 `electron-vue-desktop-dev/references/architecture.md`）：

```
src/main       窗口、文件对话框、EPUB/TXT/MD 解析、LLM 调用、缓存与设置读写
src/preload    contextBridge 暴露 window.api（book / translate / settings）
src/shared     类型、IPC 契约、分章/段落切分纯函数、提示词模板
src/renderer   Vue 3：features/reader、library、settings；api/ 是唯一调 window.api 的地方
```

依赖方向单向：`renderer → api → shared ← main`。`shared` 不依赖 Electron/Node/浏览器 API，是未来迁小程序的零改动资产。

### 翻译流水线

```
打开章节
  → main 解析得到 paragraphs[]
  → renderer 立即渲染原文（译文区骨架屏）
  → renderer 对每段调用 translate.paragraph()
  → main：查缓存 → 命中返回 / 未命中 → 入队（并发 2）
  → LLM 返回 JSON {translation, notes[]} → 正则兜底解析 → 写缓存 → 返回
  → renderer 更新该段译文，状态栏进度 +1
```

## 7. 数据模型（shared/types）

```ts
interface Book        { id: string; title: string; filePath: string; format: 'epub'|'txt'|'md'; chapters: ChapterMeta[]; addedAt: number }
interface ChapterMeta { index: number; title: string; paragraphCount: number }
interface Paragraph   { index: number; text: string }
interface Translation { translation: string; notes: Note[]; model: string; promptVersion: string; createdAt: number }
interface Note        { n: number; term: string; note: string }
interface Settings    { llm: { baseUrl: string; model: string; temperature: number; timeoutMs: number }; reader: { fontSize: number; lineHeight: 'compact'|'normal'|'loose' }; theme: 'light'|'dark'|'system' }
interface Progress    { chapterIndex: number; paragraphIndex: number; updatedAt: number }
```

本地文件（`userData/`）：`settings.json`（含 `apiKeyEnc`）、`library.json`、`progress.json`、`cache/translations.json`。

## 8. 界面设计要点

- 1200×800 默认窗口，最小 900×600；顶栏 48px、底栏 32px、主区左右各 50%。
- 段落对组件 `ParagraphPair`：左原文右译文，当前段高亮；译文状态 `idle/loading/ready/error` 四态。
- 颜色、字号、间距全部走 CSS 变量（纸感暖白 / 深色两套），深色不用纯黑。
- 字体：正文衬线（Source Serif / Georgia / Noto Serif SC），界面无衬线。
- 快捷键：`←/→` 切章，`Ctrl +/-` 字号，`Ctrl + D` 主题。
- 完整规范见技能 `references/ui-design.md`。

## 9. 错误处理

| 层 | 情况 | 处理 |
|----|------|------|
| 导入 | 文件为空 / 编码非 UTF-8 / DRM / 解析异常 | 书架顶部 Toast 显示可读原因，不入库 |
| 阅读 | 书籍文件被移动或删除 | 打开时提示「文件不存在，请重新定位」 |
| 翻译 | 429 / 5xx / 超时 | 自动重试 2 次（1s、3s），仍失败该段标 error 可手动重试 |
| 翻译 | 401 / 404（key 或模型名错） | 停止队列，顶部横幅提示去设置页 |
| 翻译 | 返回非 JSON | 正则提取 `{...}`，再失败整段作为译文、无注释 |
| 系统 | 未配置模型 | 阅读页显示「去设置」引导，原文仍可读 |

## 10. 测试策略

- 纯逻辑（`shared/core`、`main/services` 中的解析与缓存键）用 Vitest 全覆盖：TXT/MD 分章、CRLF/BOM、EPUB 小 fixture、缓存键稳定性、提示词拼装。
- 组件只测 `ParagraphPair` 四态渲染与重试事件。
- 不测 Electron 窗口、IPC 本身、真实 LLM 请求。
- 质量门：`typecheck + lint + test` 全绿。

## 11. 迁移微信小程序的约束

1. 业务逻辑只在 `shared`，纯 TS。
2. 后端调用收敛在 `renderer/src/api/`，未来整层替换。
3. 样式只用 CSS 变量 + flex。
4. 数据模型保持 JSON 可序列化。

## 12. 开放问题

- v1.1 是否做逐句对照？
- 是否允许用户编辑译文并回写缓存？
- 状态栏是否显示 token 用量 / 费用估算？
- 超长章节（>300 段）是否需要「仅翻译前 N 段」开关？
