import { describe, it, expect } from 'vitest'
import { topVisible } from './readingPosition'

describe('topVisible', () => {
  it('返回第一个还没完全滚出顶部的段', () => {
    expect(topVisible([-120, -60, 40, 200])).toBe(2)
  })
  it('第一段只露出一点也算它在顶部', () => {
    expect(topVisible([5, 180, 360])).toBe(0)
  })
  it('底边正好贴着顶部 = 已经滚出去', () => {
    expect(topVisible([0, 160])).toBe(1)
  })
  it('都滚出去了（底部回弹区）→ 最后一段', () => {
    expect(topVisible([-300, -140])).toBe(1)
  })
  it('空 → 0', () => {
    expect(topVisible([])).toBe(0)
  })
})
