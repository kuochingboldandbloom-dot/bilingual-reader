# 决策：IPC 边界用结果包，不抛异常

日期：2026-11-27　状态：已采纳　影响：所有 `ipcMain.handle` 与 `renderer/api`

## 背景

bet① 技术规格最初约定主进程 handler 抛 `AppError`，渲染层还原。写实施计划时核对 Electron 行为：`ipcRenderer.invoke` 对主进程 handler 抛出的错误**只转发 `message`**（并加 `Error invoking remote method 'x':` 前缀），`code`、`retryable` 等自定义字段会丢失。按原约定实现，渲染层将无法区分"配置错误要停队列"和"网络错误可重试"。

## 决策

所有 handler 统一返回 `Result<T> = { ok: true; value } | { ok: false; error: AppError }`。

- 主进程：`main/ipc/wrap.ts` 的 `wrap(fn)` 捕获异常转结果包；业务服务内部照常 `throw appError(...)`。
- 渲染层：`renderer/api/guard.ts` 的 `unwrap(result)` 把 `ok:false` 再抛成 `AppError`，store 只 catch 一种形状。
- `retryable` 由 `shared/errors.ts` 的 `appError()` 按错误码推导，不在各处手写。

## 后果

- 多一层包装，但错误分级在 IPC 两端一致，不会出现"主进程知道是 401、渲染层只看到一串文字"。
- preload 的类型 `AppApi` 直接以 `Result<T>` 表达，`index.d.ts` 即契约文档。
- bet② 加缓存命中标记（`cached: boolean`）时直接扩展 `value`，不改包的形状。
