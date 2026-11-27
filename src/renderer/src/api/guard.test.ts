import { describe, it, expect } from 'vitest'
import { unwrap } from './guard'

describe('unwrap', () => {
  it('ok 时返回 value', async () => {
    expect(await unwrap(Promise.resolve({ ok: true as const, value: 42 }))).toBe(42)
  })
  it('ok:false 时抛出 AppError 本身', async () => {
    const error = { code: 'CONFIG' as const, message: 'bad', retryable: false }
    await expect(unwrap(Promise.resolve({ ok: false as const, error }))).rejects.toEqual(error)
  })
})
