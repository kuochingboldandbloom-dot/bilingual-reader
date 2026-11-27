import { describe, it, expect } from 'vitest'
import { appError, isAppError } from './errors'

describe('appError', () => {
  it('网络类错误可重试，其余不可重试', () => {
    expect(appError('RATE_LIMIT', 'x').retryable).toBe(true)
    expect(appError('SERVER', 'x').retryable).toBe(true)
    expect(appError('NETWORK', 'x').retryable).toBe(true)
    expect(appError('CONFIG', 'x').retryable).toBe(false)
    expect(appError('FILE_EMPTY', 'x').retryable).toBe(false)
  })
  it('保留 status 并可被 isAppError 识别', () => {
    const e = appError('CONFIG', 'bad key', 401)
    expect(e.status).toBe(401)
    expect(isAppError(e)).toBe(true)
    expect(isAppError(new Error('x'))).toBe(false)
    expect(isAppError(null)).toBe(false)
  })
})
