import { describe, it, expect } from 'vitest'
import { decodeBuffer } from './encoding'

describe('decodeBuffer', () => {
  it('合法 UTF-8 按 UTF-8 解码', () => {
    expect(decodeBuffer(new TextEncoder().encode('héllo 中文'))).toBe('héllo 中文')
  })
  it('非法 UTF-8 回退到 GB18030', () => {
    // "中文" 的 GB18030 编码是 D6 D0 CE C4，不是合法 UTF-8
    expect(decodeBuffer(new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]))).toBe('中文')
  })
})
