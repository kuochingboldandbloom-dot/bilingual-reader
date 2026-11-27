# 决策：bet① 用顺序队列（并发 1），bet② 再升并发与缓存

日期：2026-11-27　状态：已采纳　影响：`renderer/stores/useReaderStore.ts`

## 背景

spike R3 实测并发 8 零限流，技术上 bet① 就可以上并发。但 bet① 的完成定义是"用一本真实 TXT 读一章"，先走通最小链路更重要。

## 决策

- bet①：`translateAll(start)` 顺序遍历 `[start..末, 0..start-1]`，`await` 逐段；用 `runToken` 让切章后的旧队列自行退出。
- store 的 state 形状（`translations / states / errors / banner`）与错误分级（`retryable=false` 停队列）按并发场景设计，bet② 只替换 `translateAll` 的内部实现（并发池 + 缓存查询），组件与测试不变。
- 并发数、缓存键（含 `promptVersion`）、429 重试在 bet② 接入；`llmClient` 的重试逻辑 bet① 已有，不重复写。

## 验收基线

72 段章节顺序翻译约 15–25 秒（p50 ≈ 0.2 秒/段），bet① 可接受；bet② 目标 ≤ 31 秒/200 段（并发 4）。
