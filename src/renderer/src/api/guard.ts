import type { Result } from '@shared/types'

/** 拆主进程的结果包：成功给 value，失败把 AppError 抛出去，调用方只 catch 一种形状 */
export async function unwrap<T>(p: Promise<Result<T>>): Promise<T> {
  const r = await p
  if (r.ok) return r.value
  throw r.error
}
