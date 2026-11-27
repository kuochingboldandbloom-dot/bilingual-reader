import type { Note } from '../types'

/**
 * 书内注释去重（FR-16）：术语不区分大小写，只显示第一次出现的那条。
 * 调用方必须按阅读顺序（章 → 段）喂入，结果才与请求返回顺序无关。
 */
export function filterNewNotes(seen: Set<string>, notes: Note[]): Note[] {
  const kept: Note[] = []
  for (const n of notes) {
    const key = n.term.trim().toLowerCase()
    if (!key || seen.has(key)) continue
    seen.add(key)
    kept.push(n)
  }
  return kept
}
