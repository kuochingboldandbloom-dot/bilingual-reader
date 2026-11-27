import type { Result } from '@shared/types'
import { appError, isAppError } from '@shared/errors'

/** 主进程 handler 统一出口：成功 { ok, value }，异常 { ok:false, error }。不在 IPC 边界抛异常。 */
export async function wrap<T>(fn: () => T | Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (e) {
    if (isAppError(e)) return { ok: false, error: e }
    return {
      ok: false,
      error: appError('FILE_UNREADABLE', e instanceof Error ? e.message : String(e))
    }
  }
}
