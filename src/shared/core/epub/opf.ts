import { XMLParser } from 'fast-xml-parser'
import { appError } from '@shared/errors'
import { joinPath } from './zip'

export interface SpineDoc {
  path: string
}

export interface Opf {
  /** dc:title 压空白后；没有 → '' */
  title: string
  /** 阅读顺序；路径已按 OPF 所在目录拼好 */
  spine: SpineDoc[]
  /** 目录文件（NCX 或 EPUB 3 nav）路径；没有 → null */
  tocPath: string | null
}

const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  trimValues: true,
  isArray: (name) => name === 'item' || name === 'itemref'
})
const text = (b: Uint8Array): string => new TextDecoder('utf-8').decode(b)
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

interface ManifestItem {
  id: string
  href: string
  type: string
  props: string
}

/** 读 OPF：书名、阅读顺序、目录文件。OPF 不存在或 spine 为空 → FILE_UNREADABLE */
export function parseOpf(files: ReadonlyMap<string, Uint8Array>, opfPath: string): Opf {
  const raw = files.get(opfPath)
  if (!raw) throw appError('FILE_UNREADABLE', '不是有效的 EPUB 文件')
  const pkg = rec(rec(xml.parse(text(raw))).package)
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''

  const items = new Map<string, ManifestItem>()
  for (const it of arr(rec(pkg.manifest).item)) {
    const o = rec(it)
    if (typeof o.id !== 'string' || typeof o.href !== 'string') continue
    items.set(o.id, {
      id: o.id,
      href: o.href,
      type: String(o['media-type'] ?? ''),
      props: String(o.properties ?? '')
    })
  }
  const spine = arr(rec(pkg.spine).itemref)
    .map((r) => items.get(String(rec(r).idref)))
    .filter((m): m is ManifestItem => !!m)
    .map((m) => ({ path: joinPath(base, m.href) }))
  if (!spine.length) throw appError('FILE_UNREADABLE', '不是有效的 EPUB 文件')

  const all = [...items.values()]
  const toc =
    all.find((m) => m.type === 'application/x-dtbncx+xml') ??
    all.find((m) => m.props.split(/\s+/).includes('nav'))
  const meta = rec(pkg.metadata)
  const title = squash(String(meta['dc:title'] ?? meta.title ?? ''))
  return { title, spine, tocPath: toc ? joinPath(base, toc.href) : null }
}
