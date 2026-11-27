import { describe, it, expect } from 'vitest'
import { wrap } from './wrap'
import { appError } from '@shared/errors'

describe('wrap', () => {
  it('成功返回 ok 与 value（同步与异步）', async () => {
    expect(await wrap(() => 1)).toEqual({ ok: true, value: 1 })
    expect(await wrap(async () => 'x')).toEqual({ ok: true, value: 'x' })
  })
  it('AppError 原样放进 error', async () => {
    const e = appError('FILE_EMPTY', 'empty')
    expect(
      await wrap(() => {
        throw e
      })
    ).toEqual({ ok: false, error: e })
  })
  it('普通异常转成 FILE_UNREADABLE', async () => {
    const r = await wrap(() => {
      throw new Error('boom')
    })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.error.code).toBe('FILE_UNREADABLE')
  })
})
