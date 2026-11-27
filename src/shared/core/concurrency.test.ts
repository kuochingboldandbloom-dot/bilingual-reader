import { describe, it, expect } from 'vitest'
import { clampConcurrency } from './concurrency'

describe('clampConcurrency', () => {
  it('范围内的整数原样返回', () => {
    expect(clampConcurrency(1)).toBe(1)
    expect(clampConcurrency(4)).toBe(4)
    expect(clampConcurrency(8)).toBe(8)
  })
  it('越界夹到边界，小数取整', () => {
    expect(clampConcurrency(0)).toBe(1)
    expect(clampConcurrency(32)).toBe(8)
    expect(clampConcurrency(2.9)).toBe(2)
  })
  it('非法值回默认 4', () => {
    expect(clampConcurrency(undefined)).toBe(4)
    expect(clampConcurrency(NaN)).toBe(4)
    expect(clampConcurrency('x' as unknown as number)).toBe(4)
  })
})
