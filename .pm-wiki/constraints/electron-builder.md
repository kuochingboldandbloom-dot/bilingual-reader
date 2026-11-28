# electron-builder 26.18 约束（bet⑤ 查实）

日期：2026-11-29。以下都翻过 `node_modules/app-builder-lib` 源码，不是印象。

- **`files` 不读 `.gitignore`**，默认把项目目录下的文件都带上。仓库里 `spikes/fixtures/`（版权样本，只在 `.gitignore` 里）照默认规则会进安装包 → 入包清单必须用白名单。
- **一键、按用户安装时，安装目录用的是包名而不是产品名**：`getWindowsInstallationDirName(appInfo, !oneClick || isPerMachine)`，一键按用户时取 `appInfo.sanitizedName` → `%LOCALAPPDATA%\Programs\bilingual-reader`。
- **卸载器会删 `%APPDATA%\<APP_FILENAME>`、`%APPDATA%<产品名>`、`%APPDATA%<包名>`**（`templates/nsis/uninstaller.nsh` 237–243 行），仅在用户选择删除应用数据时执行。与"数据目录钉死为 `bilingual-reader`"一致。
- **图标可以直接给 PNG**（≥ 256×256），builder 自动转多尺寸 ICO；同目录下若同时有 `icon.ico`，**ICO 优先**——换图标必须删掉模板的 `build/icon.ico`。
- **首次打包要联网下载三样工具**：NSIS、图标转换（`icons@1.2.3`）、代码签名工具，都从 `electron-userland/electron-builder-binaries` 拉，镜像走 `ELECTRON_BUILDER_BINARIES_MIRROR`。本机无缓存。
- **NSIS 配置项**（`scheme.json` 核对过）：`oneClick`（默认 true）、`perMachine`（默认 false）、`installerLanguages`、`language`（LCID，简体中文 `2052`）、`deleteAppDataOnUninstall`（默认 false）、`runAfterFinished`。
- **`@electron/asar` 3.4.1** 只是 builder 的间接依赖，恰好被 npm 提升到顶层；脚本要用它的 `listPackage`，就得显式写进 `devDependencies`。
- **`eslint.config.mjs` 忽略 `scripts/**`**，放进去的脚本不受 lint 管，但 `prettier --write .` 会格式化它们，按 prettier 风格写。
- **`vitest.config.ts` 只收 `src/**/*.test.ts`**，脚本的单测要加一条 include。
