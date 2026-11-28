// 仅供测试：现场打包最小 EPUB，不依赖外部文件
import { strToU8, zipSync } from 'fflate'

export interface EpubFile {
  path: string
  text: string | Uint8Array
}

export function buildEpub(files: EpubFile[]): Uint8Array {
  const rec: Record<string, Uint8Array> = {}
  for (const f of files) rec[f.path] = typeof f.text === 'string' ? strToU8(f.text) : f.text
  return zipSync(rec)
}

export const containerXml = (opfPath = 'OEBPS/content.opf'): string =>
  `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="${opfPath}" media-type="application/oebps-package+xml"/></rootfiles></container>`

export const xhtml = (body: string): string =>
  `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>${body}</body></html>`

export interface OpfDoc {
  id: string
  href: string
  /** ncx → media-type 为 NCX；nav → properties="nav"；都不写 = 普通正文 */
  role?: 'ncx' | 'nav'
}

export const opf = (opts: { title?: string; docs: OpfDoc[] }): string => {
  const items = opts.docs
    .map((d) => {
      const type = d.role === 'ncx' ? 'application/x-dtbncx+xml' : 'application/xhtml+xml'
      const props = d.role === 'nav' ? ' properties="nav"' : ''
      return `<item id="${d.id}" href="${d.href}" media-type="${type}"${props}/>`
    })
    .join('')
  const refs = opts.docs
    .filter((d) => d.role !== 'ncx')
    .map((d) => `<itemref idref="${d.id}"/>`)
    .join('')
  const title = opts.title === undefined ? '' : `<dc:title>${opts.title}</dc:title>`
  return `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="u"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">${title}<dc:identifier id="u">x</dc:identifier></metadata><manifest>${items}</manifest><spine>${refs}</spine></package>`
}

export interface NcxPoint {
  label: string
  src: string
  children?: NcxPoint[]
}

export const ncx = (points: NcxPoint[]): string => {
  const walk = (p: NcxPoint, i: number): string => {
    const kids = (p.children ?? []).map((c, j) => walk(c, i * 10 + j + 1)).join('')
    return `<navPoint id="n${i}" playOrder="${i}"><navLabel><text>${p.label}</text></navLabel><content src="${p.src}"/>${kids}</navPoint>`
  }
  return `<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><navMap>${points
    .map((p, i) => walk(p, i + 1))
    .join('')}</navMap></ncx>`
}

/** EPUB 3 的 nav 文档（本身就是 XHTML）。children 只支持一层，够测"有子项的不是叶子" */
export const nav = (items: { label: string; href: string; children?: { label: string; href: string }[] }[]): string =>
  xhtml(
    `<nav epub:type="toc" xmlns:epub="http://www.idpf.org/2007/ops"><h1>Contents</h1><ol>${items
      .map(
        (it) =>
          `<li><a href="${it.href}">${it.label}</a>${
            it.children?.length
              ? `<ol>${it.children.map((c) => `<li><a href="${c.href}">${c.label}</a></li>`).join('')}</ol>`
              : ''
          }</li>`
      )
      .join('')}</ol></nav>`
  )

export const encryption = (uris: string[]): string =>
  `<?xml version="1.0"?><encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData xmlns="http://www.w3.org/2001/04/xmlenc#">${uris
    .map((u) => `<enc:CipherData><enc:CipherReference URI="${u}"/></enc:CipherData>`)
    .join('')}<enc:EncryptionProperties><enc:EncryptionProperty Name="FontObfuscation">IDPF</enc:EncryptionProperty></enc:EncryptionProperties></enc:EncryptedData></encryption>`
