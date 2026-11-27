import { describe, it, expect } from 'vitest'
import { PROMPT_VERSION, SYSTEM_PROMPT, buildUserPrompt } from './index'

describe('prompts', () => {
  it('系统提示词是 spike 定稿的 v2，包含读者画像与 2 条上限', () => {
    expect(PROMPT_VERSION).toBe(3)
    expect(SYSTEM_PROMPT).toContain('已通过英语六级')
    expect(SYSTEM_PROMPT).toContain('每段最多 2 条')
    expect(SYSTEM_PROMPT).toContain('"translation"')
  })

  it('有上一段时带上下文行，没有时不带', () => {
    const base = { bookTitle: 'Book', chapterTitle: 'Chapter 1', text: 'Hello world.' }
    const withCtx = buildUserPrompt({ ...base, prevTail: 'previous end.' })
    const noCtx = buildUserPrompt({ ...base, prevTail: '' })
    expect(withCtx).toContain('书名：Book')
    expect(withCtx).toContain('章节：Chapter 1')
    expect(withCtx).toContain('…previous end.')
    expect(withCtx).toContain('待译段落：\nHello world.')
    expect(noCtx).not.toContain('上一段结尾')
  })
})
