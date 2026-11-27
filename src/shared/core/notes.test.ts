import { describe, it, expect } from 'vitest'
import { filterNewNotes } from './notes'

describe('filterNewNotes', () => {
  it('首次出现的术语保留并记入 seen；大小写不敏感', () => {
    const seen = new Set<string>()
    expect(filterNewNotes(seen, [{ term: 'the Widow', note: '道格拉斯寡妇' }])).toEqual([
      { term: 'the Widow', note: '道格拉斯寡妇' }
    ])
    expect(filterNewNotes(seen, [{ term: 'The widow', note: '重复' }])).toEqual([])
    expect([...seen]).toEqual(['the widow'])
  })
  it('空术语丢弃；同一段内重复只留第一条', () => {
    const seen = new Set<string>()
    const r = filterNewNotes(seen, [
      { term: '  ', note: '空' },
      { term: 'Pap', note: '爸爸' },
      { term: 'pap', note: '重复' }
    ])
    expect(r).toEqual([{ term: 'Pap', note: '爸爸' }])
  })
  it('不改输入数组', () => {
    const notes = [{ term: 'A', note: 'a' }]
    filterNewNotes(new Set(), notes)
    expect(notes).toHaveLength(1)
  })
})
