const MIN = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000

/** 书架上的"上次阅读"：最近的给相对时间，久远的给日期 */
export function relativeTime(ts: number, now: number): string {
  const diff = Math.max(0, now - ts)
  if (diff < MIN) return '刚刚'
  if (diff < HOUR) return `${Math.floor(diff / MIN)} 分钟前`
  if (diff < DAY) return `${Math.floor(diff / HOUR)} 小时前`
  if (diff < 2 * DAY) return '昨天'
  if (diff < 30 * DAY) return `${Math.floor(diff / DAY)} 天前`
  const d = new Date(ts)
  const md = `${d.getMonth() + 1}月${d.getDate()}日`
  return d.getFullYear() === new Date(now).getFullYear() ? md : `${d.getFullYear()}年${md}`
}
