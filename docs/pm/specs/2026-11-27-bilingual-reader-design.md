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
| 颜色系统 | **色卡组**：12 个固定角色变量 × 3 套，按邻近/三角色/互补关系配色 | 单一配色不可换；颜色写死在组件里则改一处动全身。工作量经评估 ≤ 1 晚，不算兔子洞 |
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
- 段落对组件 `ParagraphPair`：左原文右译文，当前段高亮；译文状态 `idle/loading/ready/error` 四态。不显示页边段落编号（评审时用户确认去掉）。
- **颜色系统 = 色卡组**：页面所有颜色只能来自 12 个固定角色变量（底/面/面-2、文字三级、强调、次强调、分隔线两级、错误、阴影），换肤只换 `[data-palette]` 变量组，不改组件；字体与尺寸变量独立于色卡。首版 3 套：纸上书房（默认，暖纸+铜棕）、青黛（冷灰+靛蓝）、松烟（灰绿+松绿），各有浅/深两版。配色关系遵循：次强调取强调色的邻近色或三角色，错误色优先取强调色的互补色；与强调色邻近时必须配文字标签。角色定义、色值与对比度要求见 `docs/mockups/reader-v1-ui-spec.md`。**预算 ≤ 1 晚**，超时只保默认卡组。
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

## 12. 投入预算（Appetite）

- **首版总预算：20 个晚间**（每晚约 2 小时，≈ 4 周）。时间固定、范围可变：超预算只砍范围，不延期。
- 分配：spike 3 晚 → bet① 5 晚 → bet② 3 晚 → bet③ 3 晚 → bet④ 4 晚 → 收尾 2 晚。
- 工作方式：一次只推进一个 bet，不并行；不同时碰翻译流水线和 EPUB。

## 13. 核心与砍单顺序

**核心（缺一条就不是这个产品）**：FR-08 成对行式对照、FR-15 自动逐段翻译、FR-16 语境注释。

**支撑件，按「先砍」顺序**（自上而下，砍到预算够为止）：

1. FR-24 测试连接 → 保存后直接翻一段即可验证
2. FR-13 跟随系统 → 只留浅色 / 深色；同时 FR-28 色卡组只保默认「纸上书房」，砍青黛、松烟
3. FR-12 行距三档 → 只留字号
4. FR-10 当前段落高亮
5. FR-14 长段落折叠（已是 P2）
6. FR-25 密钥加密 → 退化为明文存储 + 设置页提示
7. FR-26 缓存管理界面（缓存本身保留）
8. MD 支持（与 TXT 共用管线，砍它省不了多少，故排在 EPUB 前）
9. EPUB 支持（最大风险项，熔断触发时砍）

**不可砍**：FR-02 解析、FR-03 书架、FR-09 切章、FR-17 缓存、FR-18/19/20 错误处理、FR-23 配置表单。

## 14. 兔子洞与 spike

| # | 兔子洞 | 为什么深 | 验证方法（各限 1 晚） | 通过标准 | 不通过怎么办 |
|---|--------|---------|----------------------|---------|-------------|
| R1 ✅ | EPUB 章节切分 | 不同出版社结构差异大；切错则对齐全错 | 取 3 本来源不同的真实 EPUB，用候选库跑一遍，人工核对章节边界 | 3 本中 ≥ 2 本章节边界与目录一致 | 只做 TXT/MD，EPUB 推到 v1.1 |

**R1 结果（2026-11-27，通过）**：3/3 本章节边界与目录一致（Huck Finn 47 章跨 49 个文件、Lighthouse 43 章、Old Man 空目录退为单章），解析均 < 70ms。结论与 5 条硬规则见 `spikes/r1-epub/RESULT.md`：目录驱动切章、空目录退路、> 700 字按句切分、目录页过滤、版权页归前言。决策：**自写解析器**（参考实现 `spikes/lib/epub.mjs`），不引入第三方 EPUB 库。附带影响：FR-15 队列起点改为当前阅读位置（单章 411 段的书真实存在）。

| R2 | LLM 输出稳定性与段落 1:1 | 模型拆段、JSON 不合法、过度注释都会让行式对齐崩 | 用 2 个候选模型各翻同一章（≥ 30 段），统计合法 JSON 率、一段对一段率、有注释段落占比 | JSON 合法 ≥ 95%；1:1 ≥ 98%；注释占比 20–40% | 调提示词 / 换模型 / 改为「译文 + 注释」两次请求 |
| R3 | 整章翻译耗时 | 200 段 × 并发 2 × 3 秒 ≈ 5 分钟 | 用 R2 的数据测单段延迟与限流阈值，试并发 2 / 4 / 8（DeepSeek 并发上限 2500，瓶颈更可能在本机与体验） | 首段 ≤ 5 秒可见；200 段章节 ≤ 2 分钟译完且无 429 | 提高并发，或改为可视区域优先 |

spike 产出是可丢弃的脚本 + 一组数据，不进正式代码（`spikes/lib/epub.mjs` 作为参考实现平移进正式代码，不算例外）。

## 15. 切片顺序（bets）

| bet | 内容 | 结束时能做什么 | 预算 |
|-----|------|---------------|------|
| ① 丑版本 | 脚手架 + TXT/MD 解析 + 成对行式对照 + 单段翻译（无缓存、无并发、无设置页，模型配置写在本地文件） | 用一本真实 TXT 读一章，看到译文与注释 | 5 晚 |
| ② 流水线 | 缓存 + 队列并发 + 进度 + 失败重试 + 切章中断 | 长章节可读，重复打开不花钱 | 3 晚 |
| ③ 设置 | 设置页 + 密钥存储 + 测试连接 + 主题 / 字号 | 换模型不用改文件 | 3 晚 |
| ④ EPUB | EPUB 解析 + 书架增强 + 进度记忆 | 导入 EPUB 正常读 | 4 晚 |
| ⑤ 收尾 | 打包 exe + 修 bug | 装在自己电脑上用 | 2 晚 |

规则：每个 bet 结束必须「能真的用」，不能用的 bet 不算完成。

## 16. 熔断点（Circuit Breaker）

- **检查点 1（第 3 晚，spike 结束）**：R1 不过 → 砍 EPUB；R2 不过 → 暂停 bet①，先改提示词或换模型。
- **检查点 2（第 8 晚，bet① 结束）**：还不能用真实 TXT 完整读一章并看到译文 → 砍 MD、砍书架（改为直接「打开文件」），只保 TXT + 对照 + 翻译。
- **检查点 3（第 14 晚，bet③ 结束）**：累计用时已超预算 50% 且 bet④ 未开始 → EPUB 推到 v1.1，先打包 TXT/MD 版 v1.0。
- 熔断不是失败：砍掉的内容进「开放问题（somewhere maybe）」清单，不进待办。

## 17. 成功标准与验证方式

done 的定义是「自己真的用它读书」，不是「FR 全部打勾」。

| 指标 | 目标 | 验证方式 |
|------|------|---------|
| 真实使用 | 用一本自己想读的书连续读 3 章 | bet⑤ 后自测，记录中途是否切词典 |
| 译文通顺率 | ≥ 90% 段落读起来无需回看原文 | 抽 3 章人工标记 |
| 注释有效性 | 有注释的段落占比 20–40%；注释「有帮助」≥ 70% | 同上抽样；> 60% 说明过度注释，调提示词 |
| 首开体验 | 打开章节后 5 秒内看到首段译文 | 秒表 |
| 费用 | 一章（约 100 段）翻译成本 ≤ 0.5 元（DeepSeek `deepseek-flash` 价位：高峰输入 2 元 / 输出 8 元每百万 tokens，关 thinking） | 账单核对 |

## 18. 技术未知清单

区别于开放问题：这里每项都配验证方法，验证完就删。

- [x] ~~EPUB 解析库选型~~ → spike R1 结论：自写（`fflate` + `fast-xml-parser` + `node-html-parser`，约 150 行）
- [ ] 候选模型在翻译任务上的实际质量与价格 → spike R2（脚本 `spikes/r2-llm/translate.mjs`，待 `.env`）
- [ ] 并发上限与 429 阈值 → spike R3（脚本 `spikes/r3-speed/measure.mjs`，待 `.env`）
- [ ] GB18030 回退：三本 EPUB 样本均为 UTF-8，未覆盖 → bet① 用 GB18030 编码的 TXT 测
- [ ] `safeStorage` 在目标 Windows 机器是否可用 → bet③ 第一晚
- [ ] 中文路径对 electron-builder 的影响 → bet⑤
- [ ] 阅读页 mockup 是否符合预期 → **编码前**出一版静态页面过目

## 19. 开放问题（somewhere maybe）

不整理、不排期，只记录。

- v1.1 是否做逐句对照？
- 是否允许用户编辑译文并回写缓存？
- 状态栏是否显示 token 用量 / 费用估算？
- 超长章节（>300 段）是否需要「仅翻译前 N 段」开关？
