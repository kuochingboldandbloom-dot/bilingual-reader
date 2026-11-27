import type { AppError, ErrorCode } from './types'

const RETRYABLE: ReadonlySet<ErrorCode> = new Set(['RATE_LIMIT', 'SERVER', 'NETWORK'])

/** 错误工厂：retryable 由错误码推导，不在各处手写 */
export function appError(code: ErrorCode, message: string, status?: number): AppError {
  return {
    code,
    message,
    retryable: RETRYABLE.has(code),
    ...(status !== undefined ? { status } : {})
  }
}

export function isAppError(e: unknown): e is AppError {
  if (typeof e !== 'object' || e === null) return false
  const c = e as AppError
  return (
    typeof c.code === 'string' && typeof c.message === 'string' && typeof c.retryable === 'boolean'
  )
}
