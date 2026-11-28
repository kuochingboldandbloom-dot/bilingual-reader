import { describe, it, expect } from 'vitest'
import { relativeTime } from './relativeTime'

const NOW = Date.UTC(2026, 10, 28, 12) // 2026-11-28 12:00
const MIN = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000

describe('relativeTime', () => {
  it.each([
    [0, '刚刚'],
    [59 * MIN, '59 分钟前'],
    [1 * HOUR, '1 小时前'],
    [23 * HOUR, '23 小时前'],
    [1 * DAY, '昨天'],
    [2 * DAY, '2 天前'],
    [29 * DAY, '29 天前'],
    // 10 月 20 日距 11 月 28 日 39 天，超过 30 天才显示日期
    [NOW - Date.UTC(2026, 9, 20), '10月20日'],
    [NOW - Date.UTC(2025, 4, 1), '2025年5月1日']
  ])('%i 毫秒前 → %s', (ago, text) => {
    expect(relativeTime(NOW - ago, NOW)).toBe(text)
  })
  it('未来时间（时钟不准）当作刚刚', () => {
    expect(relativeTime(NOW + 5 * MIN, NOW)).toBe('刚刚')
  })
})
