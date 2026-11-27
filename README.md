# 双语对照阅读器（Bilingual Reader）

一个 Windows 桌面小程序：**左边英文原著，右边中文译文 + 语境注释**，段落级一一对齐。

面向这样的读者：已过英语六级，常见词汇和句式都懂，缺的是对英语世界"本土常识"的了解——方言、宗教与历史典故、时代特有的器物制度、双关反讽。译文由你自己的大模型 API 生成，注释只补这类"不查资料就读不出味道"的地方，不注生词。

> 当前版本：bet②「流水线」——支持 TXT / MD，并发 4 段翻译，译文本地缓存（重开不重译、不重复计费），注释书内去重。

## 它长什么样

- 打开一本书后，整章自动逐段翻译：原文秒出，译文右侧先显示骨架屏，再逐段填入；默认 4 段同时进行，首段通常 1 秒内可见。
- 译文存在本机缓存：同一本书、同一模型再打开时直接显示，不重新请求、不重复计费；状态栏会标出「缓存 n」。
- 有注释的段落，译文下方有一条虚线，列出 `〔1〕原文词` 和不超过 60 字的解释；同一个术语在一本书里只解释一次。
- 工具栏：「目录」可跳任意章；`←` / `→` 切章；状态栏显示进度与模型。
- 配置错误（key 无效、余额不足）会在顶部出红色横幅并停止翻译，原文仍可读；单段网络失败只影响该段，可点「重试」。
- 色彩全部走 `tokens.css` 的 12 个角色变量，自带浅色 / 深色两套，换肤只改这一个文件。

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

启动一次后，程序会自动生成配置文件：

```
%APPDATA%\bilingual-reader\settings.json
```

把你的 API key 填进去（程序里状态栏的「去设置」按钮也能直接定位到文件）：

```json
{
  "llm": {
    "baseUrl": "https://api.deepseek.com",
    "model": "deepseek-flash",
    "apiKey": "在这里填你的 key",
    "temperature": 0.3,
    "timeoutMs": 30000,
    "concurrency": 4
  },
  "lastDir": "上次打开书籍的目录（程序自动记录）"
}
```

任何 OpenAI 兼容接口都可以用，改 `baseUrl` 和 `model` 即可。默认按 [DeepSeek](https://platform.deepseek.com/) 配置；费用极低，一本 6 万词的小说大约几分钱。

### 运行

双击项目根目录的 **`启动阅读器.cmd`**，或在命令行执行：

```powershell
npm run dev
```

关掉应用窗口即退出。

## 怎么用

1. 点「打开书籍」，选一个 `.txt` 或 `.md` 文件（对话框会记住上次的目录）。
2. 程序自动分章：识别 `Chapter I` / `Chapter 1` / `CHAPTER ONE`、`Part`、`Book`、`Prologue`、`Epilogue` 等标题行，以及 Markdown 的 `#` 标题；没有标题时按连续空行分节。
3. 书前的版权页、出版社目录会自动归入「前言」或过滤掉，不会变成一堆假章。
4. 坐等译文逐段出现即可。切章后新章从第一段开始翻译；正在路上的旧章请求不会被浪费——结果照样进缓存，下次回来直接显示。

支持的 TXT 编码：UTF-8（含 BOM）、GB18030。

想改并发数：编辑 `settings.json` 里的 `llm.concurrency`（1–8，默认 4），不用重启。

## 常用命令

| 命令 | 作用 |
|------|------|
| `npm run dev` | 开发模式启动（热更新） |
| `npm run qa` | 质量门：类型检查 + 代码风格 + 架构规则 + 单元测试，提交前必跑 |
| `npm test` | 只跑单元测试（77 个） |
| `npm run build:win` | 打包成 Windows 安装包（尚未验证） |

## 项目结构

```
bilingual-reader/
├─ src/
│  ├─ shared/            主进程与渲染进程共用的纯逻辑（无 Node / DOM 依赖，可单独测试）
│  │  ├─ types.ts        全部数据类型与 IPC 结果包 Result<T>
│  │  ├─ errors.ts       错误工厂：错误码 → 是否可重试
│  │  ├─ ipc-contract.ts IPC 通道名与请求/接口契约（apiKey 永不出现）
│  │  ├─ prompts/        提示词（改了必须升 PROMPT_VERSION）
│  │  └─ core/           文本解码、分章切段、超长段切分、模型输出解析
│  ├─ main/              Electron 主进程：文件对话框、读文件、调模型
│  │  ├─ services/       bookService（书籍只在主进程内存）、llmClient、settingsFile
│  │  └─ ipc/            IPC 处理器，统一用 wrap() 包成 Result
│  ├─ preload/           渲染进程唯一入口 window.api
│  └─ renderer/          Vue 3 界面
│     ├─ api/            唯一允许访问 window.api 的地方
│     ├─ stores/         Pinia 状态仓库（顺序翻译队列、runToken 让旧队列失效）
│     ├─ features/reader/ 阅读页组件
│     └─ styles/tokens.css 色卡：全项目只有这个文件可以写颜色值
├─ scripts/check-arch.mjs 架构规则检查（npm run lint:arch）
├─ docs/                 PRD、设计文档、界面原型、技术规格与实施计划
├─ spikes/               三个技术验证（EPUB 切分 / 提示词 / 并发速度）的脚本与结论
└─ .pm-wiki/             工作日志与决策记录
```

### 几条硬规则（`npm run lint:arch` 会强制）

- 渲染进程只有 `src/renderer/src/api/` 可以碰 `window.api`。
- `src/shared/` 不得引用 Node 模块、`window`、`document`。
- 颜色值只能出现在 `tokens.css`，组件里只准写 `var(--xxx)`。
- IPC 不抛异常，一律返回 `{ ok: true, value } | { ok: false, error }`。

## 隐私说明

- API key 只存在本机 `settings.json`，不进代码、不进渲染进程。
- 翻译时，书籍当前段落（加上前一段末尾 200 字符）会发送到你配置的模型接口。请自行确认这是否符合你对书籍版权与隐私的要求。
- 译文缓存保存在 `%APPDATA%\bilingual-reader\cache\translations.json`（含原文派生的哈希与译文，不含 API key）。删除这个文件即清空缓存。
- 本仓库不含任何电子书文件；`spikes/fixtures/` 已被 `.gitignore` 排除。

## 已知限制与路线图

| 版本 | 内容 | 状态 |
|------|------|------|
| bet① | TXT / MD、顺序翻译、目录跳章、错误分级 | ✅ |
| bet② | 并发 4 段、本地缓存（重开不重译）、进度与缓存计数、切章中断、书内注释去重 | ✅ 当前版本 |
| bet③ | 设置页（模型 / 并发 / 字号 / 行距 / 深色模式 / 色卡切换，key 加密存储）、缓存管理 | 计划中 |
| bet④ | EPUB 直接打开、书架 / 最近阅读 / 进度记忆 | 计划中 |
| bet⑤ | 打包成 exe 双击即用 | 计划中 |
| 后续 | 迁移到微信小程序 | 远期 |

bet② 已知限制：并发数、模型配置仍靠手改 `settings.json`（设置页在 bet③）；注释去重只记本次打开过程，重开程序后重新计算（缓存命中所以不花钱）；仅支持 TXT / MD。

## 文档索引

- 产品需求：`docs/pm/prds/`
- 设计文档（含 Shape Up 式的预算、bet 切片与熔断点）：`docs/pm/specs/`
- 界面原型（可在浏览器打开）：`docs/mockups/reader-v1.html`、`palettes.html`
- 技术验证结论：`spikes/r1-epub/RESULT.md`、`r2-llm/RESULT.md`、`r3-speed/RESULT.md`
- bet① 技术规格与实施计划：`docs/prototype/bet1-ugly-version/`
- 决策与日志：`.pm-wiki/`

## 技术栈

Electron 44 · Vue 3 · TypeScript · Pinia · electron-vite · Vitest
