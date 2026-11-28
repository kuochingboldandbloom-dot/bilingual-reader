import { createHash } from 'node:crypto'

/** 书的 id = 文件路径 sha256 前 16 位。bookService 与书架记录共用：同一本书同一个 id */
export function bookIdOf(filePath: string): string {
  return createHash('sha256').update(filePath).digest('hex').slice(0, 16)
}
