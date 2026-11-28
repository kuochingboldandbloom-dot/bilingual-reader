# bet④a「EPUB 解析」决策记录

日期：2026-11-28

- **自写解析器**（R1 结论）：`fflate + fast-xml-parser + node-html-parser`，不用 EPUB 整合库。库面向浏览器渲染，拿不到"段落级章节"，R1 的 5 个坑用库也得自己处理。
- **章节由目录驱动，不按 spine 文件切**：一章常横跨多个文件。
- **目录叶子定位不到就丢弃**，宁缺毋滥；全部定位不到才走退路（标题 → 单章）。
- **前言合成第 0 章并标 `kind: 'front'`，打开书跳过它**：版权页 / 献词不值得花翻译费，但献词有人想读，所以留着而不丢弃。
- **目录页与 0 段章直接丢弃**，不进目录，章节数不虚高。
- **DRM 判定 = encryption.xml 里有字体以外的资源**：只加密字体的 EPUB 很常见，不是 DRM。
- **三本样本 EPUB 从 `spikes/fixtures`（gitignore）复制到 `tests/fixtures/epub/` 纳入仓库**：公版书、730 KB，换机器 `npm test` 也能跑真书。
  - **2026-11-28 更正并推翻**：核对 OPF 元数据，三本是商业出版版本（The Floating Press / RosettaBooks「Copyright © 2002」/ Holt, Rinehart and Winston），不是公版电子文本，"公版书"是未经核实的假设。用户决定**不入库**：`tests/fixtures/epub/` 加 gitignore，从本地分支历史移除（提交未推送），集成测试在样本缺失时跳过。教训：把文件纳入仓库前先看它的版权 / 来源元数据，不凭印象写"公版"。
- **补 EPUB 3 `nav` 目录**：R1 样本全是 EPUB 2，正式实现不能只认 NCX。
- 范围切分：bet④ 拆成 ④a EPUB（本记录）与 ④b 书架 + 进度记忆，各自独立分支、独立验收。
