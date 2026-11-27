/** 先按 UTF-8 严格解码，失败回退 GB18030。TextDecoder 在 Node 与浏览器都是内置，不引入依赖。 */
export function decodeBuffer(buf: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf)
  } catch {
    return new TextDecoder('gb18030').decode(buf)
  }
}
