import { describe, it, expect, vi } from 'vitest'
import { join } from 'node:path'
import { LIBRARY_DIR_NAME, createLibrary, type LibraryFs } from './library'

const DOCS = 'C:/Users/me/Documents'
// 书库路径一律用 join 拼：Windows 上 join 产出反斜杠，手写正斜杠会对不上
const DIR = join(DOCS, LIBRARY_DIR_NAME)
const inLib = (name: string): string => join(DIR, name)
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s)

/** 内存文件系统：files 是"磁盘"；unlink 换成间谍，用来断言失败时清了残留 */
function fakeFs(
  initial: Record<string, Uint8Array>,
  copyFile?: LibraryFs['copyFile']
): { files: Map<string, Uint8Array>; fs: LibraryFs; unlink: ReturnType<typeof vi.fn> } {
  const files = new Map(Object.entries(initial))
  const unlink = vi.fn(async (p: string) => {
    files.delete(p)
  })
  return {
    files,
    unlink,
    fs: {
      mkdir: async () => {},
      copyFile:
        copyFile ??
        (async (s, d) => {
          const b = files.get(s)
          if (!b) throw new Error('ENOENT')
          files.set(d, b)
        }),
      readFile: async (p) => {
        const b = files.get(p)
        if (!b) throw new Error('ENOENT')
        return b
      },
      unlink
    }
  }
}

describe('library', () => {
  it('书库在文档文件夹下的 Bilingual Reader Library', () => {
    const { fs } = fakeFs({})
    expect(createLibrary({ documentsDir: DOCS, fs }).dir).toBe(DIR)
  })

  it('书库里没有同名文件：目标就是原名；复制后源文件不动', async () => {
    const { files, fs } = fakeFs({ 'D:/src/a.txt': bytes('hello') })
    const lib = createLibrary({ documentsDir: DOCS, fs })
    expect(await lib.planTarget('D:/src/a.txt')).toEqual({
      destPath: `${inLib('a.txt')}`,
      reused: false
    })
    await lib.copy('D:/src/a.txt', `${inLib('a.txt')}`)
    expect(files.get(`${inLib('a.txt')}`)).toEqual(bytes('hello'))
    expect(files.get('D:/src/a.txt')).toEqual(bytes('hello'))
  })

  it('同名且内容相同：直接复用，不复制', async () => {
    const { files, fs } = fakeFs({
      'D:/src/a.txt': bytes('same'),
      [`${inLib('a.txt')}`]: bytes('same')
    })
    const lib = createLibrary({ documentsDir: DOCS, fs })
    expect(await lib.planTarget('D:/src/a.txt')).toEqual({
      destPath: `${inLib('a.txt')}`,
      reused: true
    })
    expect(files.size).toBe(2)
  })

  it('同名但内容不同：依次试 (2)、(3)', async () => {
    const { fs } = fakeFs({
      'D:/src/a.txt': bytes('new'),
      [`${inLib('a.txt')}`]: bytes('old1'),
      [`${inLib('a (2).txt')}`]: bytes('old2')
    })
    const lib = createLibrary({ documentsDir: DOCS, fs })
    expect((await lib.planTarget('D:/src/a.txt')).destPath).toBe(`${inLib('a (3).txt')}`)
  })

  it('用户选的就是书库里的文件：原样复用', async () => {
    const { fs } = fakeFs({ [`${inLib('a.txt')}`]: bytes('x') })
    const lib = createLibrary({ documentsDir: DOCS, fs })
    expect(await lib.planTarget(`${inLib('a.txt')}`)).toEqual({
      destPath: `${inLib('a.txt')}`,
      reused: true
    })
  })

  it('复制失败：清掉写了一半的文件，抛 FILE_UNREADABLE', async () => {
    const { files, unlink, fs } = fakeFs({ 'D:/src/a.txt': bytes('hello') }, async () => {
      throw new Error('ENOSPC: disk full')
    })
    const lib = createLibrary({ documentsDir: DOCS, fs })
    await expect(lib.copy('D:/src/a.txt', `${inLib('a.txt')}`)).rejects.toMatchObject({
      code: 'FILE_UNREADABLE',
      message: '复制到书库失败：ENOSPC: disk full'
    })
    expect(unlink).toHaveBeenCalledWith(`${inLib('a.txt')}`)
    expect(files.size).toBe(1)
  })
})
