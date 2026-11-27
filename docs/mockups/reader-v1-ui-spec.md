# 阅读页 UI Spec v1

**Aesthetic Direction**：纸上书房——暖纸底、发丝分隔线、页边段落编号、注释做成页边批注。
**Design Tone**：克制、编辑气质（editorial），服务于长时间阅读，不做装饰。
**Key Differentiator**：段落对「行」——左侧原文、右侧译文天然对齐，当前段落整行微底色；注释以铜棕色〔n〕标记 + 虚线下方批注区，一眼可辨"这里有个梗"。

对应 mockup：`reader-v1.html`（可直接浏览器打开，含浅/深主题、字号调节、目录折叠）；截图 `reader-v1-light.png` / `reader-v1-dark.png`。

## Component Hierarchy

```
ReaderPage
├─ Toolbar            书名 · 章节 · 上一章/下一章 · 字号 A−/A+ · 主题 · 更多
├─ Sidebar (Toc)      可折叠目录，当前章高亮
├─ Reader
│  ├─ ColHead         「原文 · English」「译文 · 中文」
│  └─ ParagraphPair × N
│     ├─ Num          页边段号
│     ├─ Orig         原文
│     └─ Trans        译文 + Mark〔n〕 + Notes[] ；状态 idle/loading/ready/error
└─ StatusBar          已译 n/m · 模型 · 缓存命中 · 快捷键 · 完成态
```

## Visual System

### Typography
- 英文正文：Source Serif 4（回退 Georgia / Noto Serif SC）
- 中文正文：Noto Serif SC（回退 Source Han Serif / Songti / SimSun）
- 界面：IBM Plex Sans（回退 PingFang / Microsoft YaHei）
- 正文默认 17px / 行高 1.75，可调 14–22px；界面 12–14px

### Color Palette（tokens.css 直接复用）
- Background `#f6f1e7` · Surface `#fbf8f1` · Surface-2（当前段/hover）`#efe8da`
- Text `#1f1b16` / `#4a433b` / `#9a8f82`
- Accent 铜棕 `#8b5e34`（注释、当前章、进度点）；Soft `rgba(139,94,52,.12)`
- Rule `#e3d9c8`，Rule-strong `#cfc2ad`（注释虚线、横幅）
- Error `#a0432f` · OK `#4f7a5a`
- 深色：bg `#161418` / surface `#1d1a20` / surface-2 `#26222a`；accent `#d4a670`

### Spatial
- 网格：48px 工具栏 / 32px 状态栏；主区 `40px 段号 | 1fr 原文 | 1fr 译文`，译文列左边线为分隔
- 内容最大宽 1180px 居中；段落对内边距 16/24px；列头 11px 大写字距 0.14em
- 目录 236px，可折叠到 0（过渡 0.2s）

### Motion
- 进入：段落对依次淡入上浮 6px，间隔 60ms（仅首屏，避免每次滚动都动）
- hover / 当前段：背景 0.15s 过渡
- 骨架屏：1.4s 线性流光
- 不做其他动画

## Interaction Patterns

| 状态 | 组件 | 表现 |
|------|------|------|
| loading | Trans | 两行骨架（第二行 62% 宽） |
| error | Trans | 红字「翻译失败（原因）」+ 边框按钮「重试」 |
| ready 无注释 | Trans | 仅译文，无虚线区 |
| ready 有注释 | Trans | 译文中〔n〕上标；下方虚线，`term — 说明` 两列 |
| hover / active | Pair | 整行 surface-2 底色 |
| 配置错误 | Banner | 内容区顶部边框横幅，含「去设置」 |
| disabled | 上一章/下一章 | 透明度 35% |
| focus | 所有按钮 | 2px accent 外框 |

## 评审决策记录（待用户确认后写入 .pm-wiki/decisions/）

- 注释采用「段落下批注」而非脚注 hover：桌面端 hover 不易发现，且批注可容纳 40 字说明。
- 段号放页边而非行内：降低视觉噪音，同时保留"第几段"的定位能力。
- 状态栏保留快捷键提示：新手项目，降低学习成本。
