import type { Note } from '../types'

export interface ParsedTranslation {
  translation: string
  notes: Note[]
  /** true 表示第一次 JSON.parse 就成功 */
  strict: boolean
}

export const MAX_NOTES_PER_PARAGRAPH = 2

/** 依次尝试：直接解析 → 剥 ``` 围栏 → 抽取第一个 {...}；都失败则整段当译文 */
export function parseTranslation(raw: string): ParsedTranslation {
  const candidates = [
    raw,
    raw.replace(/^```(?:json)?\s*|\s*```$/g, ''),
    raw.match(/\{[\s\S]*\}/)?.[0] ?? ''
  ]
  for (let i = 0; i < candidates.length; i++) {
    try {
      const o = JSON.parse(candidates[i]) as { translation?: unknown; notes?: unknown }
      if (typeof o.translation !== 'string' || !o.translation.trim()) continue
      const notes: Note[] = Array.isArray(o.notes)
        ? o.notes
            .filter((n): n is { term: string; note: string } => {
              const c = n as { term?: unknown; note?: unknown }
              return typeof c?.term === 'string' && typeof c.note === 'string' && !!c.term.trim()
            })
            .map((n) => ({ term: n.term.trim(), note: n.note.trim() }))
            .slice(0, MAX_NOTES_PER_PARAGRAPH)
        : []
      return { translation: o.translation.trim(), notes, strict: i === 0 }
    } catch {
      /* 试下一种 */
    }
  }
  return { translation: raw.trim(), notes: [], strict: false }
}
