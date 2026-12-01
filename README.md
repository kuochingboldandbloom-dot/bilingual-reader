# 双语对照阅读器（Bilingual Reader）

一个 Windows 桌面小程序：**左边英文原著，右边中文译文 + 语境注释**，段落级一一对齐。

面向这样的读者：已过英语六级，常见词汇和句式都懂，缺的是对英语世界"本土常识"的了解——方言、宗教与历史典故、时代特有的器物制度、双关反讽。译文由你自己的大模型 API 生成，注释只补这类"不查资料就读不出味道"的地方，不注生词。

> 当前版本：bet④b「书架」——导入的书复制进「文档\Bilingual Reader Library」，启动进书架，重开回到上次读到的段落；支持 .txt / .md / .epub，EPUB 按书内目录切章。

## 它长什么样

- 启动先进书架：每本书一行，显示书名 / 格式 / 章数 / 读到的章 / 上次阅读时间，按最近阅读排序；没导入过书时是导入引导页。
- 导入 = 复制进书库：选一本书，程序先解析它，没问题才复制到「文档\Bilingual Reader Library」并从书架打开；原文件不动。同名且内容相同不重复复制，同名但内容不同存成 `名字 (2)`。
- 进度记忆：切章立刻存，滚动时每秒存一次；重开时回到那一章那一段，翻译从那一段开始（先向后）。
- 打开一本书后，整章自动逐段翻译：原文秒出，译文右侧先显示骨架屏，再逐段填入；默认 4 段同时进行，首段通常 1 秒内可见。
- 支持 EPUB：按书内目录切章（目录 → EPUB 3 导航 → 正文标题三级退路）；出版社拿标题标签排的加粗文字照常进正文；目录页不当正文，版权页、献词合成一条不编号的「前言」，打开书直接落到第一个正文章。目录里没有"部"的书（如章号每部重排的《到灯塔去》），一页只写着部名的文件会被识别成独立一章。
- 译文存在本机缓存：同一本书、同一模型再打开时直接显示，不重新请求、不重复计费；状态栏会标出「缓存 n」。
- 有注释的段落，译文下方有一条虚线，列出 `〔1〕原文词` 和不超过 60 字的解释；同一个术语在一本书里只解释一次。
- 工具栏：「书架」回书架；「导入书籍」再导一本；「目录」可跳任意章；`←` / `→` 切章；`A−` / `A+` 调字号；`☾` 切深浅色；「设置」打开设置页；状态栏显示进度与模型。
- 设置页（右侧抽屉，Esc 关闭）分三组：**模型**——预设（DeepSeek / 豆包 / 智谱 GLM / Kimi / Ollama / 自定义）切换时地址与默认模型一起换；模型名下拉（内置候选 + 「拉取列表」+ 手动输入）；每家服务各存一把 key，留空表示沿用、界面上只显示 `sk-****1234` 掩码；「测试连接」用最小请求验证；**阅读**——字号 14–22、行距三档、主题（浅 / 深 / 跟随系统）、三套色卡（纸上书房 / 青黛 / 松烟），点即生效；**数据**——缓存条数与大小、两步确认清空、打开数据文件夹。
- 配置错误（key 无效、余额不足）会在顶部出红色横幅并停止翻译，点「打开设置」直接修；原文仍可读；单段网络失败只影响该段，可点「重试」。
- 色彩全部走 `tokens.css` 的角色变量，三套色卡 × 浅 / 深两版，换肤只改这一个文件。

## 快速开始

### 环境要求

- Windows 10 / 11
- [Node.js](https://nodejs.org/) 18 或更高（自带 npm）

### 安装

```powershell
git clone <你的仓库地址> bilingual-reader
cd bilingual-reader
npm install --legacy-peer-deps
```

> `--legacy-peer-deps` 不是可选项：npm 10.9.x 在解析 vitest 的 peer 依赖时会崩溃（`Cannot read properties of null (reading 'edgesOut')`）。国内网络建议先设镜像：`npm config set registry https://registry.npmmirror.com`，并在安装前设置 Electron 镜像环境变量 `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`。

### 配置模型

启动程序，点工具栏「设置」，在「模型」组里选服务预设、选模型、填 API Key，先点「测试连接」确认能通，再点「保存模型设置」。模型名是下拉框：候选来自内置列表，点「拉取列表」会从该服务的 `/models` 接口实时拉取；都不合适就选「手动输入…」自己填。

| 预设 | 接口地址 | 模型名 | 说明 |
|------|---------|--------|------|
| DeepSeek | `https://api.deepseek.com` | `deepseek-flash`（默认）、`deepseek-v4-pro` | 费用极低，一本 6 万词的小说大约几分钱 |
| 豆包（火山方舟） | `https://ark.cn-beijing.volces.com/api/v3` | 「拉取列表」从你的账号拉取（填好 key 后自动拉一次），或手动填推理接入点 ID（`ep-…`） | 方舟的模型要先在控制台「开通管理」开通，没开通的选了会报 `ModelNotOpen` |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-5.3-flash`（默认）、`glm-4.7-flash`、`glm-5.3` | `glm-5.3` 强制开思考，翻译又慢又贵，不建议 |
| Kimi | `https://api.moonshot.cn/v1` | `kimi-k2.6`（默认）、`kimi-k3`、`kimi-k3.1-pro` | |
| Ollama | `http://localhost:11434/v1` | 「拉取列表」读本机，或手填如 `qwen3:8b` | key 随便填 |
| 自定义 | 手填 | 手填 | 任何 OpenAI 兼容接口 |

**每家服务各存一把 key，互不覆盖**：切换预设时，key 输入框下会显示"这家服务已保存：sk-\*\*\*\*1234"，留空就是沿用。密钥经 Windows 系统加密（Electron safeStorage / DPAPI）写入配置文件，密文绑定当前 Windows 账户；换电脑或重装系统后需重新填。

配置文件仍在 `%APPDATA%\bilingual-reader\settings.json`（设置页「数据」组可以一键打开所在文件夹），字段如下，也可以手改：

```json
{
  "llm": {
    "baseUrl": "https://api.deepseek.com",
    "model": "deepseek-flash",
    "temperature": 0.3,
    "timeoutMs": 30000,
    "concurrency": 4
  },
  "keyring": { "api.deepseek.com": "系统加密后的密钥（由设置页写入，按接口域名分槽）" },
  "reader": { "fontSize": 17, "lineSpacing": "normal", "theme": "system", "palette": "paper" },
  "lastDir": "上次导入书籍的目录（程序自动记录）"
}
```

同目录还有 `shelf.json`，记着书架与每本书读到哪里；书本身在「文档\Bilingual Reader Library」，不在应用数据目录里。

旧版本留下的 `apiKey` / `apiKeyEnc` 会在首次启动时自动挪进 `keyring`。

### 运行

双击项目根目录的 **`启动阅读器.cmd`**，或在命令行执行：

```powershell
npm run dev
```

关掉应用窗口即退出。

## 怎么用

1. 点「导入书籍」，选一个 `.txt`、`.md` 或 `.epub` 文件（对话框会记住上次的目录）。书会复制到 `文档\Bilingual Reader Library`，原文件不动；之后从书架打开。
2. TXT / MD 程序自动分章：识别 `Chapter I` / `Chapter 1` / `CHAPTER ONE`、`Part`、`Book`、`Prologue`、`Epilogue` 等标题行，以及 Markdown 的 `#` 标题；没有标题时按连续空行分节。EPUB 按书内目录切章，目录为空就按正文标题切，再不行整本作一章。
3. 书前的版权页、出版社目录会自动归入「前言」或过滤掉，不会变成一堆假章。
4. 坐等译文逐段出现即可。切章后新章从第一段开始翻译，从书架打开则从上次读到的段开始；正在路上的旧章请求不会被浪费——结果照样进缓存，下次回来直接显示。
5. 书库里某本书的副本被手动删了，书架上那一行会变灰；点它重新选回文件，进度还在。书架上的「移除」只删书架记录，不删书库副本和译文缓存，阅读进度也记着——同一本书再导入，从上次读到的位置接着读。

支持的 TXT 编码：UTF-8（含 BOM）、GB18030。

想改并发数：设置页「模型」组的「并发数」（1–8，默认 4），保存即生效，不用重启。

## 常用命令

| 命令 | 作用 |
|------|------|
| `npm run dev` | 开发模式启动（热更新） |
| `npm run qa` | 质量门：类型检查 + 代码风格 + 架构规则 + 单元测试，提交前必跑 |
| `npm test` | 只跑单元测试（298 个；其中 5 个真书 EPUB 集成测试需要本机样本，缺失时跳过） |
| `npm run build:win` | 打包成 Windows 安装包，产物在 `dist\`（见「打包与安装」） |
| `npm run verify:package` | 打包后核对安装包里没夹带文档、测试和版权样本 |

## 项目结构

```
bilingual-reader/
├─ src/
│  ├─ shared/            主进程与渲染进程共用的纯逻辑（无 Node / DOM 依赖，可单独测试）
│  │  ├─ types.ts        全部数据类型与 IPC 结果包 Result<T>
│  │  ├─ errors.ts       错误工厂：错误码 → 是否可重试
│  │  ├─ ipc-contract.ts IPC 通道名与请求/接口契约（apiKey 永不出参）
│  │  ├─ appearance.ts   字号夹取、行距表、主题解析
│  │  ├─ settingsForm.ts 服务预设、表单校验、密钥掩码
│  │  ├─ prompts/        提示词（改了必须升 PROMPT_VERSION）
│  │  └─ core/           文本解码、分章切段、超长段切分、模型输出解析、并发夹取、注释去重、顶部段落判定
│  │     └─ epub/        EPUB 解析（解包 → OPF → 目录 → 正文 → Chapter[]，纯函数）
│  ├─ main/              Electron 主进程：文件对话框、读文件、书库与书架文件、调模型；启动时加单实例锁
│  │  ├─ services/       bookService、bookId、library、shelfService、llmClient、settingsFile、secretStore、connectionTest、translationCache
│  │  └─ ipc/            IPC 处理器，统一用 wrap() 包成 Result（ipc/shelf.ts 管导入、书架、书库）
│  ├─ preload/           渲染进程唯一入口 window.api
│  └─ renderer/          Vue 3 界面
│     ├─ api/            唯一允许访问 window.api 的地方
│     ├─ stores/         Pinia 状态仓库（useReaderStore 翻译队列与阅读进度、useShelfStore 书架、useSettingsStore 设置与外观）
│     ├─ features/shelf/  书架页与相对时间
│     ├─ features/reader/ 阅读页组件
│     ├─ features/settings/ 设置抽屉与外观应用
│     └─ styles/tokens.css 色卡：全项目只有这个文件可以写颜色值
├─ tests/fixtures/epub/  三本 EPUB 测试样本（不入库，见「隐私说明」），真书集成测试用
├─ scripts/check-arch.mjs 架构规则检查（npm run lint:arch）
├─ scripts/package-rules.mjs、check-package.mjs 安装包内容核对（npm run verify:package）
├─ build/                应用图标源图 icon.png（打包时自动转多尺寸 ICO）
├─ electron-builder.yml  打包配置；.npmrc 里是打包用的两个国内镜像
├─ docs/                 PRD、设计文档、界面原型、技术规格与实施计划
├─ spikes/               三个技术验证（EPUB 切分 / 提示词 / 并发速度）的脚本与结论
└─ .pm-wiki/             工作日志与决策记录
```

### 几条硬规则（`npm run lint:arch` 会强制）

- 渲染进程只有 `src/renderer/src/api/` 可以碰 `window.api`。
- `src/shared/` 不得引用 Node 模块、`window`、`document`。
- 颜色值只能出现在 `tokens.css`，组件里只准写 `var(--xxx)`。
- IPC 不抛异常，一律返回 `{ ok: true, value } | { ok: false, error }`。

## 打包与安装

```powershell
npm run build:win          # 产物：dist\双语对照阅读器-<版本>-setup.exe（约 115 MB）
npm run verify:package     # 核对包里只有 out/ 与 package.json，没有仓库里的文档、测试、版权样本
```

- **首次打包要联网下载** Electron 本体、NSIS、图标转换工具；两个镜像写在项目根 `.npmrc` 里，各管一半、缺一不可（少配 `electron_mirror` 会在下载 Electron 后静默挂 10 分钟再超时）。
- **安装**：双击 setup.exe，一键装到当前用户目录 `%LOCALAPPDATA%\Programs\bilingual-reader`，不要管理员权限，装完自动启动；桌面与开始菜单各有图标；在系统「应用」里卸载。没签名，若 Windows 弹安全提示，点「更多信息 → 仍要运行」。
- **数据**：开发版和安装版共用 `%APPDATA%\bilingual-reader`（设置、加密 key、书架、译文缓存）。卸载时若问是否删除应用数据，选否则保留；书库在「文档\Bilingual Reader Library」，卸载不动它。
- **只开一个**：再双击图标不会新开窗口，只把已有的那个调到前面；开发版和安装版也不能同时开。
- 安装包只含 `out/` 与 `package.json`（`electron-builder.yml` 的 `files` 是白名单——打包工具不读 `.gitignore`，照默认规则会把仓库里的东西全带上）。

## 隐私说明

- API key 只存在本机：经系统加密（safeStorage / DPAPI）写入 `settings.json` 的 `keyring`，按服务各一把；不进代码；渲染进程只拿到掩码。
- 翻译时，书籍当前段落（加上前一段末尾 200 字符）会发送到你配置的模型接口。请自行确认这是否符合你对书籍版权与隐私的要求。
- 译文缓存保存在 `%APPDATA%\bilingual-reader\cache\translations.json`（含原文派生的哈希与译文，不含 API key）。在设置页「数据」组清空，或直接删除这个文件。
- `tests/fixtures/epub/` 下的 EPUB 测试样本是个人藏书里的商业出版版本（非公版电子文本），不要外传；`spikes/fixtures/` 已被 `.gitignore` 排除。你导入的书不进仓库，但会被复制一份到 `文档\Bilingual Reader Library`（在应用数据目录之外）；从书架移除只删记录（进度留着，再导入可接上），不删这份副本，要彻底清除请手动清理该文件夹。

## 已知限制与路线图

| 版本 | 内容 | 状态 |
|------|------|------|
| bet① | TXT / MD、顺序翻译、目录跳章、错误分级 | ✅ |
| bet② | 并发 4 段、本地缓存（重开不重译）、进度与缓存计数、切章中断、书内注释去重 | ✅ |
| bet③ | 设置页（模型 / 并发 / 测试连接 / 字号 / 行距 / 主题 / 色卡切换 / 缓存管理）、key 加密存储 | ✅ |
| bet③.1 | 每家服务各存一把 key、模型名下拉（内置 + 拉取 + 手动）、新增智谱 GLM / Kimi 预设 | ✅ |
| bet④a | EPUB 直接打开：目录切章、三级退路、目录页过滤、前言分组 | ✅ |
| bet④b | 书架 / 导入书库 / 阅读进度记忆 / 从当前位置开始翻译 | ✅ |
| bet⑤ | 打包成 Windows 安装包、单实例、包内容核对 | ✅ |
| 1.0.1 | 阅读区微调：去掉段落悬停高亮，鼠标在两侧空白处也能滚滚轮 | ✅ 当前版本 |
| 后续 | 迁移到微信小程序 | 远期 |

已知限制：注释去重只记本次打开过程，重开程序后重新计算（缓存命中所以不花钱）；EPUB 只取文字，不带图片与原排版，固定版式 EPUB 不支持，带 DRM 的书打不开；密文绑定 Windows 账户，换机需重填 key；悬停高亮与长段折叠（PRD FR-10 / FR-14）未排期；GLM / Kimi 的默认模型是否适合翻译尚未实测，强制思考的模型可能译文为空。

## 文档索引

- 产品需求：`docs/pm/prds/`
- 设计文档（含 Shape Up 式的预算、bet 切片与熔断点）：`docs/pm/specs/`
- 界面原型（可在浏览器打开）：`docs/mockups/reader-v1.html`、`palettes.html`
- 技术验证结论：`spikes/r1-epub/RESULT.md`、`r2-llm/RESULT.md`、`r3-speed/RESULT.md`
- bet① 技术规格与实施计划：`docs/prototype/bet1-ugly-version/`（spec.md 为全局契约，随各 bet 同步）
- bet② / bet③ / bet③.1 / bet④a / bet④b / bet⑤ 技术规格与实施计划：`docs/prototype/bet2-pipeline/`、`docs/prototype/bet3-settings/`、`docs/prototype/bet3-1-keyring-models/`、`docs/prototype/bet4a-epub/`、`docs/prototype/bet4b-shelf/`、`docs/prototype/bet5-packaging/`
- 决策与日志：`.pm-wiki/`

## 许可证

[MIT](LICENSE)。代码可以自由使用、修改、分发，请保留版权声明。安装包没有数字签名。

## 技术栈

Electron 44 · Vue 3 · TypeScript · Pinia · electron-vite · Vitest
