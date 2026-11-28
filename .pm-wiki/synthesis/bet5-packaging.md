# bet⑤「打包成安装包」经验沉淀

日期：2026-11-29

## 一句话
8 个 Task 做了 7 个、代码没返工，但**计划里的两条"常识"都被实测推翻**（中文路径不能打包；数据目录会跟着产品名变），真正咬人的是文档里不会写的那一条（两个镜像变量各管一半）。收尾时又顺手挖出一个从 bet① 背到现在的假数字：2371 条 lint 警告里 2345 条是行尾噪音。

## 做对了什么
- **动手之前先探针，让实测推翻推断**。Task 1 不写代码，先拿脚手架配置原样打一次包：中文路径退出码 0 → PRD 里"打包前移至纯英文路径"不成立；免安装版跑 10 秒 `%APPDATA%` 新建目录 0 个 → 数据目录不随产品名变，Task 2（钉死 userData）整条跳过。两条都是我原先按文档规则推断"需要"的，实测都是"不需要"。
  - 教训：凡是对工具行为的假设（"X 会不会导致 Y"），计划里先安排一个最小探针，再决定要不要为它写代码。探针成本几分钟，为一个不存在的约束写代码的成本是几小时加后续维护。
- **翻源码而不是搜博客**。写计划前翻了 `app-builder-lib` 26.18 源码，确认了四件事：按用户安装目录用的是包名不是产品名；PNG ≥ 256 会自动转 ICO 但同目录有 `.ico` 时 ICO 优先；`files` 不读 `.gitignore`；两个镜像变量各管一半。四件事后来全部命中——模板遗留的 `build/icon.ico` 不删就换不掉图标，`files` 不写白名单就会把仓库全带上。
- **实现和测试打架时，先问谁的意图对**。Task 4 六条测试红了一条，判定"测试意图对、实现错"，改实现不动断言。
- **用户选了我劝退的方向，就把那个方向做到能用**。图标丙在小尺寸下先天吃亏，不争辩，重出透明底、按 16 / 32 / 48 / 256 做了深浅两种底的小尺寸预览再提交，让用户拿着预览图拍板而不是听我描述。
- **数字不对劲就停**。合并后 lint 警告 2371 → 2511，代码一行没变，这本身就是异常信号；顺着查出从 bet① 背到现在的行尾问题。

## 计划没覆盖、做了才知道的事
1. **两个镜像变量，缺一不可**。只配 `ELECTRON_BUILDER_BINARIES_MIRROR`（管 NSIS / 7zip 等工具包），不配 `ELECTRON_MIRROR`（管 Electron 本体和 `SHASUMS256.txt`），现象是：`downloaded label=electron progress=100%` 之后静默挂 10 分钟，报 `Timeout awaiting 'request' for 600000ms`。逐个测 URL 发现 GitHub 时通时断（同一晚 1 秒通与 21 秒连不上都出现过），打包进程挂着一条到 185.199.108.133:443 的连接不返回。
   - 修法：两个变量写进项目根 `.npmrc`（`electron_mirror`、`electron_builder_binaries_mirror`），克隆下来直接能打，不用每次手敲环境变量。`DEBUG=electron-builder` 在 `npm run build:unpack *> log` 下没打出调试行，排查要靠单独测下载库（`@electron/get`）而不是开 debug。
2. **`verify:package` 依赖 `dist\win-unpacked`**。Task 7 验完把免安装目录删了，验收阶段复跑脚本就以 ENOENT 退出码 1。这是设计（没东西可核对就不许通过），但要知道：**核对前得先 `build:unpack`**（工具链有缓存后 20 秒）。README「打包与安装」一节已按这个顺序写。
3. **exe 里的图标要按尺寸抠出来看图**。`new Icon(exe, size)` 不认 exe，要用 `[System.Drawing.Icon]::ExtractIcon`；Electron 默认图标也是 16–256 六档，光看"六档都在"不能证明换成功了，必须把 256 那档存图核对。
4. **行尾是仓库级的债**（见下节）。`.gitattributes` 应该在 bet① 脚手架当天就加。

## 顺手确认的底层事实
- **lint 警告的真实值是 26，不是 2371**。本机 `core.autocrlf=true`、仓库无 `.gitattributes`，git 每次重写文件（checkout / merge / 脚手架落盘）都把它变成 CRLF，prettier 按 `endOfLine: lf` 一行报一条。工作区 174 个文本文件里 85 个 CRLF、89 个 LF 混着，所以警告数随"最近哪些文件被 git 碰过"浮动。
  - 加 `* text=auto eol=lf`（`*.cmd text eol=crlf`，cmd.exe 对 LF 批处理在中文代码页下有坑；二进制标 binary），84 个文件按字节转 LF，`git add --renormalize .` 暂存 0 个文件——仓库里存的本来就是 LF，只是工作区一直在骗人。
  - **这修正了 bet④b 沉淀里的一条归因**："警告从 3526 涨到 3790 是新写的长行没折行"——大部分其实是行尾；当时 `eslint --fix` 碰巧把这些文件写回 LF 才降下来的。以后看到 prettier/prettier 一行一条、数量接近文件行数，先查行尾。
  - 剩下 26 条是 14 个文件（`modelList`、`SettingsPanel.test`、`opf.test`、`parseEpub.fixtures.test` 等）里真实的格式问题，都是 bet③ / bet④ 时期的旧文件，bet⑤ 没碰。留给下一轮对新改文件 `eslint --fix` 时一起清。
- 数据目录实测不随 `productName` 变：开发版与安装版共用 `%APPDATA%\bilingual-reader`。安装位置 `%LOCALAPPDATA%\Programs\bilingual-reader`（按用户、不要管理员权限）。
- 中文 + 空格路径能打包，产物 115.5 MB（≤ 150 MB 达标），`app.asar` 627 项 5.5 MB。

## 还欠的债
- 安装包没签名，首次运行会有 SmartScreen 提示（README 已写"更多信息 → 仍要运行"）。自用够用；要给别人装再考虑签名证书（一年几百到上千）。
- 没做自动更新（`latest.yml` 是 builder 顺手生成的，没接 `electron-updater`）。自用一版的话手动覆盖安装即可。
- 26 条真实 lint 警告未清（都是旧文件）。
- `verify:package` 只核对 asar 清单，不核对安装包 exe 本身；exe 内图标那一步仍是手工探针。自用够了，不往上加。
- README 里的测试数（298）仍是手改的数字，bet④b 沉淀就提过，这轮又改了一次。下次可以让 qa 顺手校验，或者干脆不写具体数字。
