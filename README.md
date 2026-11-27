# bilingual-reader

双语对照阅读器（Windows 桌面端）：左侧英文原文、右侧中文译文，段落级对齐；译文由用户自配的大模型生成，并标注俚语、典故、时代与地域背景等语境注释。

## 当前阶段

- [x] 需求探索与设计：`docs/pm/specs/2026-11-27-bilingual-reader-design.md`（含 Shape Up 校准：预算、核心与砍单、spike、切片、熔断、成功标准）
- [x] PRD：`docs/pm/prds/2026-11-27-bilingual-reader-prd.md`（v1.1：移出技术细节、补成功标准）
- [x] 阅读页静态 mockup 过目（`docs/mockups/`，已按反馈去段号、加三套色卡组）
- [ ] spike R1–R3（EPUB 切分 / LLM 输出稳定性 / 并发与耗时）
- [ ] 技术规格 / 实施计划（pm-writing-plans）
- [ ] bet① 丑版本 → ② 流水线 → ③ 设置 → ④ EPUB → ⑤ 打包

## 已确认的关键决策

| 决策 | 选择 |
|------|------|
| 技术栈 | Electron + Vue 3 + TypeScript（electron-vite 6） |
| 段落对齐 | 成对行式布局 |
| 翻译触发 | 打开章节自动逐段翻译（默认并发 2） |
| 书籍格式 | EPUB / TXT / Markdown，用户自行导入 |
| 模型接入 | OpenAI 兼容接口，baseUrl / model / apiKey 可配 |
| 视觉方向 | 「纸上书房」；颜色走色卡组（12 个角色变量 × 3 套，浅/深各一） |
| 首版预算 | 20 个晚间，按 5 个 bet 推进，熔断点在第 3 / 8 / 14 晚 |

## 指导技能

- PRD 流程：`pm-brainstorming` → `write-prd`（已安装于本地技能目录）
- 开发指导：`electron-vue-desktop-dev`（含架构、UI、LLM 接入、测试、打包五份参考）
