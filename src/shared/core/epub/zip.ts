import { unzipSync } from 'fflate'
import { XMLParser } from 'fast-xml-parser'
import { appError } from '@shared/errors'

const INVALID = '不是有效的 EPUB 文件'
const text = (b: Uint8Array): string => new TextDecoder('utf-8').decode(b)

/** 解压；目录项（以 / 结尾）不要；不是 zip 抛 FILE_UNREADABLE */
export function unzip(bytes: Uint8Array): Map<string, Uint8Array> {
  let out: Record<string, Uint8Array>
  try {
    out = unzipSync(bytes)
  } catch {
    throw appError('FILE_UNREADABLE', INVALID)
  }
  const map = new Map<string, Uint8Array>()
  for (const [name, data] of Object.entries(out)) if (!name.endsWith('/')) map.set(name, data)
  return map
}

/** container.xml 的 rootfile；没有就退到第一个 .opf；都没有 → 抛 */
export function findOpfPath(files: ReadonlyMap<string, Uint8Array>): string {
  const container = files.get('META-INF/container.xml')
  if (container) {
    const m = text(container).match(/full-path="([^"]+)"/)
    if (m?.[1]) return m[1]
  }
  const fallback = [...files.keys()].find((k) => k.toLowerCase().endsWith('.opf'))
  if (fallback) return fallback
  throw appError('FILE_UNREADABLE', INVALID)
}

const isFont = (uri: string): boolean => /\.(ttf|otf|woff2?)$/i.test(uri) || /(^|\/)fonts?\//i.test(uri)

/** encryption.xml 里只要有字体以外的资源就是 DRM；没有该文件 = 不是 DRM */
export function hasDrm(files: ReadonlyMap<string, Uint8Array>): boolean {
  const enc = files.get('META-INF/encryption.xml')
  if (!enc) return false
  const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', trimValues: true })
  const uris: string[] = []
  const collect = (v: unknown): void => {
    if (Array.isArray(v)) {
      v.forEach(collect)
      return
    }
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>
      if (typeof o.URI === 'string') uris.push(o.URI)
      Object.values(o).forEach(collect)
    }
  }
  collect(xml.parse(text(enc)))
  return uris.some((u) => !isFont(u))
}

/** 把 href 接到 base 后面：解百分号编码、消掉 ../；入参都不含 # */
export function joinPath(base: string, href: string): string {
  return (base + href)
    .split('/')
    .map((seg) => decodeURIComponent(seg))
    .reduce<string[]>((acc, seg) => {
      if (seg === '..') acc.pop()
      else if (seg !== '.' && seg !== '') acc.push(seg)
      return acc
    }, [])
    .join('/')
}
