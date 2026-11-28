import { describe, it, expect } from 'vitest'
import { bookIdOf } from './bookId'

describe('bookIdOf', () => {
  it('同一路径稳定，不同路径不同，是 16 位十六进制', () => {
    expect(bookIdOf('C:/books/a.txt')).toBe(bookIdOf('C:/books/a.txt'))
    expect(bookIdOf('C:/books/a.txt')).not.toBe(bookIdOf('C:/books/b.txt'))
    expect(bookIdOf('C:/books/a.txt')).toMatch(/^[0-9a-f]{16}$/)
  })
})
