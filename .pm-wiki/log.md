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
