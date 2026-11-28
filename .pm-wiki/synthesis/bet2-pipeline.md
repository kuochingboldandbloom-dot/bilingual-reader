# bet② 流水线：经验沉淀

日期：2026-11-28

## 原型就绪度
- 可日常使用（TXT/MD + 缓存 + 并发）。离"生产"还差：设置页（bet③）、打包（bet⑤）。缓存文件无上限、无管理界面，暂由用户手删。
- 真实链路实测：第一章 8 段并发跑 1.3 秒，二次打开 8/8 命中、1 毫秒。

## 做对的事
- 先改契约（Task 1）再动实现，`TranslateResult.cached` / `SettingsStatus.concurrency` 让后面三层（主进程、API 封装、store）各自编译通过即对齐，没有来回改。
- "顺序相关"的逻辑不放在并发路径上：去重按阅读顺序在渲染时算，而不是按到达顺序。
- 非 await 的多 worker 要有"善后"：CONFIG 错误让 runToken 失效后，仍处于 loading 的段必须显式收回 idle，否则界面永远转圈。这种问题测试能抓到（断言 states[1] === 'idle'）。

## 踩过的坑
- 改契约后，旧测试文件的类型错误会让 typecheck 红。对策：把"让旧测试类型对齐"的最小改动提前到改契约的那个 Task 里，保证每次提交都能过 qa。
- 测试断言也会写错：两处失败都是断言不符合需求逻辑（去重后应为空；换书后新译文立即填入）。先对照需求确认实现没错，再改断言——不要反过来迁就断言改实现。
- Windows + `core.autocrlf=true`：工作区是 CRLF，prettier 报两千多条 `Delete ␍` 警告。只是警告不阻断，但会淹没真正的 error；看 lint 输出时先 grep " error "。

## 验证结果
- 合并后 master：typecheck + lint（0 error）+ lint:arch + 99 测试全绿；fast-forward，无冲突。
