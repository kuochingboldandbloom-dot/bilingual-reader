import { describe, it, expect } from 'vitest'
import { parseTranslation } from './parseTranslation'

describe('parseTranslation', () => {
  it('严格 JSON 直接解析，notes 保留', () => {
    const r = parseTranslation('{"translation":"你好","notes":[{"term":"hi","note":"问候"}]}')
    expect(r).toEqual({ translation: '你好', notes: [{ term: 'hi', note: '问候' }], strict: true })
  })

  it('剥掉 ```json 围栏后能解析，标记为非严格', () => {
    const r = parseTranslation('```json\n{"translation":"你好","notes":[]}\n```')
    expect(r.translation).toBe('你好')
    expect(r.strict).toBe(false)
  })

  it('前后有多余文字时抽取第一个 JSON 对象', () => {
    const r = parseTranslation('好的，译文如下：{"translation":"你好","notes":[]} 希望有帮助')
    expect(r.translation).toBe('你好')
    expect(r.strict).toBe(false)
  })

  it('完全不是 JSON 时整段作为译文、无注释', () => {
    expect(parseTranslation('这不是 JSON')).toEqual({
      translation: '这不是 JSON',
      notes: [],
      strict: false
    })
  })

  it('丢弃缺字段或超量的 notes', () => {
    const raw = JSON.stringify({
      translation: 'x',
      notes: [
        { term: 'a', note: '1' },
        { term: '', note: '2' },
        { term: 'c', note: '3' },
        { term: 'd', note: '4' }
      ]
    })
    expect(parseTranslation(raw).notes).toEqual([
      { term: 'a', note: '1' },
      { term: 'c', note: '3' }
    ])
  })
})
