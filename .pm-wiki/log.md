# 工作日志

## 2026-11-27

- 完成需求探索（pm-brainstorming）：确认技术栈 Electron + Vue 3、成对行式对齐、整章自动翻译、EPUB/TXT/MD、OpenAI 兼容接口。
- 产出设计文档 `docs/pm/specs/2026-11-27-bilingual-reader-design.md`。
- 产出 PRD `docs/pm/prds/2026-11-27-bilingual-reader-prd.md`，共 27 条 FR（P0 17 条）。
- 功能需求摘要写入 `.pm-wiki/requirements/bilingual-reader.md`。
- 按 Shape Up 校准：设计文档新增第 12–18 节（投入预算 20 晚、核心与砍单顺序、3 个 spike、5 个 bet、熔断点、成功标准、技术未知清单）；PRD 升 v1.1：移出技术实现细节、固定值改默认目标值、新增 1.4 预算与第 6 节成功标准。
- 下一步：阅读页静态 mockup → spike R1–R3 → 技术规格与实施计划（pm-writing-plans）→ bet①。
- 界面先行：产出阅读页静态 mockup `docs/mockups/reader-v1.html`（浅/深主题、字号、目录折叠可操作）及 UI Spec `reader-v1-ui-spec.md`，视觉方向「纸上书房」。待用户过目。
- 用户评审通过：注释形式保留、气质认可；去段号；新增色卡组机制（FR-28，P1，预算 ≤ 1 晚）：12 个角色变量 × 3 套（纸上书房 / 青黛 / 松烟），对照页 `docs/mockups/palettes.html`。决策写入 `.pm-wiki/decisions/ui-visual-direction.md`；色卡角色与配色关系同步进开发技能 `electron-vue-desktop-dev/references/ui-design.md`。
- DeepSeek 核实：模型名改为 `deepseek-flash`，补价格与关闭 thinking；同步设计文档、mockup、技能 llm-integration.md。
- spike R1 完成（`spikes/r1-epub/inspect.mjs`，3 本真实 EPUB）：3/3 章节边界与目录一致，判定通过。结论 `spikes/r1-epub/RESULT.md`：目录驱动切章、空目录退路、>700 字按句切、目录页过滤、版权页归前言；决策自写解析器（参考实现 `spikes/lib/epub.mjs`）。PRD 升 v1.2（FR-02 / FR-15 / §4 / §5），设计文档 §14 R1 标记通过、§18 删除库选型。
- 待办：用户把 DeepSeek key 写入 `spikes/.env`（模板 `.env.example`）→ 跑 `npm run r2`、`npm run r3`。
- spike R2/R3 完成（deepseek-flash）。R2：74/74 严格 JSON 与 1:1，提示词 v1→v2 注释有用率 75%→85%、重复 2→0；"注释占比 20–40%"目标作废，改为"有用率 ≥ 70% + 书内去重"。R3：72 段并发 2/4/8 → 60/31/15 秒零限流，默认并发改 4，首段目标 5 秒→1 秒。结论见 `spikes/r2-llm/RESULT.md`、`spikes/r3-speed/RESULT.md`。
- 修复解析层按句切分丢字的 bug（排除型正则遇 ) " ” 整句吞掉）；改为无丢失匹配 + `spikes/lib/selftest.mjs` 不变量自检。设计文档 §14 记为正式代码必带测试。
- PRD 升 v1.3；设计文档 §14/§17/§18 更新。spike 阶段（检查点 1）通过：R1/R2/R3 全部 ✅，EPUB 保留，进入技术规格与实施计划 → bet①。
- 技术规格 `docs/prototype/bet1-ugly-version/spec.md`：全局契约（类型 / IPC 结果包 / 目录边界 / 色卡变量）+ bet①–⑤ 切片表；IPC 改为结果包（决策 `decisions/ipc-result-envelope.md`）。
- 实施计划 `docs/prototype/bet1-ugly-version/plan.md`：13 个 Task（Task 0–12），每步带完整代码与测试，GREEN 阶段写真实最小实现而非 stub（偏差已在计划头部说明）；决策 `decisions/bet1-sequential-queue.md`。
- 下一步：pm-executing-plans 逐 Task 执行 bet①；Task 8 后用户在 settings.json 填 key；Task 12 做 7 项手工验收。
- bet① Task 0–12 代码全部完成（分支 `feat/bet1-ugly-version`，提交 5dd514c / 8e223c8 / b457d82 / bda3ec5）。`npm run qa` 全绿：typecheck + lint + `lint:arch ok (35 files)` + 75 个测试。
- 执行中相对计划的偏差与修正（均已回写代码）：
  - 脚手架：交互式 `npm create @quick-start/electron` 在本环境挂起，改用 `npm pack @quick-start/create-electron` 解包模板；npm 10.9.8 arborist 解析 vitest peer 集崩溃（`edgesOut`），用 `--legacy-peer-deps` 绕过。
  - `parsePlainText`：① 全大写 `CHAPTER I` 未识别；② 只有一个标题时错误退回"按空行分节"（标题被当正文），改为仅无标题时退路；③ 移植 R1 的目录页过滤规则（连续 ≥5 个标题、标题间只有短行 → 目录；目录项后第一个非空行不是长段落则仍是目录项）。
  - `llmClient`：拆成 `chatContent`（单次 HTTP + 状态码→错误码）、`chatJson`（严格 JSON）、`translateParagraph`（重试 1s/3s + 宽容解析）三层，404 归 CONFIG。
  - `useReaderStore`：计划的 `translateOne` 在 await 后不校验 token（切章后迟到结果会写回），已修；`states` 加载章节时初始化为全 `idle`；CONFIG 错误时 `queueBusy=false`。计划测试"切章后 translations[0] 为 undefined"断言本身不对（新队列已合法填充），改为断言"迟到结果未写入"。
  - 主进程：对话框只在一处（`index.ts` 注入 `pickFile`），`ipc/book.ts` 只调 `openByDialog()`。
  - eslint 忽略 `spikes/** docs/** scripts/**`（研究脚本与 Node 脚本不受 TS 规则约束）。
- 冒烟：`npm run dev` 启动正常，渲染页 HTTP 200，`%APPDATA%\bilingual-reader\settings.json` 自动生成；用户 key 已从 `spikes/.env` 复制进去（未打印）。
- 端到端：用应用代码对《哈克贝利·费恩》第一章第一段真实调用 deepseek-flash，3.0 秒返回，译文 + 2 条注释（stretchers / the widow）解析正确。
- 验收素材：`spikes/fixtures/{huckfinn,oldman,lighthouse}.txt` 由 EPUB 导出并保留章节标题行；应用解析结果：Huck Finn 43 章 / 2473 段，老人与海 1 章 / 518 段，到灯塔去 43 章 / 899 段，最长段 ≤ 700。
- 技能同步：`electron-vue-desktop-dev/references/ui-design.md` §4 tokens 示例改为与 `tokens.css` 一致的 12 角色变量；去掉"序号"。
- 下一步：用户做 Task 12 的 7 项手工验收 → pm-branch-management 收尾分支。
- 用户验收反馈并修复：① 注释 term 为整句时撑坏布局（注释改上下两行、允许长词断行、禁止横向滚动；提示词 v3 限 term ≤ 6 词）；② 打开对话框记住上次目录（`settings.lastDir`）；③ 前后章按钮加大 + 「目录」面板可跳任意章（store.goTo）；④ 新增 `启动阅读器.cmd` 双击启动。用户确认"没什么问题"。
- 分支收尾（pm-branch-management）：`npm test` 77/77 通过；普通仓库、无远程；用户选择合并 → `feat/bet1-ugly-version` fast-forward 并入 `master`（13786e2），合并后测试通过，功能分支已删除。README 重写为项目说明 + 使用说明。
- 安全核验（上传 GitHub 前）：`spikes/.env`、`spikes/fixtures/` 均被 .gitignore 忽略；全部历史提交中无 `sk-` 密钥模式；settings.json 不在仓库内。
- 下一步：用户在 GitHub 新建空仓库 → `git remote add origin` + `git push -u origin master`。

## 2026-11-27 上传 GitHub

- 方案 B（GitHub CLI）：`gh` 2.106.0 便携解压到 `%LOCALAPPDATA%\Programs\gh\bin` 并加入用户 PATH（winget 需管理员弹窗，未用）。设备码登录两次失败原因：① 直连 `github.com/login/oauth/access_token` 超时；② GitHub 授权需 sudo 模式（邮箱验证码）。解法：`gh` 走系统代理 `HTTPS_PROXY=http://127.0.0.1:7890` + 用户完成邮箱验证后授权。已登录 `kuochingboldandbloom-dot`，git 协议 ssh（`~/.ssh/id_ed25519`）。
- `gh repo create bilingual-reader --private --source=. --remote=origin --push`：仓库 https://github.com/kuochingboldandbloom-dot/bilingual-reader （PRIVATE），`master` 推送成功并跟踪 `origin/master`，本地与远程一致（924fbcc）。
- 再次核验：仓库内唯一命中 `settings.json` 的是 `.vscode/settings.json`（编辑器格式化配置），无 key、无 fixtures、无 .env。
- 备注：本机命令行访问 github.com:443 需代理，之后 `gh` 命令一律带 `HTTPS_PROXY`；`git push` 走 SSH 不受影响。
- 下一步：bet②（按 spec.md 切片表）。

## 2026-11-27 bet②「流水线」

- 计划 `docs/prototype/bet2-pipeline/plan.md`（Task 0–7），执行分支 `feat/bet2-pipeline`。三个设计决定：缓存钥匙 = sha256(提示词版本 + 模型 + 完整用户提示词)；注释去重在渲染时按「章 → 段」顺序做、不写回缓存（`decisions/bet2-dedup-at-render.md`）；并发 worker 池放渲染进程，数量 = `settings.llm.concurrency`（夹到 1–8）。
- 新增：`shared/core/concurrency.ts`（clampConcurrency）、`shared/core/notes.ts`（filterNewNotes）、`main/services/translationCache.ts`（钥匙 + 单 JSON 延迟落盘）、`main/ipc/translate.ts` 的 `translateWithCache`。契约：`TranslateResult = Translation & { cached }`、`SettingsStatus.concurrency`。
- store：`translateAll` 改 worker 池；新增 `cachedCount` / `allTranslations` / computed `visible`；CONFIG 错误时把其他 worker 脚下的 loading 收回 idle。StatusBar 显示「缓存 n」。
- 与计划的偏差：① Task 1 改契约后 store 旧测试类型报错，把 Task 5 的 fixture 类型对齐提前到 Task 3 做，保证每个 Task 提交都 qa 全绿；② 两条新测试断言写错（p2 两条注释都已出现过应为空；换书后新书译文立刻填入，不能断言为空），改断言不改实现；③ `entries` 该用 const（lint 报错）。
- `npm run qa`：typecheck + lint（0 error）+ `lint:arch ok (39 files)` + 99 个测试全绿。
- 顺手修正 README 路线图：EPUB 按规格归 bet④（书架一起做），原表误写在 bet②。

## 2026-11-28 bet② 分支收尾

- 真实链路验证（临时 vitest，已删）：真实 key + 《哈克贝利·费恩》第一章前 8 段，经 `translateWithCache` 并发跑 1306 ms、0 命中；第二遍 8/8 命中、1 ms。
- 分支收尾（pm-branch-management）：`npm test` 99/99；普通仓库；用户选 1（本地合并）→ `feat/bet2-pipeline` fast-forward 并入 `master`（ed2890e），合并后测试通过，功能分支已删除。经验沉淀见 `synthesis/bet2-pipeline.md`。
- 待用户手工验收：重开程序（主进程改动需重启）→ 并发进度、切章回来命中缓存、同术语只注一次。
- 下一步：bet③ 设置页（模型 / 并发 / 字号 / 行距 / 深色 / 色卡、safeStorage、缓存管理）。
- 2026-11-28 用户手工验收 bet② 通过（重开程序后并发进度、切章缓存命中、同术语去重均正常）。

## 2026-11-28 bet③「设置页」

- 计划 `docs/prototype/bet3-settings/plan.md`（Task 0–7），分支 `feat/bet3-settings`。前置探针确认本机 Electron 44.11.6 / win32 的 safeStorage 可用（DPAPI），验证后删除。
- 设计决定：密钥落盘 `apiKeyEnc`，启动时自动把明文 `apiKey` 迁移为密文并删明文；加密不可用则明文回退并在设置页提示；渲染层只拿掩码（`decisions/bet3-apikey-enc.md`）。
- 契约：新增 `settings:get/save/testConnection`、`cache:stats/clear`、`shell:openUserData`，删除 `settings:showFile`；`SettingsView / SettingsPatch / ConnectionTestForm / CacheStats`；`Settings` 加 `reader`。
- 主进程：`secretStore.ts`（safeStorage 薄封装）、`settingsFile.ts` 重写（loadSettings 每次读盘 + 解密、saveSettings、migrateApiKey）、`connectionTest.ts`（max_tokens 8 最小请求）、`translationCache` 加 `clear/stats`、`ipc/settings.ts` 改依赖注入并接 `nativeTheme.themeSource`。
- 顺手修正：`thinking: { type: 'disabled' }` 只对 `deepseek.com` 主机发送，其他 OpenAI 兼容服务不再收到未知字段。
- 渲染层：`shared/appearance.ts`（字号夹取 14–22、行距三档、主题解析）、`shared/settingsForm.ts`（预设 / 校验 / 掩码 / formatBytes）、`useSettingsStore`、`SettingsPanel`（右侧抽屉：模型 / 阅读 / 数据三组）、`Toolbar` 加 A−/A+ · ☾ · 设置、`tokens.css` 三套色卡 × 浅深。
- 与计划的偏差：① eslint `no-unused-vars` 不认 `_` 前缀解构丢弃，settingsFile 改为显式 `publicOf`；② 缓存 `stats()` 的 `bytes` 是文件实际字节数（空文件 26 字节而非 2）；③ 新写的 `.sp-mask` 遮罩色一开始硬编码 rgba，为守住「色值只在 tokens.css」加 `--scrim` 变量；④ StatusBar 去掉 `settingsPath` prop，按钮改为「去设置」打开设置页；⑤ store / 组件测试需 `// @vitest-environment jsdom`。
- 执行中的坑（已修）：Edit 两次误删 import 行；git CRLF 规范化后 Write 报"modified since read"需重读。
- `npm run qa`：typecheck + lint（0 error）+ `lint:arch ok (46 files)` + 136 个测试全绿。
- 下一步：用户手工验收（主进程改动需重开程序）→ pm-branch-management 收尾 → 推送。
- 用户验收第 4 条发现 bug：「测试连接」用正确 key 也报 HTTP 400。复现（临时探针 + 真实 key）后确认原因是 `chatContent` 固定发送 `response_format: json_object`，而测试提示词 "Reply with exactly: ok" 不含 "json"，DeepSeek 拒绝。修复：`LlmCallOptions.jsonMode`（默认 true），`testConnection` 关掉；顺带把 400 归为 `CONFIG`（不可重试），所有失败状态把服务器 `error.message` 带进提示（去 request_id，≤120 字）。真实链路复验：正确 key 510 ms 通过；错 key → 401 CONFIG；错模型名 → 400 CONFIG 并提示 "The supported API model names are deepseek-flash, deepseek-v4-pro…"；错路径 → 404 CONFIG。140 测试全绿。
- 用户验收：切到「豆包（火山方舟）」预设后测试连接 404。原因是预设只换 baseUrl，模型名仍是 deepseek-flash、key 仍是 DeepSeek 的。改进：预设带默认模型名与填写提示，`applyPreset` 切预设时模型名若为预设默认值（或空）则一起换，用户自填的保留；方舟预设模型名留空并在输入框下提示"填接入点 ID（ep-）或 Model ID"，key 下方提示"与 DeepSeek 不通用"。顺带把方舟格式的 `Request id: …` 尾巴也从错误信息里去掉。142 测试全绿。

## 2026-11-28 bet③ 分支收尾

- 用户手工验收 8 项通过（含两轮修复后复验：测试连接 400、预设模型名）。
- pm-verification：`npm test` 142/142；工作区干净。
- pm-branch-management：普通仓库（git-dir == common-dir）；merge-base = master 头 `bbd50e4`；用户选「合并到 master」→ `--ff-only` 并入 `614dd02`，合并后 142/142，功能分支已删除。
- 收尾时发现 `tsconfig.*.tsbuildinfo` 被 `git add -A` 带入仓库，已 `git rm --cached` 并加入 `.gitignore`。
- 经验沉淀：`synthesis/bet3-settings.md`。欠债：按服务分别存 key（keyring），独立小分支做。

## 2026-11-28 bet③.1「多服务 key 钥匙串 + 模型下拉」

- 起因：用户验收 bet③ 时提出"切回 DeepSeek 要重输 key"，并要求模型名改下拉、补 GLM / Kimi。决定现在做（设置模块上下文还热，bet④ 不碰这块）。计划 `docs/prototype/bet3-1-keyring-models/plan.md`，分支 `feat/bet3-1-keyring-models`。
- 设计决定（`decisions/bet3-1-keyring.md`）：key 槽位按接口主机名不按预设；明文回退 `plain:` 前缀；启动 `migrateKeyring` 幂等迁移 `apiKeyEnc` / 明文；`SettingsView.keyMasks` 取代 `hasApiKey / apiKeyMasked`；模型候选 = 预设静态 ∪ `/models` 拉取 ∪ 手动输入。
- 新增：`main/services/modelList.ts`、`shared/settingsForm` 的 `hostOf / modelOptions / MANUAL_MODEL`、GLM / Kimi 预设、IPC `settings:listModels`、store 的 `keyMask / modelsFor / listModels`、面板的模型下拉与「拉取列表」。
- 与计划的偏差：① 测试夹具写错（keyring 明文值漏了 `plain:` 前缀，程序正确判为密文 → 空），改夹具不改实现；② 「手动输入」需要一个显式 `manual` 标记，否则选了手动后 getter 又把值算回列表项，文本框不出现；③ Pinia setup store 外取 state 不能带 `.value`；④ 预设下拉补 `data-testid`。
- 真实链路：`listModels` 对 DeepSeek 335 ms 返回 `deepseek-flash,deepseek-v4-pro`；错 key → 401 CONFIG。
- `npm run qa`：typecheck + lint（0 error）+ `lint:arch ok (47 files)` + 160 个测试全绿。
- 下一步：用户手工验收 7 项（含 GLM / Kimi 真实翻译）→ pm-branch-management 收尾。

### 2026-11-28 验收反馈修复（Task 6）

- 反馈 1「仍是 apiKeyEnc」：查文件确认迁移已在 10:36 启动时执行（`keyring` 有 deepseek + ark 两槽），用户看到的是重启前的旧文件。
- 反馈 2「豆包下拉前得先输 key」：用真实方舟 key 实测——`GET /api/v3/models` **支持**（200，48 个，混着视频 / 图片 / 3D / 向量模型）；内置静态 Model ID 不开通即 404 `ModelNotOpen`，所以方舟不能做静态候选。修法：① `listModels` 只留能输出文本的模型（按 `domain` 黑名单 + `output_modalities` 含 `text`）；② store 记录按主机的「拉过」（含失败），面板对无静态候选的预设在该主机存过 key 时自动拉一次，不重复；③ 方舟提示改写（拉取 / 开通 / 手动输入三选一）。
- 顺手确认：Chromium safeStorage 的主密钥在程序 userData 的 `Local State` 里，脱离程序解密会失败；临时探测用复制出来的副本，脚本已删。
- 测试断言纠错：切预设时用户自填的模型名保留，是设计行为。
- `npm run qa`：165 测试全绿。

### 2026-11-28 bet③.1 收尾

- 用户手工验收 7 项通过（含重开程序看 keyring 迁移、豆包 / DeepSeek 来回切不重填 key、方舟自动拉取）。
- pm-verification：`npm run qa` 在分支上 165 全绿 → pm-branch-management 四选项，用户选 1。
- `feat/bet3-1-keyring-models` 快进并入 master（`a345b8b..3e2d0ab`，7 个提交），合并后 master 上再跑 qa 165 全绿；分支已删。合并用 `git fetch . <branch>:master` 快进再 checkout，开着的开发模式程序没有触发重编译。
- 经验沉淀 `synthesis/bet3-1-keyring.md`；待办：GLM / Kimi 默认模型真实翻译未验证。

## 2026-11-28 bet④a「EPUB 解析」

- 范围：用户选方案 A，bet④ 拆成 ④a EPUB 与 ④b 书架 + 进度记忆。设计见 `docs/prototype/bet4a-epub/spec.md`、决策 `decisions/bet4a-epub.md`，计划 `docs/prototype/bet4a-epub/plan.md`（Task 0–10），分支 `feat/bet4a-epub`（从 master `7773316` 开）。
- 自写解析器平移 spike：`fflate` 解包 → `parseOpf`（spine / ncx 路径）→ `parseNcx / parseNav` → `docToBlocks` → `parseEpub` 编排。目录驱动切章，三级退路（NCX → EPUB 3 nav → 正文 h1–h3 → 整本单章），目录页过滤、0 段章丢弃、>700 字用 `splitLong`、首章之前的内容合成第 0 章「前言」（`kind: 'front'`）、DRM 判定。
- 与计划的偏差（均以仓库为准）：① fast-xml-parser v5 的 `isArray` 必须是函数，不能给数组名列表；② opf 测试夹具 spine 顺序写反；③ byHeadings 测试期望值算错（Beta 章 = b, c）；④ 三个测试辅助箭头函数缺返回类型被 lint 拦（已补）；⑤ Task 7 计划里 Huck Finn 的首末章标题是起草时的猜测——真实目录是「书名页、Contents、Notice、Explanatory、Chapter I…XLII、Chapter the Last」，去掉目录页后 46 个正文章，按 spike 报告改断言，解析器本身一次通过；⑥ 两次测试自身写错（Task 8 的 `getChapter` 用了新 service 实例、Task 9 没覆盖公共 mock），都改测试不改实现。
- 真书结果：Huck Finn 46 正文章 / 0 前言；Lighthouse 43 正文章 + 1 前言（版权页 62 段）；Old Man 单章 411 段 → 切分后 > 411。三本索引连续、无空段、正文无目录页。
- **样本版权问题**：Task 0 把三本 EPUB 当"公版书"入了库。核对 OPF 元数据发现是商业出版版本（The Floating Press / RosettaBooks / Holt）。提交未推送，用户决定移出仓库：`tests/fixtures/epub/` 加 gitignore、从分支历史移除、集成测试在样本缺失时跳过。README 隐私说明同步更正。
- `npm run qa`：typecheck + lint（0 error）+ `lint:arch ok (53 files)` + 198 个测试全绿。
- 下一步：用户手工验收 6 项（主进程有改动，需重开 `启动阅读器.cmd`）→ pm-branch-management 收尾。

### 2026-11-28 bet④a 验收反馈修复

- 用户反馈（《到灯塔去》）：其他阅读器里 Foreword 与 The Window 之间有一句 `To experience The RosettaBooks Connection…: www.RosettaBooks.com/ToTheLighthouse`，本程序里找不到。
- 查实：那句网址在书里是 `<h4><strong>`——出版社拿标题标签做加粗放大。`parseEpub` 的 `toParas` 原先把切片内**所有**标题块当"章名"整块丢弃，于是丢了内容。统计三本书：Huck Finn 被丢 50 个标题（47 个 `*` 场景分隔 + 书名页 `MARK TWAIN` 等）、Lighthouse 5 个（网址 ×2、`VIRGINIA WOOLF`、书名 ×2）。
- 规则改为：切片第 0 块（章标记）不进；文本等于章名（忽略大小写）不进；纯标点符号（`* * *`）不进；**其余标题进正文**。原用例"h4 同样不进正文"编码的正是错规则，按新规则改断言（不是为绿改）。
- 顺带发现并修：书自带的目录页在首章之前时不受"目录页过滤"约束，Lighthouse 前言里混着 43 行 `Chapter N` 链接文字。现在前言按文件拼，整页是目录条目的文件剔除；`isContentsPage` 的判定同时认目录标签。
- 三本真书章数不变（46 / 43 / 1），新增真书断言钉住网址出现两次、前言无目录行、章名不重复进正文。
- "大写/格式丢失"：核对 `stylesheet.css`，全表没有 `text-transform`，文件里文字就是 `The Window`（斜体、加粗、1.4em、右对齐）。本程序按规格不解析 CSS，所以丢的是斜体加粗字号对齐，不是大小写；用户另一款软件显示全大写的来源未核实。
- **未修、待用户定**：分部标题页（`The Window` / `Time Passes` / `The Lighthouse`）不在 NCX 里，目前落成相邻位置的普通段落（前言最后一段、第一部 Chapter 19 末段、第二部 Chapter 10 末段），且会送去翻译；NCX 是平的、章号每部重排，目录里出现三个 `Chapter 1`。规格明确"不做两级目录"，是否用"未入目录的短标题页自成一章"处理，等用户决定。
- `npm run qa`：201 测试全绿。

### 2026-11-28 bet④a 分部标题页（用户选 A）

- 问题：《到灯塔去》分三部、章号每部重排，NCX 是平的只有 `Chapter 1–43`，三个部名页不在目录里 → 目录栏三个 `Chapter 1`，部名落成相邻章的普通段落并被送去翻译。
- 规则（`mode = 'toc'`）：没被叶子引用、正文 1–2 段且 ≤ 60 字、末段不以句末标点收尾的文件自成一章；首章之前更严——书的第一个有内容的文件（书名页）永远不算，其余短页须紧挨第一章。
- 调试中踩掉的三个误判（都写成了测试）：① 书名页 `TO THE LIGHTHOUSE / VIRGINIA WOOLF` 同样"短且未入目录"，排最前面会把版权页、目录页、eForeword 整个吞成正文章、前言消失（Lighthouse 变 47 章）；② 版权页 / 献词页常紧挨第一章，所以"紧挨"不够，加"不是第一个内容文件"；③ **章的续页尾巴**（跨文件一章的最后一个文件只剩一段短句）在结构上与部名页完全相同，Huck Finn 的章就跨 3–4 个文件——只能靠文字区分，部名页不以句末标点收尾。
- 顺带修上一轮带进的小回归：前言改成按文件拼后，每个文件的第一个标题被当章标记丢了（书名页的 `TO THE LIGHTHOUSE`）；前言里没有章名，标题一律保留。
- 结果：Huck Finn 46 / Lighthouse 46（43 + 3 部名页）/ Old Man 1。断连一次（环境离线约一小时），恢复后先核对工作区再续做，未重放任何写入。
- 已知误判面：紧挨第一章的献词页、书末单独成页的 `THE END` 会被当成短章，可接受。

### 2026-11-28 bet④a 收尾

- 用户手工验收通过（网址回来、部名页独立成章、前言首尾正确）。
- pm-verification：分支上 `npm run qa` 退出码 0 —— lint 0 error、`lint:arch ok (53 files)`、202 测试全绿；工作区干净；普通仓库（非 worktree）；基线 master `7773316` = origin/master，分支领先 17、落后 0。
- pm-branch-management 四选项，用户选 1。先 `git fetch origin` 确认远端未动，再 `git fetch . feat/bet4a-epub:master` 快进（`7773316..1595aa0`，17 个提交）后 checkout master——开着的开发模式程序没有触发重编译。合并后 master 上再跑 qa：202 全绿。分支已删。
- 经验沉淀 `synthesis/bet4a-epub.md`。下一步：推送 master；bet④b（书架 + 进度记忆）待设计。

## 2026-11-28 bet④b「书架 + 导入书库 + 进度记忆」

- 范围：设计四段获批 → 用户提出关键改动"导入即复制进书库，这样不会重复计算、路径都是同一个"，**否决了初版"原地打开 + 路径哈希当 id"**（同一本书换个位置会算成两本）→ `interaction_ask` 定两点：「打开但不复制」入口不保留；书库放文档文件夹下 → 用户要求文件夹用英文名，定 `Bilingual Reader Library`。"不同文件名同内容算两本"用户回复"行不做就不做吧"，不做。规格 `docs/prototype/bet4b-shelf/spec.md`、决策 `decisions/bet4b-shelf.md`、计划 `docs/prototype/bet4b-shelf/plan.md`（Task 1–10 + 手工验收 9 条），分支 `feat/bet4b-shelf`（从 master `5cabdc3` 开）。
- 写计划时的两个事故：① 第一次写入 plan.md 内容损坏（Task 4 起括号不配对、出现无意义文字），未提交，整份分四段重写并机械检查；② 自审改掉三处：`relativeTime` 跨年例子年份写错、Task 2 测试用正斜杠拼路径（Windows 上 `join` 产反斜杠）、Task 5 用例数 13→15。自审还顺手收紧规格：`BookOpenResult` 加 `progress`（导入已在书架的书必须按进度打开，否则会覆盖存好的位置）、新增 `shelf:info`、进度字段损坏时保留条目。
- 导入五步：对话框选文件 → **先解析源文件**（坏文件在这步被拒，不进书库）→ `library.planTarget`（同名同字节复用；同名不同内容 `名字 (2)`；源就在书库里原样复用）→ 需要才 `copy`（失败 unlink 残留再抛 `FILE_UNREADABLE`）→ `books.openFile(dest)` + `shelf.touch`。`id = bookIdOf(filePath)`，书都在书库里所以稳定。
- 与计划的偏差（均以仓库为准）：
  - Task 2：`let existing = null` 再在 try 里赋值被 `no-useless-assignment` 拦，改成 `await fs.readFile(dest).catch(() => null)`。
  - Task 3：计划让此时 import `BookOpenResult`，但 TS6196 未使用会挂 typecheck（该类型 Task 5 才用），没加。
  - Task 4：计划是启动时 `load()` 一次、之后内存里改；实际写成每个操作都 `load()` 读最新再 `save(records)` 写回（行为一致、更不易互相覆盖）。
  - Task 6：relativeTime 测试数据错——拿 11 月 1 日当"30 天外"，实际距 11 月 28 日 27.5 天，实现显示「27 天前」是对的；换成 `Date.UTC(2026, 9, 20)`。
  - Task 7：**计划里「返回书架」断言写错**——返回前 p1/p2 已正常翻完本就该在列表里，真正要验的是迟到的 p0 被丢弃，断言改为 `not.toContain('迟到的 p0')`；typecheck 暴露 `OpenBookScreen.vue` / `ReaderView.vue` 仍调 `store.openBook()`（本该 Task 9 才改），为让 Task 7 自洽现在就改成 `importBook()`。编辑过程中两处手误（大段 Edit 漏了 Task 5 留下的 `if (!meta) return`；补写时函数名写回 `openBook`），当场改正。
  - Task 8：**计划的 `expect(s.books).toBe(before)` 在 Pinia 里恒不成立**（store 暴露的是响应式代理，不是原数组引用）。测试本意是"失败后书架内容没变、没重拉列表"，改为与独立快照 `toEqual` + `expect(shelfApi.list).not.toHaveBeenCalled()`，查得更实。实现未动。
  - Task 9：**计划自相矛盾**——组件把 `missing` 放在外层 `.row`（整行标灰、移除按钮显形），`data-testid="shelf-row"` 放在内层点击按钮（点「移除」不会冒泡成打开），这个设计是对的；测试却在内层按钮上找 `missing`。改测试断言到外层 `.row`。假定时器那条一次过，没出现计划担心的不稳。
  - Task 10：全局契约除计划列的 5 处外，还有 4 处停在旧接口（`OpenBookScreen.vue`、`dialog:openBook` 通道行、`DIALOG_OPEN_BOOK` 常量、`openBook()` 与组件表），一并同步；并补了 ④b 的 5 个数据类型、7 条通道说明、`AppApi.shelf`。计划说进度队列那格填"最后一列"，但表有 6 列、最后一列是 bet⑤，按表结构填到 bet④ 列。
- lint 警告 3526 → 3790 的原因：不是规则问题，是我新写的长行没按 prettier 折行，每行一条格式警告。对本分支改过的文件跑 `eslint --fix`（已提交文件的改动经 `git diff -w` 核对全是纯折行、无逻辑变化），单独一笔 `style(main)` 提交；警告降到 2501 → 2486（删了 OpenBookScreen），新文件 0 警告。
- `npm run qa`：typecheck + lint（0 error）+ `lint:arch ok (60 files)` + 274 测试全绿（较 master 202 个 +72）。
- 下一步：用户手工验收 9 项（**主进程有改动，需重开 `启动阅读器.cmd`**）→ pm-verification → pm-branch-management 收尾。

### 2026-11-28 bet④b 验收反馈修复（两条）

- **移除后进度丢失**：用户读到一半把书移出书架，再导入，进度没了。查实是**规格空白**而非代码写错：spec 只写了"`remove` 删记录"，没说进度怎么办，实现就整条删了；而界面文案说"不删书库副本、译文缓存保留"，用户自然认为进度也在。改：shelf.json 加一块 `remembered: { [id]: ReadingProgress }`，`remove` 把进度挪进去，同 id 再导入 `touch` 新建记录时接回并清掉；坏形状的项丢弃。导入流程不用动（它本来就在 `touch` 之后从书架读进度）。确认文案改为"阅读进度和译文缓存保留，再导入可接着读"。
- **句子中间被切成两段**（用户读《到灯塔去》发现）：写探针跑真书，52 处可疑相邻段，拆 epub 原文逐个对照，分出两类：
  - A（我们的问题，正文里十余处）：`of ringed ⟂ fingers and lace` 这类，HTML 原文是一个完整 `<p>`，是 `splitLong` 最后一步"单句超长 → 中间最近空格硬切"切的。PRD §4 当初明写"仍超长则在空格处硬切、每段 ≤ 700"，样本是《老人与海》几十句对话挤一段，没想到伍尔芙**单独一句**就上千字。查了 spike 报告，700 只是切分粒度，**没有任何实测支持"单句也必须 ≤ 700"**。改规则：单句 > 700 → 最靠近中间的分号 / 破折号 / 冒号处切；没有 → 整句保留；> 2000 仍无处可切才退回空格硬切（防超时）。PRD 与全局契约 4.3 同步修订。过程中两个自己挖的坑：① 第一版切口放在破折号之后，伍尔芙的破折号后不带空格（"—who"），拼回去多一个空格等于改了原文 → 改成紧贴时切在标点之前；② 冒号匹配自带空白，按"下一个字符是否空白"判断会误判 → 同时看匹配末尾和后一字符。
  - 顺手修同源问题：`?` `!` 后紧跟小写词（"How would you like that? she asked"、"“Cam!” a second time"）被当成句末，切分落在那里同样把一句话断开 → 句末 lookahead 加 `(?![a-z])`，缩写 `Mr. Ramsay` 一并受益。真书探针从 52 处可疑降到 43 处，剩下的全是下面这类。
  - B（原书排版，未改）：`something about ⟂ Stormed at with shot and shell ⟂ sung out…`，出版社把诗行放在独立 `<blockquote>`，前后正文各一个 `<p>`。其他阅读器同样分行。要不要把"句中的引用块并回前后段"是排版保真 vs 句子完整性的取舍，**等用户定**。
- **B 的处理（用户选"句子完整优先"）**：解原文发现剩下 4 处根本不是 `<blockquote>`，是对话 / 诗行做成的普通 `<p>`，甚至跨文件（`he cried out aloud,` 是一个文件的末段，引文在下一个文件开头）。于是不再认标签，改用更可靠的信号：**正规排版里段落一定以句末标点收尾，没收尾就是被截断的句子**。规则：前一段没收尾 → 并，一直并到句末标点；前一段收了尾但本段以小写单词开头（`…Carmichael?` / `she asked.`）→ 也并。四个防误伤：① "像标题的短行"（≤ 5 词、无标点）不算截断句——第一版只看"≤ 60 字无分句标点"，把 `He began to sing some song about` 当成标题了；② 小写开头限定为普通单词——`www.RosettaBooks.com/ToTheLighthouse` 以 `w` 开头被并进上一段，把上一轮验收钉的"网址出现两次"并成了 1 次，真书测试当场抓住；③ 引用块 / 被当加粗用的标题行自己不开头（章首题词、`<h4>` 加粗行不吞后文）；④ 前言与分部标题页检测整体不并。另外 `<br>` 拆开的块原先一律记成 `p`，引用块里的诗行认不出来，改为保留父标签。真书探针 52 → 13 处可疑，剩下的全是分号切口（合理）和书末版权页（按设计不并）。
- 测试数据两次写错（破折号那段 `.repeat(5)` 复出了五个破折号；filler 用小写 `y` 正好撞上新规则），都改测试数据，不动实现。
- `npm run qa`：284 测试全绿（+10），lint 0 error，`lint:arch ok (60 files)`，警告 2404。

### 2026-11-28 bet④b 验收通过 → 验证门控

- 用户手工验收回复「验收通过」（三条反馈修复均已复验）。
- 当轮新跑的 `npm run qa`（分支 `feat/bet4b-shelf`，HEAD `c53acf7`）：**退出码 0**；typecheck 通过；lint 0 error / 2385 警告；`lint:arch ok (60 files)`；**43 个测试文件 292 个测试全过**（较 master 202 个 +90，含 5 个真书 EPUB 集成测试，本机样本在、未跳过）。
- 工作区：`git status --short` 0 条；`git worktree list` 只有主工作区（普通仓库，非 worktree）。
- 基线对比：`git fetch origin` 后 master = origin/master = `5cabdc3`（远端自 bet④a 合并后未动）；`git rev-list --left-right --count master...HEAD` = `0 19`（可快进，无分叉）。
- 推送前核对：`git ls-files tests/fixtures` 为空、无 `.epub` 入库。
- 结论：「分支可合并」成立。随后发现 README「常用命令」行测试数仍写 274，改为 292（纯文档，不改代码；合并后在 master 复跑 qa 兜底）。下一步：pm-branch-management 四选项。

### 2026-11-28 bet④b 分支收尾（pm-branch-management，选项 1 合并）

- 用户四选项选 **1 合并到 master**。
- 合并前 `git fetch origin`：origin/master 仍为 `5cabdc3`。`git fetch . feat/bet4b-shelf:master` 快进 `5cabdc3..611139f`（退出码 0），再 `checkout master`（开着的开发模式程序不触发重编译）。`master...feat/bet4b-shelf` = `0 0`。
- master 上复跑 `npm run qa`：退出码 0，292 测试全过，lint 0 error / 2385 警告，`lint:arch ok (60 files)`。
- `git branch -d feat/bet4b-shelf`（已合并，安全删除）。`git push origin master`：`5cabdc3..611139f`，推送后 master = origin/master = `611139f`。
- 结果：feat/bet4b-shelf 共 20 个提交并入 master，无冲突（远端未动、纯快进）。本地仅剩 master。
- 经验沉淀：`.pm-wiki/synthesis/bet4b-shelf.md`。

### 2026-11-29 bet⑤ Task 1 探针（三个结论）

- **中文路径能打包。** 在 `<项目目录>` 原地 `npm run build:unpack` 退出码 0，产物 `dist\win-unpacked\bilingual-reader.exe`，窗口标题「双语对照阅读器」。PRD「打包前移至纯英文路径」这条对本仓库不成立，仓库不搬家。依据：构建日志 `downloaded electron zip extracted successfully`、启动后主窗口句柄 1 个。
- **第一次和第二次构建失败，不是路径问题，是 GitHub 时通时断。** 现象：`downloaded label=electron progress=100%` 之后停住，10 分钟后 `Timeout awaiting 'request' for 600000ms`。排查：逐个测工具包地址，GitHub 与 npmmirror 都是 1 秒左右通；打包进程挂着一条到 GitHub（185.199.108.133:443）的连接不返回；再用同一个下载库单独打 GitHub 上的 Electron 地址，同样连不上，而 npmmirror 上 Electron 本体与 `SHASUMS256.txt` 都是 0.5 秒。原因：我只配了 `ELECTRON_BUILDER_BINARIES_MIRROR`（管工具包），没配 `ELECTRON_MIRROR`（管 Electron 本体与校验文件），后者直连 GitHub，撞上断的那阵。两个都配上后一次通过。
- **数据目录不随产品名变（结论「乙」）。** 启动免安装版 10 秒后 `%APPDATA%` 下新建目录 0 个；`%APPDATA%\bilingual-reader` 的直接子项有 4 个被改写（blob_storage、Session Storage、DIPS、Preferences）；`%APPDATA%\双语对照阅读器` 不存在。与规格 §3 按文档规则的推断相反——Electron 取的是包名。**Task 2 按计划跳过，不改行为**，只在 `index.ts` 加注释说明。先前向用户说的"装好后数据可能不见"不成立，已更正。
- 顺带记：免安装目录共 377 MB，其中 `bilingual-reader.exe` 235 MB、`app.asar` 9.1 MB（探针用的是模板的排除式清单，仓库里的文档和样本都在包里，正式配置改白名单）。
- 探针产物 `dist\win-unpacked` 已删；没有新建的数据目录需要清理。

### 2026-11-29 bet⑤ Task 3–7 执行

- **Task 2 跳过**（探针结论「乙」），只在 `index.ts` 加注释，随 Task 1 提交。
- **Task 3 单实例锁**：`requestSingleInstanceLock()` 拿不到就 `app.quit()`，拿到则 `second-instance` 时还原并置前已有窗口。`git diff -w` 确认除 14 行新增外全是缩进。提交 `3154629`。
- **Task 4 入包规则**（TDD）：先写 6 条测试→红→实现→6 条里红 1 条：目录自己那一项（`/docs`，不带尾斜杠）没被记上。是实现错、测试意图对，改实现不动断言。`vitest.config.ts` 的 include 加 `scripts/**/*.test.mjs`。292 → 298 测试。提交 `59eff3f`。
- **Task 5 检查脚本**：`@electron/asar@3.4.1` 写进 devDependencies（锁版本）；`npm run verify:package`。没有 `dist\win-unpacked` 时以 `ENOENT` 非零退出，不会静默通过。prettier 顺手规范了 `vitest.config.ts` 的换行符，`git diff` 无内容差异。lint 警告 2385 → 2371。提交 `bdc212c`。
- **Task 6 图标**：用户选的「书签」方向重新出图，这次明确要求透明底；下载后四角 alpha 均为 0，缩成 1024 后仍为 0。小尺寸预览（16 / 32 / 48 / 256，深浅两种底）：32 与 48 一眼能认出书和书签，16 只剩一个暖沙色小方块带书的影子——任务栏用 32，可接受。删模板遗留的 `build/icon.ico`、`icon.icns`、`entitlements.mac.plist`（同目录有 `.ico` 时它会优先于 `.png`，不删就换不掉）。`BrowserWindow` 的 `icon` 改为所有平台生效，开发模式窗口也是新图标。提交 `c9c46c3`。
- **Task 7 打包**：
  - 配置整文件重写：白名单 `out/**` + `package.json`；NSIS 一键、按用户、仅 `zh_CN`、`language: 2052`、保留应用数据；删 `asarUnpack` / `mac` / `dmg` / `linux` / `appImage` / `publish`。
  - **与计划的一处偏差**：两个镜像变量不再每次手敲，写进项目根 `.npmrc`（`electron_mirror`、`electron_builder_binaries_mirror`）。本次构建故意**不设任何环境变量**，`npm run build:win` 退出码 0，日志里 `icons-bundle.tar.gz`、`7zip-win-x64.tar.gz`、`nsis-3.0.4.1.7z`、`nsis-resources-3.4.1.7z` 全部下载成功，npm 没有对这两个键报"未知配置"。以后在任何机器上克隆下来直接能打。
  - 产物：`dist\双语对照阅读器-1.0.0-setup.exe` **115.5 MB**（PRD 目标 ≤ 150 MB，达标）；另有 `.blockmap` 与 `latest.yml`（builder 顺手生成的发布元数据，用不到，不入库）。
  - `npm run verify:package` 退出码 0：`app.asar` 627 项、5.5 MB；node_modules 之外只有 `/out`、`/out/main/index.js`、`/out/preload/index.js`、`/out/renderer/index.html` 与两个 assets、`/package.json`。窗口图标那 36 KB 被 electron-vite 内联进了 `out/main/index.js`，所以 `out/` 下没有单独的资源文件。
  - exe 内图标：用 `[System.Drawing.Icon]::ExtractIcon` 按尺寸取，16 / 32 / 48 / 64 / 128 / 256 六档都在（`new Icon(exe, size)` 这种写法不认 exe，报"must be a picture that can be used as a Icon"）。把 256 那档抠出来存图核对过：是新图标，四角透明。（Electron 默认图标也是这六档，所以光看尺寸不够，必须看图。）
  - 探针（免安装目录）：启动 → 10 秒后再启动一个 → `第二个实例已退出: True`、`主窗口数: 1`、窗口标题「双语对照阅读器」；`CloseMainWindow()` 后正常退出，无残留进程。`%APPDATA%` 下新建目录 0 个；`bilingual-reader` 动过的直接子项 3 个（blob_storage、Session Storage、Preferences）；`%APPDATA%\双语对照阅读器` 不存在。
  - `dist\win-unpacked` 已删；安装包留在 `dist\` 供用户验收（`dist/` 在 `.gitignore` 里）。
- **Task 8 文档同步**：README（命令表加 `verify:package`、测试数 298、目录树加脚本与打包文件并顺手删掉重复的一行 `core/`、新增「打包与安装」一节、路线图表、文档索引）；全局契约目录树加打包配置与脚本、`index.ts` 一行补单实例锁；设计文档 §18 勾掉「中文路径」并写实测结论。
- **执行总结**：8 个 Task 里实际做了 7 个（Task 2 被探针否掉）。提交 7 笔，298 测试全绿，lint 0 error。下一步：用户手工验收 6 条（安装包在 `dist\双语对照阅读器-1.0.0-setup.exe`）→ pm-verification → pm-branch-management。
- **用户手工验收**：2026-11-29 用户回复「验收通过」（6 条：无管理员弹窗、三处新图标、数据与密钥都在、数据文件夹路径正确、单实例、卸载保留数据）。
- **pm-verification**（当轮证据）：`npm run qa` 退出码 0（298 测试 / 44 文件、lint 0 error / 2371 警告、`lint:arch ok (60 files)`）；`git status` 干净；`feat/bet5-packaging` 领先 master 9 笔、落后 0；master = origin/master。`verify:package` 第一次退出码 1——`dist\win-unpacked` 在 Task 7 验完后已删，脚本按设计以 ENOENT 非零退出（不是包的问题）；重跑 `npm run build:unpack` 20 秒退出码 0 后再跑 `verify:package ok`。安装包仍是 1:14 那份 115.5 MB（之后只改了文档）；`%LOCALAPPDATA%\Programs\bilingual-reader\bilingual-reader.exe` 在。免安装目录再次清掉。
  - 记一条给 later 的提醒：`verify:package` 依赖 `build:win` / `build:unpack` 留下的 `dist\win-unpacked`，删了它就得先重新构建才能核对。
- 文档提交 `83aa508`（Task 8）、`0a74832`（验收通过、验证证据）。

### 2026-11-29 bet⑤ 分支收尾（pm-branch-management，选项 1 合并）

- 用户四选项选 **1 合并到 master**。
- `git checkout master` → `git merge --ff-only feat/bet5-packaging`：`c83fe87..0a74832` 纯快进，无冲突。
- master 上复跑 `npm run qa`：退出码 0，298 测试全过，`lint:arch ok (60 files)`，lint 0 error——但警告数从分支上的 2371 变成 **2511**，同一份代码不该有这种变化，停下来查。
- **根因：行尾**。本机 `core.autocrlf=true`，仓库没有 `.gitattributes`，git 在 checkout / merge 时把本分支动过的 `src/main/index.ts`（126 行）和 `vitest.config.ts`（14 行）重写成 CRLF，prettier 一行报一条，126 + 14 = 140，正好对上。再往下查：工作区 174 个文本文件里 85 个是 CRLF（11-27 脚手架落地时就如此），**2371 这个"基线"里 2345 条一直是行尾噪音**；Task 5 记的「prettier 规范了 vitest.config.ts 换行符」、bet④b 沉淀里"警告涨是因为新写的长行没折行"的归因，根子都是这个。
- **修法**：加 `.gitattributes`（`* text=auto eol=lf`；`*.cmd text eol=crlf`；png / ico / icns / exe / epub 标 binary），把 84 个 CRLF 文本文件按字节转成 LF（`.cmd` 不动）。`git add --renormalize .` 暂存 0 个文件、`update-index --refresh` 后工作区干净——仓库内容一字未变，只是工作区和仓库终于一致。
- 修完 qa：退出码 0，298 测试全过，**lint 26 警告**（14 个文件里真正的 prettier 格式问题，全是 bet③ / bet④ 时期的旧文件，本分支没碰，留作后续）。`.gitattributes` 单独一笔 `c75f212`。
- `git branch -d feat/bet5-packaging`（已合并，安全删除）。`git push origin master`：`c83fe87..c75f212`，推送后 master = origin/master = `c75f212`。本地仅剩 master。
- 结果：feat/bet5-packaging 共 10 个提交并入 master，无冲突。经验沉淀：`.pm-wiki/synthesis/bet5-packaging.md`。

### 2026-12-01 1.0.1 阅读区微调（fix/reader-hover-scroll，选项 1 合并）

- 用户读《Shape Up》全文时反馈：段落悬停变灰干扰阅读；鼠标在两侧空白处滚轮不滚。先评估再动手：代码量很小（删 3 行 CSS + 挪一层容器），成本主要在流程和重打包；用户拍板"高亮直接删、不做开关"。
- 改动：`ParagraphPair.vue` 删 `.pair:hover` 与过渡；`ReaderView.vue` 的 `.content` 不再限宽，段落装进内层 `.column`（限宽居中）。版本 1.0.1。决策：`.pm-wiki/decisions/reader-hover-scroll.md`。没另起 spec / 计划（纯样式，Vitest 测不了 hover 与滚轮）。
- 分支上 qa 退出码 0（298 测试、lint 0 error / 26 警告）；`build:win` 56 秒退出码 0，`verify:package ok`，`dist\双语对照阅读器-1.0.1-setup.exe` 115.5 MB。提交 `22f68cc`。
- 用户手工验收通过（不变色、边缘可滚、滚动条在右边、跳章正常）。
- 验证：分支与 master 各复跑 qa 均退出码 0；`git merge --ff-only` 快进 `25c1ff9..22f68cc`；删分支；推送。

### 2026-12-01 仓库公开 + 发布 v1.0.1 Release

- 用户决定：仓库改公开，加 MIT，`.pm-wiki` 一并公开；历史里的 Gmail 保留不改写，以后的提交用 GitHub noreply 邮箱（已设为仓库级 `user.email`，全局配置未动）。
- 公开前扫描：API key / `sk-` 0 处；epub / pdf / mobi 从未进过历史；手机号、单位相关词 0 处；本地路径 8 行 + Windows 用户名 1 处，全部替换为 `<项目目录>` / GitHub 账号名。
- Release `v1.0.1` 附件：`BilingualReader-1.0.1-setup.exe`（115.5 MB，与验收用的同一份，上传时改英文名）。两个坑：`gh release create` 报"workflow scope may be required"但原始 API 能建（用 `gh api …/releases -X POST` 建的，再 `gh release edit` 改正文）；gh 在 Windows 下上传中文文件名会被吃成 `-1.0.1-setup.exe`，删掉附件后改英文名重传。标签 `v1.0.1` 指向 `7f43d72`。匿名 HEAD 下载链接 200。
