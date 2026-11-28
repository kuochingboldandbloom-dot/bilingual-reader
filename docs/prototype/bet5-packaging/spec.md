# bet⑤「打包成 exe」技术规格

**Goal:** 设计文档 §15 的 bet⑤——把双语对照阅读器打成一个 Windows 安装包，装在自己电脑上双击即用；装好以后开发版里积累的书架、设置、密钥、译文缓存原样可用。设计文档里这一格的另一半「修 bug」，本轮只修打包过程中暴露的问题（用户确认目前没有已知 bug）。

**Architecture:** 改动集中在三处——`electron-builder.yml`（从脚手架模板改成正式配置）、`src/main/index.ts` 启动段（数据目录、单实例）、`scripts/`（检查构建产物的脚本）。业务代码一行不动。

**Tech Stack:** 无新依赖。electron-builder 26 已在 devDependencies；图标由图像生成工具出图，electron-builder 把 PNG 转成多尺寸 ICO。

来源：`docs/pm/prds/2026-11-27-bilingual-reader-prd.md` 非功能需求「平台」、边界情况「中文路径」、风险表「electron-builder 国内镜像」；`docs/pm/specs/2026-11-27-bilingual-reader-design.md` §15、§18；全局契约 `docs/prototype/bet1-ugly-version/spec.md` 模块表 bet⑤ 列。

用户决定（2026-11-29）：交付形态选**安装包**（不要便携版）；图标选「摊开的书 + 双色书签」方向；不做自动更新与代码签名。

---

## 1. 范围

做：
- NSIS 安装包：双击自动装到当前用户目录并启动，不要管理员权限，桌面与开始菜单各一个图标，可在系统「应用」里卸载。
- 正式的产品名、应用标识、可执行文件名、图标；删掉模板遗留的假自动更新地址与非 Windows 平台配置。
- 三处加固：数据目录钉死、只允许开一个实例、入包文件白名单并核对包内容。
- 一个检查构建产物的脚本和对应 npm 命令。

不做：便携版、自动更新、代码签名、macOS / Linux 包、安装向导（选目录、勾组件）、开机自启、文件关联（双击 epub 用本程序打开）。

## 2. 交付物与安装体验

| 项 | 值 | 说明 |
|---|---|---|
| 文件 | `dist/双语对照阅读器-1.0.0-setup.exe` | 版本号取自 `package.json` |
| 产品名 `productName` | 双语对照阅读器 | 桌面图标名、开始菜单名、「应用」列表里的名字 |
| 应用标识 `appId` | `com.bilingual-reader` | **与 `index.ts` 里已有的 `setAppUserModelId` 保持一致**，否则任务栏分组与快捷方式对不上；发布后不可改 |
| 可执行文件名 | `bilingual-reader.exe` | 英文，避免命令行与日志里出现中文路径 |
| 安装位置 | `%LOCALAPPDATA%\Programs\bilingual-reader` | 按用户安装（`perMachine: false`）。builder 对一键按用户安装用的是包名而不是产品名（查 26.18 源码 `getWindowsInstallationDirName` 得出），所以路径是英文 |
| 安装方式 | 一键安装（`oneClick: true`） | 双击 → 自动装 → 自动启动；不出现目录选择与语言选择 |
| 快捷方式 | 桌面 + 开始菜单 | |
| 卸载 | 系统「应用」里卸载；默认**保留** `%APPDATA%` 下的数据与「文档」下的书库 | `deleteAppDataOnUninstall: false`。卸载器认识 `%APPDATA%\bilingual-reader`，若选了删除应用数据，删的就是它 |
| 体积 | 目标 ≤ 150 MB（PRD） | 实测多少记多少，超出如实报告 |

安装器语言固定为简体中文：多语言的一键安装器会先弹"选择安装语言"，只要中文就没这一步。

## 3. 加固一：数据目录钉死

**现状**：开发版的数据在 `%APPDATA%\bilingual-reader`（`settings.json`、`shelf.json`、`cache/translations.json`、Chromium 的 Local Storage 等）。

**风险**：Electron 找数据目录用的是应用名，而应用名优先取 `productName`。安装版的名字是「双语对照阅读器」，按规则它会去用 `%APPDATA%\双语对照阅读器`——打开是空书架、要重填密钥。

> **实测结果（2026-11-29，Task 1 探针，结论「乙」）：这条推断不成立。** 启动免安装版后 `%APPDATA%` 下没有新建目录，数据仍落在 `%APPDATA%\bilingual-reader`——Electron 在这里取的是包名。**所以本节的做法不执行**，只保留 `index.ts` 里一句注释说明原因。详见 `.pm-wiki/log.md`。以下原文保留，作为"按文档规则推断、被实测推翻"的记录。

**做法**（验证确认目录确实会变才做；没变则只加一行注释说明）：

```ts
// 开发版的应用名是 package.json 的 name，安装版是 productName，两者不同。
// 钉死成同一个目录，装好以后书架、设置、密钥、译文缓存原样可用。
app.setPath('userData', join(app.getPath('appData'), USER_DATA_DIR_NAME))
```

- `USER_DATA_DIR_NAME = 'bilingual-reader'`，放在 `src/main/appPaths.ts`，并提供纯函数 `resolveUserDataDir(appData)`。
- 必须在 `app.whenReady()` 之前调用。
- 验证时顺带看 Chromium 的数据（`Cache`、`Local Storage`、`Session Storage`）落在哪里；若仍落在旧目录，再补一句 `app.setPath('sessionData', …)`。
- 副作用（接受）：开发版与安装版共用一份数据。

## 4. 加固二：只允许开一个实例

**现状**：没有单实例锁。装好后有桌面图标，连点两次会开两个程序，同时写 `shelf.json` 与 `settings.json`。

**做法**：

```ts
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => { /* 已有窗口：还原并置前 */ })
  // 原有的 whenReady 流程
}
```

- `BrowserWindow` 实例提到模块级变量，`second-instance` 里 `isMinimized()` 则还原，再 `focus()`。
- 第二个实例直接退出，不弹任何提示。
- 开发版与安装版数据目录相同，所以互相也挡得住——不会出现开发版和安装版同时写同一份文件。

## 5. 加固三：入包文件白名单

**现状**：模板配置是排除式的（只排了几个点文件）。electron-builder 的默认规则是"项目目录下的所有文件都进包"，它**不读 `.gitignore`**——照现状打包，`spikes/fixtures/` 里三本不入库的版权样本 epub、`docs/`、`.pm-wiki/`、`tests/` 都会进安装包。

**做法**：改成白名单，`files` 只写运行要的东西：

```yaml
files:
  - out/**
  - package.json
```

生产依赖的 `node_modules` 由 electron-builder 自动带上，不用写。以后仓库里新增任何目录，默认都不进包。

**核对**：新增 `scripts/check-package.mjs`，列出安装包内 `app.asar` 的全部文件，交给纯函数 `checkPackageListing(lines)` 判断：

- 必须有：`/out/main/index.js`、`/out/preload/index.js`、`/out/renderer/index.html`、`/package.json`。
- 不许有：路径以 `/docs/`、`/spikes/`、`/tests/`、`/.pm-wiki/`、`/scripts/` 开头；扩展名为 `.epub`；`node_modules` 之外扩展名为 `.md`、`.test.ts` 的文件（依赖包自带的 README 不算违规）。
- 另报：`app.asar` 大小、安装包大小（超过 150 MB 报警但不判失败）。

任何一条不满足，脚本退出码非 0。npm 命令：`npm run verify:package`。

## 6. 验证方式

配置类改动写不了单元测试，用"检查构建产物"代替；能抽成纯函数的才写测试。

### 6.1 自动化

| 对象 | 方式 |
|---|---|
| `resolveUserDataDir` | 单元测试 |
| `checkPackageListing` | 单元测试（有 / 缺 / 混入各类各一条） |
| 数据目录是否随产品名变化（§3 的前提） | **探针**：先只改产品名、不钉死，打一版免安装目录，启动后看 `%APPDATA%` 下新增了哪个目录。结论写进 log，决定 §3 做不做 |
| 中文路径能否打包（§8） | **探针**：在当前仓库路径原地打一版免安装目录。成则继续；败则把构建临时复制到纯英文路径再打，仓库不动 |
| 安装包能打出来 | `npm run build:win` 退出码 0 |
| 包内容 | `npm run verify:package` 退出码 0 |
| 单实例 | 免安装目录里启动两个进程，数主窗口句柄只有 1 个 |
| 小尺寸图标 | 把 ICO 里的 16 / 32 / 48 像素各导出成图，看还认不认得出是书和书签 |

### 6.2 手工验收

1. 双击安装包，全程没有管理员授权弹窗，装完程序自动打开。
2. 桌面图标、任务栏图标、窗口左上角都是新图标。
3. 打开后书架、模型设置、阅读进度都在，不用重填密钥，能直接接着读。
4. 设置页「打开数据文件夹」打开的是 `%APPDATA%\bilingual-reader`。
5. 再双击一次桌面图标，不新开窗口，已有的那个被调到前面。
6. （可选）卸载后「文档\Bilingual Reader Library」和译文缓存还在。

主进程有改动：验收前关掉开发模式的程序，**不要**同时开开发版和安装版。

## 7. 文档同步

- 全局契约模块表 bet⑤ 列「打包 exe ✅」；目录树加 `scripts/check-package.mjs`、`src/main/appPaths.ts`。
- README：路线图表 bet⑤「计划中」→「已完成」；「项目结构」与「常用命令」加 `verify:package`；写一段「打包与安装」；删掉「`npm run build:win` 尚未验证」里的"尚未验证"。
- 设计文档 §18 勾掉「中文路径对 electron-builder 的影响 → bet⑤」，写上实测结论。

## 8. 风险与应对

| 风险 | 应对 |
|---|---|
| 仓库在含中文和空格的路径下，打包可能失败 | 先原地试（§6.1）；失败则把构建复制到纯英文路径打，仓库不搬家 |
| 首次打包要下载 NSIS、图标转换与代码签名工具，本机无缓存、未配镜像 | 卡住再处理；优先用项目内 `.npmrc` 配镜像，不改系统环境变量 |
| 列包内容的 `@electron/asar` 目前只是打包工具带进来的间接依赖 | 写进 `devDependencies`，版本锁定，不依赖目录碰巧被提升到顶层 |
| 未签名的 exe 触发 Windows 安全提示 | 本机构建的文件通常不弹；弹了点「更多信息 → 仍要运行」。不买证书 |
| `userData` 钉死后，开发版的一个实验性改动可能弄坏真实数据 | 现状本就如此（开发版一直在用这份数据），不新增风险；动手改数据格式前先备份该目录 |
| 自动把 PNG 转 ICO 失败或小尺寸发糊 | 先出 16 / 32 / 48 看效果；不行就自己写脚本逐尺寸缩放后打包成 ICO |
| 配置项名与 electron-builder 26 实际不符 | 未知字段会在打包时报错，按报错改；不凭印象硬写 |
