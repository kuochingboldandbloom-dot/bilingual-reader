# bet⑤「打包成 exe」实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use pm-executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 出一个 Windows 安装包，双击装到当前用户目录、不要管理员权限；装好后开发版的书架、设置、密钥、译文缓存原样可用；再双击图标不新开窗口；安装包里不夹带仓库里的文档、测试和版权样本。

**Architecture:** 改动集中在三处——`electron-builder.yml`（模板 → 正式配置，入包文件用白名单）、`src/main/index.ts` 启动段（数据目录钉死、单实例锁，抽一个纯函数 `resolveUserDataDir` 出来测）、`scripts/`（检查构建产物的脚本：纯函数 `checkPackageListing` 有单测，`check-package.mjs` 负责读 asar 和打印）。业务代码不动。

**Tech Stack:** electron-builder 26.18（已在 devDependencies）、`@electron/asar` 3.4.1（补进 devDependencies）、Vitest、PowerShell 7（Bash 禁用）、System.Drawing（缩放图标、出预览图）。

**Input Spec:** `docs/prototype/bet5-packaging/spec.md`

**约定：** 每个 Task 结束跑 `npm run qa` 全绿再提交；提交信息 `<type>(<scope>): 中文描述`。实现与计划有偏差时以仓库为准，并记进 `.pm-wiki/log.md`。**新写的 `.ts` 文件提交前跑 `npx eslint --fix <文件>`，再用 `git diff -w` 确认只是折行**（长行不折会一行一条 lint 警告）。

**探针纪律：** Task 1 和 Task 7 要启动打出来的程序。启动前先确认开发版没在跑（`Get-Process electron -ErrorAction SilentlyContinue`）；在跑就请用户关掉，**不替用户杀进程**。探针启动的是我自己开的进程，用 `CloseMainWindow()` 关，不 `Stop-Process`。

**顺序说明：** 两个"没实测"的结论放在最前面（Task 1）——数据目录会不会随产品名变、中文路径能不能打包——后面 Task 2 做不做取决于它。单实例锁（Task 3）写完当时验不了，要到 Task 7 打出包来一起验。

---

### Task 1: 探针——数据目录会不会变、中文路径能不能打包

**Files:**
- Modify: `electron-builder.yml`（只改身份三项、删 `publish` 段）
- Modify: `.pm-wiki/log.md`

只改产品身份，别的先不动，这样目录变化只可能来自产品名。

- [ ] **Step 1: 改 `electron-builder.yml` 头部三行，删掉末尾 `publish` 段**

```yaml
appId: com.bilingual-reader
productName: 双语对照阅读器
directories:
  buildResources: build
```

`win` 段加一行 `executableName: bilingual-reader`（替换原来的 `executableName: app`）。文件末尾这两行删掉：

```yaml
publish:
  provider: generic
  url: https://example.com/auto-updates
```

- [ ] **Step 2: 确认开发版没在跑，然后在中文路径原地打一版免安装目录**

```powershell
Get-Process electron -ErrorAction SilentlyContinue | ForEach-Object { "开发版在跑：PID $($_.Id)" }
$env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
npm run build:unpack
"build exit: $LASTEXITCODE"
Get-ChildItem dist\win-unpacked | ForEach-Object { $_.Name }
```

预期：退出码 0；`dist\win-unpacked\` 里有 `bilingual-reader.exe`（exe 名以实际为准，记 log）。首次会下载工具，卡住超过 10 分钟就停下来查镜像，不硬等。
**这一步同时回答第二个问题**：退出码 0 = 中文路径能打包；非 0 = 把报错原文记 log，改为把仓库（不含 `node_modules`、`dist`、`.git`）复制到 `D:\br-build\` 打，仓库不搬家，后面所有打包命令都在那边跑。

- [ ] **Step 3: 启动打出来的程序 10 秒，关掉，看 `%APPDATA%` 下多了什么、动了什么**

```powershell
$exe = (Get-ChildItem dist\win-unpacked -Filter *.exe | Select-Object -First 1).FullName
$before = Get-Date
$p = Start-Process -FilePath $exe -PassThru
Start-Sleep -Seconds 10
"窗口数: $(@((Get-Process -Id $p.Id).MainWindowHandle | Where-Object { $_ -ne 0 }).Count)"
$p.CloseMainWindow() | Out-Null
if (-not $p.WaitForExit(8000)) { '8 秒内没退出' }
Start-Sleep -Seconds 2
'--- 这段时间里新建的目录'
Get-ChildItem $env:APPDATA -Directory | Where-Object { $_.CreationTime -gt $before } | ForEach-Object { "  $($_.Name)" }
'--- 这段时间里写过的文件（只看两个候选目录的下一层）'
foreach ($d in 'bilingual-reader', '双语对照阅读器') {
  $dir = Join-Path $env:APPDATA $d
  if (Test-Path $dir) {
    $hits = Get-ChildItem $dir | Where-Object { $_.LastWriteTime -gt $before }
    "  $d : 存在，动过的直接子项 $($hits.Count) 个（$($hits.Name -join ', ')）"
  } else { "  $d : 不存在" }
}
```

预期两种结果之一，原文记 log：
- **甲**：新建了 `双语对照阅读器`，`bilingual-reader` 没动 → 「数据目录随产品名变」成立，**Task 2 要做**。
- **乙**：没新建目录，`bilingual-reader` 里有文件被动过 → 结论不成立，**Task 2 只加注释不改行为**。

- [ ] **Step 4: 清理探针留下的东西**

```powershell
Remove-Item -Recurse -Force dist\win-unpacked
# 仅当 Step 3 是「甲」：删掉探针新建的空数据目录，免得以后看着碍事
$probe = Join-Path $env:APPDATA '双语对照阅读器'
if (Test-Path $probe) { Remove-Item -Recurse -Force $probe }
```

删之前先 `Get-ChildItem $probe` 看一眼，里面只该有 `settings.json` 和几个 Chromium 目录；要是出现 `shelf.json` 或 `cache\translations.json`，说明判断错了，停下来查。

- [ ] **Step 5: 把结论写进 `.pm-wiki/log.md`，提交**

log 条目格式：`### 2026-11-29 bet⑤ Task 1 探针`，写清三个结论（中文路径能否打包、exe 实际文件名、数据目录变没变）和依据的输出。

```powershell
git add electron-builder.yml .pm-wiki/log.md .pm-wiki/constraints/electron-builder.md docs/prototype/bet5-packaging/spec.md
git commit -m "build(bet5): 产品名、应用标识与可执行文件名；记探针结论"
```

---

### Task 2: 数据目录钉死（仅当 Task 1 是「甲」才做；是「乙」就跳过，在 log 记一句"未改代码，原因……"）

**Files:**
- Create: `src/main/appPaths.ts`、`src/main/appPaths.test.ts`
- Modify: `src/main/index.ts`（import 区、`app.whenReady()` 之前）

- [ ] **Step 1: 写失败的测试**

```ts
// src/main/appPaths.test.ts
import { describe, it, expect } from 'vitest'
import { join } from 'node:path'
import { USER_DATA_DIR_NAME, resolveUserDataDir } from './appPaths'

describe('resolveUserDataDir', () => {
  it('固定在 appData 下的 bilingual-reader，就是开发版一直在用的目录', () => {
    expect(resolveUserDataDir('C:/Users/me/AppData/Roaming')).toBe(
      join('C:/Users/me/AppData/Roaming', 'bilingual-reader')
    )
  })
  it('目录名单独导出，别处要用时不必从路径里反拆', () => {
    expect(USER_DATA_DIR_NAME).toBe('bilingual-reader')
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

```powershell
npx vitest run src/main/appPaths.test.ts
```

预期：FAIL，`Failed to resolve import "./appPaths"`。

- [ ] **Step 3: 实现**

```ts
// src/main/appPaths.ts
import { join } from 'node:path'

/**
 * 数据目录名。开发版的应用名取 package.json 的 name，安装版取 productName（「双语对照阅读器」），
 * 而 Electron 按应用名找数据目录——不钉死的话，装好以后会去用一个新建的空目录。
 * 钉成开发版一直在用的这个名字：书架、设置、密钥、译文缓存原样可用。
 */
export const USER_DATA_DIR_NAME = 'bilingual-reader'

/** 给定 appData（Windows 上是 %APPDATA%），返回本应用的数据目录 */
export function resolveUserDataDir(appData: string): string {
  return join(appData, USER_DATA_DIR_NAME)
}
```

`src/main/index.ts`：import 区加 `import { resolveUserDataDir } from './appPaths'`；在 `app.whenReady().then(() => {` 这一行的**上面**加：

```ts
// 必须在 whenReady 之前。原因见 appPaths.ts
app.setPath('userData', resolveUserDataDir(app.getPath('appData')))
```

- [ ] **Step 4: 跑测试确认通过**

```powershell
npx vitest run src/main/appPaths.test.ts
```

预期：2 passed。

- [ ] **Step 5: `npx eslint --fix`，qa，提交**

```powershell
npx eslint --fix src/main/appPaths.ts src/main/appPaths.test.ts
git diff -w --stat
npm run qa
git add src/main/appPaths.ts src/main/appPaths.test.ts src/main/index.ts
git commit -m "fix(main): 数据目录钉死为 bilingual-reader，安装版不再另开空目录"
```

预期：`git diff -w --stat` 里除新文件外 `index.ts` 只多 3 行；qa 退出码 0，`lint:arch ok (61 files)`。

---

### Task 3: 单实例锁

**Files:**
- Modify: `src/main/index.ts`（`app.whenReady().then(...)` 整段外面套一层）

Electron 的锁没法在 Vitest 里测，这一步靠 typecheck + Task 7 的探针 + 手工验收第 5 条。

- [ ] **Step 1: 改 `index.ts`**

把 `app.whenReady().then(() => {` 到它配对的 `})`（`createWindow()` 和 `app.on('activate', …)` 之后那个）整段**原样缩进两格**，包进下面这层的 `else` 里：

```ts
// 只允许开一个：装好以后连点两次桌面图标，不该开两个程序同时写 shelf.json 和 settings.json。
// 开发版和安装版数据目录相同，所以互相也挡得住。
if (!app.requestSingleInstanceLock()) {
  // 没拿到锁 = 已经有一个在跑。这个实例什么都不初始化，直接退出
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })

  app.whenReady().then(() => {
    // ……原有内容不变……
  })
}
```

文件末尾的 `app.on('window-all-closed', …)` 留在外面不动。

- [ ] **Step 2: qa**

```powershell
npm run qa
```

预期：退出码 0，测试数不变（没加测试），typecheck 通过。

- [ ] **Step 3: 提交**

```powershell
git add src/main/index.ts
git commit -m "fix(main): 只允许开一个实例，再启动时把已有窗口置前"
```

---

### Task 4: 入包规则 `package-rules.mjs`（纯函数，TDD）

**Files:**
- Create: `scripts/package-rules.mjs`、`scripts/package-rules.test.mjs`
- Modify: `vitest.config.ts`（`include` 加一条）

- [ ] **Step 1: `vitest.config.ts` 的 include 加一条**

```ts
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs']
```

- [ ] **Step 2: 写失败的测试**

```js
// scripts/package-rules.test.mjs
import { describe, it, expect } from 'vitest'
import { checkPackageListing, REQUIRED_ENTRIES } from './package-rules.mjs'

// asar 列出来的路径：正斜杠、以 / 开头、目录不带尾斜杠
const OK = [
  '/out',
  ...REQUIRED_ENTRIES,
  '/node_modules',
  '/node_modules/fflate/package.json',
  '/node_modules/fflate/README.md'
]

describe('checkPackageListing', () => {
  it('只有该有的 → 通过', () => {
    expect(checkPackageListing(OK)).toEqual([])
  })

  it('缺了渲染层 → 报缺哪一项', () => {
    const lines = OK.filter((l) => l !== '/out/renderer/index.html')
    expect(checkPackageListing(lines)).toEqual(['缺少 /out/renderer/index.html'])
  })

  it('依赖包自带的 README.md 不算违规', () => {
    expect(checkPackageListing(OK)).toEqual([])
    expect(checkPackageListing([...OK, '/node_modules/foo/docs/README.md'])).toEqual([])
  })

  it('混进仓库目录 → 按目录计数；epub 放哪都点名', () => {
    const lines = [...OK, '/spikes', '/spikes/lib/epub.mjs', '/out/lighthouse.epub']
    expect(checkPackageListing(lines)).toEqual([
      '不该进包的文件：/out/lighthouse.epub（.epub）',
      '不该进包的目录：/spikes/（1 项）'
    ])
  })

  it('仓库自己的文档和测试不许进包', () => {
    const lines = [...OK, '/README.md', '/src/main/appPaths.test.ts']
    expect(checkPackageListing(lines)).toEqual([
      '不该进包的文件：/README.md（.md）',
      '不该进包的文件：/src/main/appPaths.test.ts（.test.ts）'
    ])
  })

  it('目录本身那一项（不带尾斜杠）也算违规，但不重复计数', () => {
    expect(checkPackageListing([...OK, '/docs'])).toEqual(['不该进包的目录：/docs/（0 项）'])
  })
})
```

- [ ] **Step 3: 跑测试确认失败**

```powershell
npx vitest run scripts/package-rules.test.mjs
```

预期：FAIL，`Failed to resolve import "./package-rules.mjs"`（或 `checkPackageListing is not a function`）。

- [ ] **Step 4: 实现**

```js
// scripts/package-rules.mjs
// 安装包里必须有、不许有的东西。来源：docs/prototype/bet5-packaging/spec.md §5
export const REQUIRED_ENTRIES = [
  '/out/main/index.js',
  '/out/preload/index.js',
  '/out/renderer/index.html',
  '/package.json'
]

export const FORBIDDEN_PREFIXES = ['/docs/', '/spikes/', '/tests/', '/.pm-wiki/', '/scripts/']

/** 依赖包自带 README 之类，不算违规，所以这几条只管 node_modules 之外 */
const FORBIDDEN_OUTSIDE_NODE_MODULES = ['.md', '.test.ts']

/** 任何位置都不许有：书是用户的，样本是有版权的书 */
const FORBIDDEN_ANYWHERE = ['.epub']

/** PRD 的安装包体积目标，只用来提醒，不判失败 */
export const SIZE_LIMIT_BYTES = 150 * 1024 * 1024

/**
 * @param {string[]} lines asar 里的路径，统一成正斜杠、以 / 开头、目录不带尾斜杠
 * @returns {string[]} 错误说明；空数组 = 通过
 */
export function checkPackageListing(lines) {
  const errors = []
  for (const entry of REQUIRED_ENTRIES) {
    if (!lines.includes(entry)) errors.push(`缺少 ${entry}`)
  }

  const dirCounts = new Map()
  for (const line of lines) {
    const dir = FORBIDDEN_PREFIXES.find((p) => line === p.slice(0, -1) || line.startsWith(p))
    if (dir) {
      if (line.startsWith(dir)) dirCounts.set(dir, (dirCounts.get(dir) ?? 0) + 1)
      continue
    }
    const inNodeModules = line.startsWith('/node_modules/')
    const suffixes = inNodeModules
      ? FORBIDDEN_ANYWHERE
      : [...FORBIDDEN_ANYWHERE, ...FORBIDDEN_OUTSIDE_NODE_MODULES]
    const suffix = suffixes.find((s) => line.endsWith(s))
    if (suffix) errors.push(`不该进包的文件：${line}（${suffix}）`)
  }
  for (const [dir, count] of dirCounts) errors.push(`不该进包的目录：${dir}（${count} 项）`)
  return errors
}
```

- [ ] **Step 5: 跑测试确认通过**

```powershell
npx vitest run scripts/package-rules.test.mjs
```

预期：6 passed。

- [ ] **Step 6: qa，提交**

```powershell
npm run qa
git add scripts/package-rules.mjs scripts/package-rules.test.mjs vitest.config.ts
git commit -m "feat(build): 入包规则纯函数与单测"
```

预期：退出码 0；测试数比上一个 Task 多 6。

---

### Task 5: 检查脚本 `check-package.mjs`

**Files:**
- Create: `scripts/check-package.mjs`
- Modify: `package.json`（`devDependencies` 加 `@electron/asar`，`scripts` 加 `verify:package`）

- [ ] **Step 1: 把 `@electron/asar` 显式写进 devDependencies**

```powershell
npm install --save-dev --save-exact @electron/asar@3.4.1
"install exit: $LASTEXITCODE"
```

预期：退出码 0；`package.json` 的 `devDependencies` 多一行 `"@electron/asar": "3.4.1"`，`package-lock.json` 有改动。`postinstall` 会顺带跑 `electron-builder install-app-deps`，正常。

- [ ] **Step 2: `package.json` 的 `scripts` 里，`"build:win"` 那行下面加一行**

```json
    "verify:package": "node scripts/check-package.mjs",
```

- [ ] **Step 3: 写脚本**

```js
// scripts/check-package.mjs
// 打包后跑：npm run verify:package。核对安装包里只有运行要的东西。来源：docs/prototype/bet5-packaging/spec.md §5
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { listPackage } from '@electron/asar'
import { checkPackageListing, SIZE_LIMIT_BYTES } from './package-rules.mjs'

const unpackedDir = 'dist/win-unpacked'
const asarPath = join(unpackedDir, 'resources', 'app.asar')
const mb = (bytes) => `${(bytes / 1024 / 1024).toFixed(1)} MB`

const problems = []

// asar 列出来的路径在 Windows 上是反斜杠，先统一成正斜杠再交给规则
const listing = listPackage(asarPath).map((p) => p.split('\\').join('/'))
problems.push(...checkPackageListing(listing))
console.log(`app.asar：${listing.length} 项，${mb(statSync(asarPath).size)}`)

const installer = readdirSync('dist').find((name) => name.endsWith('-setup.exe'))
if (!installer) {
  problems.push('dist 里找不到安装包（*-setup.exe）——先跑 npm run build:win')
} else {
  const size = statSync(join('dist', installer)).size
  const limitMb = SIZE_LIMIT_BYTES / 1024 / 1024
  console.log(`安装包：${installer}，${mb(size)}（PRD 目标 ≤ ${limitMb} MB）`)
  if (size > SIZE_LIMIT_BYTES) {
    console.log(`超过 PRD 的 ${limitMb} MB 目标：不判失败，但要在 log 里如实记录`)
  }
}

console.log('\n包内文件（node_modules 除外）：')
for (const line of listing.filter((l) => !l.startsWith('/node_modules'))) console.log(`  ${line}`)

if (problems.length) {
  console.error(`\n未通过：${problems.length} 项\n${problems.join('\n')}`)
  process.exit(1)
}
console.log('\nverify:package ok')
```

- [ ] **Step 4: 没有 `dist` 时应当报错退出，不是静默通过**

```powershell
npm run verify:package
"exit: $LASTEXITCODE"
```

预期：非 0 退出码，报 `ENOENT ... app.asar`（Task 1 已删掉 `dist\win-unpacked`）。要是退出码是 0，说明脚本有问题，修到非 0 为止。

- [ ] **Step 5: qa，提交**

```powershell
npx prettier --write scripts/check-package.mjs scripts/package-rules.mjs scripts/package-rules.test.mjs
npm run qa
git add package.json package-lock.json scripts/check-package.mjs scripts/package-rules.mjs scripts/package-rules.test.mjs
git commit -m "feat(build): 打包后核对包内容的脚本 npm run verify:package"
```

预期：退出码 0。prettier 若改了 `package-rules.*` 的格式，一并提交；`git diff -w` 确认无逻辑变化。

---

### Task 6: 图标

**Files:**
- Replace: `build/icon.png`、`resources/icon.png`
- Delete: `build/icon.ico`、`build/icon.icns`、`build/entitlements.mac.plist`
- Modify: `src/main/index.ts`（`BrowserWindow` 构造参数里的 `icon`）

- [ ] **Step 1: 生成透明底的图标源图**

用图像生成工具出一张 1536×1536、**透明背景**的图，方向是用户选定的「摊开的书 + 双色书签」，提示词如下（在精修版基础上明确四角透明）：

> 桌面应用图标，正方形构图，纯扁平矢量风格，边缘干净锐利，完全没有柔和阴影、没有模糊发光、没有写实纸纹，以便缩小到 16 像素仍然清晰。主体是从正上方俯视的摊开的书，居中，体量饱满，书的宽度约占画面宽度的 62%。左右两页是接近纯白的暖白色 #fbf7ee，整本书的外轮廓和中间书脊都有一圈清晰的墨黑色 #1f1b16 描边，描边宽度约为书本宽度的 3%，封底露出的边缘是赭棕色 #8b5e34。书脊底部垂下一条短而粗的燕尾形书签带，宽度约为书本宽度的 18%，末端是三角形剪口，书签带左半是赭棕色 #8b5e34、右半是墨黑色 #1f1b16。书和书签放在一个暖沙色 #cdb289 的圆角方形底板上，圆角约占边长的 22%，底板颜色完全均匀没有渐变，底板外缘有一圈很细的墨黑色 #1f1b16 轮廓线，底板占画面约 86%、四周留均匀空白。底板以外的背景必须完全透明。只使用暖白、墨黑、赭棕、暖沙四种颜色，色块边界清晰锐利，高对比，现代书房气质，居中对称，无透视，无任何文字。

把返回的图片下载到仓库：

```powershell
Invoke-WebRequest -Uri '<返回的图片地址>' -OutFile build\icon-new.png
Get-Item build\icon-new.png | ForEach-Object { "$($_.Length) bytes" }
```

- [ ] **Step 2: 缩成 1024×1024 的 `build/icon.png`，确认四角透明，同步到 `resources/`，删模板遗留文件**

```powershell
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile((Resolve-Path build\icon-new.png))
"源图: $($src.Width)x$($src.Height)"
$bmp = [System.Drawing.Bitmap]::new(1024, 1024)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$g.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
$g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
$g.Clear([System.Drawing.Color]::Transparent)
$g.DrawImage($src, 0, 0, 1024, 1024)
$g.Dispose(); $src.Dispose()
$bmp.Save((Join-Path (Get-Location) 'build\icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)
"四角 alpha: $($bmp.GetPixel(0,0).A) $($bmp.GetPixel(1023,0).A) $($bmp.GetPixel(0,1023).A) $($bmp.GetPixel(1023,1023).A)"
$bmp.Dispose()
Remove-Item build\icon-new.png
Copy-Item build\icon.png resources\icon.png -Force
git rm -q build/icon.ico build/icon.icns build/entitlements.mac.plist
git status --short
```

预期：四角 alpha 全是 0（透明）。不是 0 就别往下走——白边在深色任务栏上很难看，回 Step 1 重新生成。
`git status` 里应有：`M build/icon.png`、`M resources/icon.png`、`D build/icon.ico`、`D build/icon.icns`、`D build/entitlements.mac.plist`。

- [ ] **Step 3: 开发模式下窗口也用新图标**

`src/main/index.ts` 第 31 行

```ts
    ...(process.platform === 'linux' ? { icon } : {}),
```

改成

```ts
    icon,
```

（打包后 Windows 用 exe 里的图标；这行管的是开发模式下窗口左上角和任务栏。macOS 会忽略这个选项。）

- [ ] **Step 4: 出小尺寸预览图看效果**

```powershell
New-Item -ItemType Directory -Force dist | Out-Null
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile((Resolve-Path build\icon.png))
$sheet = [System.Drawing.Bitmap]::new(420, 300)
$g = [System.Drawing.Graphics]::FromImage($sheet)
$g.Clear([System.Drawing.Color]::FromArgb(32, 32, 32))
$g.FillRectangle([System.Drawing.Brushes]::White, 0, 150, 420, 150)
$g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
$x = 10
foreach ($s in 16, 32, 48, 256) {
  $g.DrawImage($src, $x, 16, $s, $s)
  if ($s -le 48) { $g.DrawImage($src, $x, 166, $s, $s) }
  $x += $s + 12
}
$g.Dispose(); $src.Dispose()
$big = [System.Drawing.Bitmap]::new(840, 600)
$g2 = [System.Drawing.Graphics]::FromImage($big)
$g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::NearestNeighbor
$g2.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::Half
$g2.DrawImage($sheet, 0, 0, 840, 600)
$g2.Dispose()
$big.Save((Join-Path (Get-Location) 'dist\icon-preview.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$big.Dispose(); $sheet.Dispose()
```

打开 `dist\icon-preview.png`（上半深色任务栏、下半浅色，各画 16 / 32 / 48 / 256 像素）。判断标准：16 像素那个还能看出"一本摊开的书，下面有个深色的小尾巴"。看不出 → 回 Step 1 在提示词里把书签再加粗、描边再加粗，重做；看得出 → 把预览图发给用户看一眼再继续。

- [ ] **Step 5: qa，提交**

```powershell
npm run qa
git add build/icon.png resources/icon.png src/main/index.ts
git commit -m "feat(ui): 应用图标换成摊开的书与双色书签"
```

---

### Task 7: 正式打包配置，出安装包，三个探针一起验

**Files:**
- Modify: `electron-builder.yml`（整文件重写）
- Modify: `.pm-wiki/log.md`

- [ ] **Step 1: `electron-builder.yml` 整文件替换为**

```yaml
# 配置依据与逐项理由见 docs/prototype/bet5-packaging/spec.md §2、§5
appId: com.bilingual-reader
productName: 双语对照阅读器
directories:
  buildResources: build

# 白名单：只放运行要的东西。electron-builder 不读 .gitignore，
# 照默认规则会把仓库里的文档、测试和 spikes/ 下的版权样本一起打进包。
# 生产依赖的 node_modules 由 electron-builder 自动带上。
files:
  - out/**
  - package.json

win:
  executableName: bilingual-reader
  icon: build/icon.png
  target:
    - nsis

nsis:
  artifactName: ${productName}-${version}-setup.${ext}
  oneClick: true
  perMachine: false
  installerLanguages:
    - zh_CN
  language: '2052'
  shortcutName: ${productName}
  uninstallDisplayName: ${productName}
  createDesktopShortcut: always
  deleteAppDataOnUninstall: false

npmRebuild: false
```

（模板里的 `asarUnpack`、`mac`、`dmg`、`linux`、`appImage` 段全部删掉：首版没有 `resources/` 要解开，也不出其他平台的包。）

- [ ] **Step 2: 打安装包**

```powershell
Get-Process electron -ErrorAction SilentlyContinue | ForEach-Object { "开发版在跑：PID $($_.Id)" }
$env:ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/'
npm run build:win
"build exit: $LASTEXITCODE"
Get-ChildItem dist -File | ForEach-Object { "$($_.Name)  $([math]::Round($_.Length / 1MB, 1)) MB" }
```

预期：退出码 0；`dist\` 里有 `双语对照阅读器-1.0.0-setup.exe`。体积记 log。

- [ ] **Step 3: 核对包内容**

```powershell
npm run verify:package
"exit: $LASTEXITCODE"
```

预期：`verify:package ok`，退出码 0；包内（node_modules 除外）只有 `/out`、`/out/main/index.js`、`/out/preload/index.js`、`/out/renderer/**`、`/package.json`。若 `out/` 里出现 `resources` 或 `chunks` 之类的是正常的——那是 electron-vite 处理 `icon.png?asset` 的产物，记 log 即可。

- [ ] **Step 4: exe 里的图标各尺寸都在**

```powershell
Add-Type -AssemblyName System.Drawing
$exe = (Get-ChildItem dist\win-unpacked -Filter *.exe | Select-Object -First 1).FullName
foreach ($s in 16, 32, 48, 256) {
  $i = [System.Drawing.Icon]::new($exe, $s, $s)
  "exe 图标请求 $s → 实际 $($i.Width)x$($i.Height)"
  $i.Dispose()
}
```

预期：四行都是请求多少、实际多少（说明 ICO 里有这四个尺寸）。

- [ ] **Step 5: 探针——数据目录 + 单实例**

```powershell
$before = Get-Date
$p1 = Start-Process -FilePath $exe -PassThru
Start-Sleep -Seconds 10
$p2 = Start-Process -FilePath $exe -PassThru
Start-Sleep -Seconds 5
"第二个实例已退出: $($p2.HasExited)"
"主窗口数: $(@(Get-Process bilingual-reader | Where-Object { $_.MainWindowHandle -ne 0 }).Count)"
$p1.CloseMainWindow() | Out-Null
if (-not $p1.WaitForExit(8000)) { '8 秒内没退出' }
Start-Sleep -Seconds 2
'--- 新建的数据目录（应为空）'
Get-ChildItem $env:APPDATA -Directory | Where-Object { $_.CreationTime -gt $before } | ForEach-Object { "  $($_.Name)" }
'--- %APPDATA%\bilingual-reader 里这段时间动过的直接子项（应 > 0）'
(Get-ChildItem (Join-Path $env:APPDATA 'bilingual-reader') | Where-Object { $_.LastWriteTime -gt $before }).Count
'--- 不该出现的数据目录'
Test-Path (Join-Path $env:APPDATA '双语对照阅读器')
```

预期：`第二个实例已退出: True`、`主窗口数: 1`、新建目录列表为空、动过的子项数 > 0、最后一行 `False`。
若"动过的子项数"是 0：Chromium 的缓存可能写在更深层，改用 `Get-ChildItem … -Recurse | Where LastWriteTime -gt $before | Measure-Object` 再看一次；仍为 0 且窗口正常打开 → 记 log，交给手工验收第 3、4 条判断。
若出现 `%APPDATA%\双语对照阅读器`：数据目录没钉住，回 Task 2 检查（是否 Task 1 误判成「乙」跳过了）。

- [ ] **Step 6: 清理免安装目录，记 log，提交**

```powershell
Remove-Item -Recurse -Force dist\win-unpacked
git add electron-builder.yml .pm-wiki/log.md
git commit -m "build(bet5): 正式打包配置——白名单入包、一键按用户安装、仅中文"
```

log 条目 `### 2026-11-29 bet⑤ Task 7 打包` 记：退出码、安装包文件名与体积、包内非依赖文件清单、exe 图标尺寸、三个探针的原始输出。

---

### Task 8: 文档同步

**Files:**
- Modify: `README.md`、`docs/prototype/bet1-ugly-version/spec.md`（模块表、目录树）、`docs/pm/specs/2026-11-27-bilingual-reader-design.md` §18、`.pm-wiki/log.md`

- [ ] **Step 1: README**

- 路线图表里 `| bet⑤ | 打包成 exe 双击即用 | 计划中 |` 的「计划中」改为「已完成（待验收）」。
- 常用命令表：`npm run build:win` 一行的「（尚未验证）」删掉，改成「打包成 Windows 安装包，产物在 `dist\`」；`npm test` 一行的数字改成 qa 输出的实际数；表末加一行 `| npm run verify:package | 打包后核对安装包里没夹带文档、测试和版权样本 |`。
- 「项目结构」目录树里加 `scripts/check-package.mjs`、`scripts/package-rules.mjs`；若做了 Task 2，加 `src/main/appPaths.ts`。
- 「项目结构」之后新增一节「打包与安装」：安装包怎么打（命令、首次需联网下载工具及镜像环境变量）、装在哪（`%LOCALAPPDATA%\Programs\bilingual-reader`）、数据在哪（`%APPDATA%\bilingual-reader`，开发版与安装版共用）、卸载保留数据。

- [ ] **Step 2: 全局契约与设计文档**

- `docs/prototype/bet1-ugly-version/spec.md` 模块表最后一行「打包 exe」的 bet⑤ 列填 `✅`；目录树 `src/main/` 下加 `appPaths.ts`（若做了 Task 2），`scripts/` 下加两个脚本；README 里引用的全局契约条号若受影响一并核对。
- `docs/pm/specs/2026-11-27-bilingual-reader-design.md` §18：`- [ ] 中文路径对 electron-builder 的影响 → bet⑤` 改为 `- [x] … → bet⑤ 实测：<Task 1 的结论一句话>`。

- [ ] **Step 3: log 记 bet⑤ 执行总结，qa，提交**

```powershell
npm run qa
git add README.md docs/prototype/bet1-ugly-version/spec.md docs/pm/specs/2026-11-27-bilingual-reader-design.md .pm-wiki/log.md
git commit -m "docs(bet5): README 打包说明、全局契约与设计文档同步"
```

---

### 手工验收（用户）

开始前：关掉开发模式的程序（主进程有改动）；`dist\双语对照阅读器-1.0.0-setup.exe` 已由 Task 7 生成。

1. 双击安装包：全程没有管理员授权弹窗，装完程序自动打开。
2. 桌面图标、任务栏图标、窗口左上角都是新图标（摊开的书 + 双色书签）。
3. 打开后书架、模型设置、阅读进度都在，不用重填密钥，能直接接着读。
4. 设置页「打开数据文件夹」打开的是 `%APPDATA%\bilingual-reader`。
5. 再双击一次桌面图标：不新开窗口，已有的那个被调到前面。
6. （可选）在系统「应用」里卸载，卸载器问是否删除应用数据时选否；卸载后「文档\Bilingual Reader Library」和 `%APPDATA%\bilingual-reader` 都还在。验收完重新双击安装包装回。
