import { describe, it, expect, beforeEach } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { cacheKey, createTranslationCache } from './translationCache'

const base = { bookTitle: 'Book', chapterTitle: 'Ch1', prevTail: '', text: 'Hello.' }

let dir: string
let file: string
/** 直接往磁盘写一个缓存文件（模拟上次运行留下的） */
const seedFile = (content: string): void => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content, 'utf8')
}
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'br-cache-'))
  file = join(dir, 'cache', 'translations.json')
})

describe('cacheKey', () => {
  it('相同输入 → 相同钥匙', () => {
    expect(cacheKey(base, 'm')).toBe(cacheKey({ ...base }, 'm'))
  })
  it('模型、原文、上段结尾任一变化 → 钥匙不同', () => {
    const k = cacheKey(base, 'm')
    expect(cacheKey(base, 'm2')).not.toBe(k)
    expect(cacheKey({ ...base, text: 'Hi.' }, 'm')).not.toBe(k)
    expect(cacheKey({ ...base, prevTail: '...end' }, 'm')).not.toBe(k)
  })
})

describe('createTranslationCache', () => {
  const entry = { translation: '你好。', notes: [], model: 'm', promptVersion: 3 }

  it('未命中返回 undefined；set 后命中；flush 才写文件', () => {
    const c = createTranslationCache(file)
    expect(c.get('k')).toBeUndefined()
    expect(existsSync(file)).toBe(false)
    c.set('k', entry)
    expect(existsSync(file)).toBe(false)
    expect(c.get('k')).toEqual(entry)
    c.flush()
    expect(existsSync(file)).toBe(true)
    const onDisk = JSON.parse(readFileSync(file, 'utf8'))
    expect(onDisk.version).toBe(1)
    expect(onDisk.entries.k.translation).toBe('你好。')
    expect(c.stats().count).toBe(1)
  })

  it('重启后从磁盘读回', () => {
    const c = createTranslationCache(file)
    c.set('k', entry)
    c.flush()
    expect(createTranslationCache(file).get('k')).toEqual(entry)
  })

  it('文件损坏 → 空缓存，不抛错', () => {
    seedFile('{broken')
    const c = createTranslationCache(file)
    expect(c.stats().count).toBe(0)
    c.set('k', entry)
    c.flush()
    expect(createTranslationCache(file).get('k')).toEqual(entry)
  })

  it('条目形状不对 → 视为未命中', () => {
    seedFile(JSON.stringify({ version: 1, entries: { bad: { translation: 1 } } }))
    expect(createTranslationCache(file).get('bad')).toBeUndefined()
  })

  it('没有改动时 flush 不创建文件', () => {
    createTranslationCache(file).flush()
    expect(existsSync(file)).toBe(false)
  })

  it('clear 清空并落盘；bytes 反映文件大小', () => {
    const c = createTranslationCache(file)
    c.set('k', entry)
    expect(c.stats().count).toBe(1)
    expect(c.stats().bytes).toBeGreaterThan(20)
    c.clear()
    expect(c.get('k')).toBeUndefined()
    expect(c.stats()).toEqual({ count: 0, bytes: '{"version":1,"entries":{}}'.length })
  })
})
