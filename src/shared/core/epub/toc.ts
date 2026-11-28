import { XMLParser } from 'fast-xml-parser'
import { parse, type HTMLElement, type Node } from 'node-html-parser'
import { joinPath } from './zip'

/** 目录叶子：label = 章标题；src = 路径[#fragment]，路径已按目录文件所在目录拼好 */
export interface TocLeaf {
  label: string
  src: string
}

const text = (b: Uint8Array): string => new TextDecoder('utf-8').decode(b)
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const baseOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '')
const joinSrc = (base: string, src: string): string => {
  const hash = src.indexOf('#')
  const path = hash >= 0 ? src.slice(0, hash) : src
  return hash >= 0 ? `${joinPath(base, path)}${src.slice(hash)}` : joinPath(base, path)
}
const isEl = (n: Node): n is HTMLElement => n.nodeType === 1
const tagOf = (n: Node): string => (isEl(n) ? n.tagName.toLowerCase() : '')

const ncxXml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  trimValues: true,
  isArray: (name) => name === 'navPoint'
})

/** EPUB 2 的 NCX：递归 navPoint，没有子 navPoint 的才是叶子 */
export function parseNcx(files: ReadonlyMap<string, Uint8Array>, ncxPath: string): TocLeaf[] {
  const raw = files.get(ncxPath)
  if (!raw) return []
  const base = baseOf(ncxPath)
  const out: TocLeaf[] = []
  const walk = (points: unknown[]): void => {
    for (const p of points) {
      const o = rec(p)
      const kids = arr(o.navPoint)
      if (kids.length) {
        walk(kids)
        continue
      }
      const label = squash(String(rec(o.navLabel).text ?? ''))
      const src = String(rec(o.content).src ?? '')
      if (label && src) out.push({ label, src: joinSrc(base, src) })
    }
  }
  walk(arr(rec(rec(rec(ncxXml.parse(text(raw))).ncx).navMap).navPoint))
  return out
}

/** EPUB 3 的 nav 文档：nav[epub:type~=toc] 里递归 ol > li，没有子 ol 的 li 才是叶子 */
export function parseNav(files: ReadonlyMap<string, Uint8Array>, navPath: string): TocLeaf[] {
  const raw = files.get(navPath)
  if (!raw) return []
  const root = parse(text(raw), { comment: false })
  const isToc = (n: HTMLElement): boolean =>
    (n.getAttribute('epub:type') ?? '').split(/\s+/).includes('toc') ||
    /epub:type\s*=\s*"[^"]*\btoc\b/.test(n.rawAttrs)
  const navEl = root.querySelectorAll('nav').find(isToc) ?? root.querySelector('nav')
  const top = navEl?.querySelector('ol')
  if (!top) return []
  const base = baseOf(navPath)
  const out: TocLeaf[] = []
  const walk = (ol: HTMLElement): void => {
    for (const li of ol.childNodes) {
      if (tagOf(li) !== 'li') continue
      const childOl = li.childNodes.find((c) => tagOf(c) === 'ol')
      if (childOl && isEl(childOl)) {
        walk(childOl)
        continue
      }
      const a = li.childNodes.find((c) => tagOf(c) === 'a')
      if (!a || !isEl(a)) continue
      const label = squash(a.text)
      const href = a.getAttribute('href') ?? ''
      if (label && href) out.push({ label, src: joinSrc(base, href) })
    }
  }
  walk(top)
  return out
}
