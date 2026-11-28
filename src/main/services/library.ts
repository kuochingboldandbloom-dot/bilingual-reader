import { copyFile, mkdir, readFile, unlink } from 'node:fs/promises'
import { basename, extname, join, resolve } from 'node:path'
import { appError } from '@shared/errors'

/** 书库文件夹名（在系统"文档"文件夹下） */
export const LIBRARY_DIR_NAME = 'Bilingual Reader Library'

/** node:fs/promises 里本模块用到的四个方法；测试注入内存实现 */
export interface LibraryFs {
  mkdir: (p: string, options: { recursive: true }) => Promise<unknown>
  copyFile: (src: string, dest: string) => Promise<void>
  readFile: (p: string) => Promise<Uint8Array>
  unlink: (p: string) => Promise<void>
}

export interface Library {
  dir: string
  /**
   * 确保书库文件夹存在，算出 src 在书库里的目标路径。
   * 书库里已有同名文件：内容相同 → reused（不复制）；内容不同 → 试 "名字 (2).ext"、"(3)"……
   */
  planTarget(srcPath: string): Promise<{ destPath: string; reused: boolean }>
  /** 复制；失败时清掉写了一半的文件再抛 FILE_UNREADABLE */
  copy(srcPath: string, destPath: string): Promise<void>
}

const nodeFs: LibraryFs = { mkdir, copyFile, readFile, unlink }

/** 第 k 个候选名：k=1 是原名，之后是 "名字 (k).ext" */
const candidate = (dir: string, srcPath: string, k: number): string => {
  const ext = extname(srcPath)
  const base = basename(srcPath, ext)
  return join(dir, k === 1 ? `${base}${ext}` : `${base} (${k})${ext}`)
}

/** Windows 路径不分大小写；统一分隔符后再比 */
const samePath = (a: string, b: string): boolean =>
  resolve(a).toLowerCase() === resolve(b).toLowerCase()

export function createLibrary(deps: { documentsDir: string; fs?: LibraryFs }): Library {
  const fs = deps.fs ?? nodeFs
  const dir = join(deps.documentsDir, LIBRARY_DIR_NAME)

  async function planTarget(srcPath: string): Promise<{ destPath: string; reused: boolean }> {
    await fs.mkdir(dir, { recursive: true })
    for (let k = 1; ; k++) {
      const dest = candidate(dir, srcPath, k)
      if (samePath(dest, srcPath)) return { destPath: dest, reused: true }
      const existing = await fs.readFile(dest).catch(() => null)
      if (!existing) return { destPath: dest, reused: false }
      const src = await fs.readFile(srcPath)
      if (Buffer.from(existing).equals(Buffer.from(src))) return { destPath: dest, reused: true }
    }
  }

  async function copy(srcPath: string, destPath: string): Promise<void> {
    try {
      await fs.copyFile(srcPath, destPath)
    } catch (e) {
      try {
        await fs.unlink(destPath)
      } catch {
        // 什么都没写出来，无需清理
      }
      throw appError(
        'FILE_UNREADABLE',
        `复制到书库失败：${e instanceof Error ? e.message : String(e)}`
      )
    }
  }

  return { dir, planTarget, copy }
}
