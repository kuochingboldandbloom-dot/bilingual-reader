import { describe, it, expect } from 'vitest'
import { IPC } from './ipc-contract'

describe('IPC 通道常量', () => {
  it('通道名互不重复且带领域前缀', () => {
    const values = Object.values(IPC)
    expect(new Set(values).size).toBe(values.length)
    for (const v of values) expect(v).toMatch(/^[a-z]+:[A-Za-z]+$/)
  })
})
