# bet④a「EPUB 解析」实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use pm-executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让阅读器直接打开 `.epub`，按目录切成与 TXT/MD 同形的章节段落，DRM 与损坏文件给可读原因。

**Architecture:** 纯函数解析器 `shared/core/epub/`（zip → opf → toc → html → parseEpub 编排），输出 `Chapter[]`；`bookService` 按扩展名分派；渲染层只加"打开书跳过前言"与目录栏前言样式。

**Tech Stack:** TypeScript、Vitest、`fflate ^0.8`、`fast-xml-parser ^5`、`node-html-parser ^9`；PowerShell 7（Bash 禁用）。

**Input Spec:** `docs/prototype/bet4a-epub/spec.md`

**约定：** 每个 Task 结束跑 `npm run qa` 全绿再提交；提交信息 `<type>(<scope>): 中文描述`。实现与计划有偏差时以仓库为准，并记进 `.pm-wiki/log.md`。测试里的 EPUB 一律用 `buildEpub` 现场打包。

---

### Task 0: 依赖、样本

> 执行后更正（2026-11-28）：Step 2 / 3 作废。三本样本经核对是商业出版版本，不是公版书，**不纳入仓库**；`tests/fixtures/epub/` 已加 gitignore，样本从 `spikes/fixtures` 本机复制即可，缺失时 Task 7 的集成测试自动跳过。

**Files:**
- Modify: `package.json`、`package-lock.json`
- Create: `tests/fixtures/epub/huckfinn.epub`、`lighthouse.epub`、`oldman.epub`（从 `spikes/fixtures` 复制）

- [ ] **Step 1: 安装运行时依赖（与 spike 同主版本）**

```powershell
npm install fflate@^0.8.3 fast-xml-parser@^5.12.1 node-html-parser@^9.0.7
npm ls fflate fast-xml-parser node-html-parser
```
预期：三个包各有版本号，无 `ERR`。

- [ ] **Step 2: 复制三本公版书进仓库**

```powershell
New-Item -ItemType Directory -Force tests\fixtures\epub | Out-Null
Copy-Item spikes\fixtures\huckfinn.epub, spikes\fixtures\lighthouse.epub, spikes\fixtures\oldman.epub tests\fixtures\epub\
Get-ChildItem tests\fixtures\epub
```
预期：三个文件，约 364K / 260K / 107K。

- [ ] **Step 3: 提交**

```powershell
git add package.json package-lock.json tests/fixtures/epub
git commit -m "chore(deps): fflate / fast-xml-parser / node-html-parser；纳入三本 EPUB 测试样本"
```

---

### Task 1: 类型——`ChapterKind`

**Files:**
- Modify: `src/shared/types.ts`（`ChapterMeta` 第 21 行、`Chapter` 第 42 行）

纯类型改动没有运行时红灯可看（vitest 不做类型检查），所以这个任务不写测试：它的验证就是 `npm run typecheck` 通过，以及 Task 8 / 9 的测试真的用到了 `kind`。

- [ ] **Step 1: 改类型**

```ts
// types.ts：BookFormat 之后加
/** body = 正文章；front = EPUB 首章之前的版权页 / 献词合成的那一章。TXT/MD 不填 = body */
export type ChapterKind = 'body' | 'front'

// ChapterMeta 加一个字段
export interface ChapterMeta {
  index: number
  title: string
  paragraphCount: number
  kind?: ChapterKind
}

// Chapter 加一个字段
export interface Chapter {
  index: number
  title: string
  paragraphs: Paragraph[]
  kind?: ChapterKind
}
```

- [ ] **Step 2: typecheck 通过 + 提交**

```powershell
npm run typecheck   # 通过
git add src/shared/types.ts
git commit -m "feat(shared): ChapterKind（EPUB 前言章标记）"
```

---

### Task 2: 测试夹具 + `zip.ts`

**Files:**
- Create: `src/shared/core/epub/buildEpubForTest.ts`（仅供测试）
- Create: `src/shared/core/epub/zip.ts`
- Test: `src/shared/core/epub/zip.test.ts`

- [ ] **Step 1: 写测试夹具（后面所有 EPUB 测试共用）**

```ts
// buildEpubForTest.ts —— 仅供测试：现场打包最小 EPUB，不依赖外部文件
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
  /** ncx → media-type 为 NCX；nav → properties="nav"；都写 = 普通正文 */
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
```

- [ ] **Step 2: 写失败测试**

```ts
import { describe, it, expect } from 'vitest'
import { unzip, findOpfPath, hasDrm, joinPath } from './zip'
import { buildEpub, containerXml, encryption } from './buildEpubForTest'

const enc = (s: string): Uint8Array => new TextEncoder().encode(s)

describe('zip', () => {
  it('unzip：路径 → 字节，目录项不要；非 zip 抛 FILE_UNREADABLE', () => {
    const files = unzip(buildEpub([{ path: 'a/', text: '' }, { path: 'a/b.txt', text: 'hi' }, { path: 'mimetype', text: 'x' }]))
    expect(new TextDecoder().decode(files.get('a/b.txt'))).toBe('hi')
    expect(files.size).toBe(2)
    expect(() => unzip(enc('not a zip at all'))).toThrow(
      expect.objectContaining({ code: 'FILE_UNREADABLE', message: '不是有效的 EPUB 文件' })
    )
  })

  it('findOpfPath：取 container.xml 的 rootfile；都没有 → 抛', () => {
    const files = unzip(buildEpub([{ path: 'META-INF/container.xml', text: containerXml('PKG/book.opf') }]))
    expect(findOpfPath(files)).toBe('PKG/book.opf')
    expect(findOpfPath(new Map([['x/book.opf', enc('<package/>')]]))).toBe('x/book.opf')
    expect(() => findOpfPath(new Map())).toThrow(expect.objectContaining({ code: 'FILE_UNREADABLE' }))
  })

  it('hasDrm：只加密字体不算 DRM；加密了正文就算', () => {
    const mk = (uris: string[]) =>
      unzip(buildEpub([{ path: 'META-INF/encryption.xml', text: encryption(uris) }]))
    expect(hasDrm(mk(['OEBPS/Fonts/a.otf', 'Fonts/b.ttf', 'OEBPS/font.woff2']))).toBe(false)
    expect(hasDrm(mk(['OEBPS/Fonts/a.otf', 'OEBPS/Text/ch1.xhtml']))).toBe(true)
    expect(hasDrm(new Map())).toBe(false)
  })

  it('joinPath：处理 ../ 与 %20', () => {
    expect(joinPath('OEBPS/', 'Text/ch1.xhtml')).toBe('OEBPS/Text/ch1.xhtml')
    expect(joinPath('OEBPS/', '../Text/ch1.xhtml')).toBe('Text/ch1.xhtml')
    expect(joinPath('OEBPS/', 'Text/a%20b.xhtml')).toBe('OEBPS/Text/a b.xhtml')
    expect(joinPath('', 'x.opf')).toBe('x.opf')
  })
})
```

- [ ] **Step 3: 确认失败**

```powershell
npx vitest run src/shared/core/epub/zip.test.ts
```
预期：FAIL，`Failed to resolve import "./zip"`。

- [ ] **Step 4: 最小实现**

```ts
// zip.ts
import { unzipSync } from 'fflate'
import { XMLParser } from 'fast-xml-parser'
import { appError } from '@shared/errors'
import type { AppError } from '@shared/types'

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
```

若 `AppError` 类型 import 未使用被 TS6133 拦，删掉那一行。

- [ ] **Step 5: 确认通过 + 提交**

```powershell
npx vitest run src/shared/core/epub/zip.test.ts   # PASS 4
git add src/shared/core/epub
git commit -m "feat(shared): EPUB 解压、OPF 定位、DRM 判定、路径拼接"
```

---

### Task 3: `opf.ts`

**Files:**
- Create: `src/shared/core/epub/opf.ts`
- Test: `src/shared/core/epub/opf.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest'
import { unzip } from './zip'
import { parseOpf } from './opf'
import { buildEpub, containerXml, opf } from './buildEpubForTest'

const filesOf = (opfXml: string, opfPath = 'OEBPS/content.opf') =>
  unzip(
    buildEpub([
      { path: 'META-INF/container.xml', text: containerXml(opfPath) },
      { path: opfPath, text: opfXml }
    ])
  )

describe('parseOpf', () => {
  it('书名压空白；spine 按 itemref 顺序；itemref 指向不存在的 item 跳过；NCX 路径按 OPF 目录拼', () => {
    const xml = opf({
      title: 'My  Book ',
      docs: [
        { id: 'ncx', href: 'toc.ncx', role: 'ncx' },
        { id: 'c1', href: 'Text/c1.xhtml' },
        { id: 'c2', href: 'Text/c2.xhtml' }
      ]
    }).replace('<spine>', '<spine><itemref idref="ghost"/>')
    expect(parseOpf(filesOf(xml), 'OEBPS/content.opf')).toEqual({
      title: 'My Book',
      spine: [{ path: 'OEBPS/Text/c1.xhtml' }, { path: 'OEBPS/Text/c2.xhtml' }],
      tocPath: 'OEBPS/toc.ncx'
    })
  })

  it('EPUB 3：没有 NCX 时取 properties="nav" 的文档当目录；两者都没有 → null', () => {
    const withNav = filesOf(
      opf({ docs: [{ id: 'nav', href: 'nav.xhtml', role: 'nav' }, { id: 'c1', href: 'c1.xhtml' }] }),
      'PKG/book.opf'
    )
    expect(parseOpf(withNav, 'PKG/book.opf')).toEqual({
      title: '',
      spine: [{ path: 'PKG/c1.xhtml' }],
      tocPath: 'PKG/nav.xhtml'
    })
    expect(parseOpf(filesOf(opf({ docs: [{ id: 'c1', href: 'c1.xhtml' }] })), 'OEBPS/content.opf').tocPath).toBeNull()
  })

  it('spine 为空 / 没有 OPF 文件 → FILE_UNREADABLE', () => {
    expect(() => parseOpf(filesOf(opf({ docs: [{ id: 'ncx', href: 't.ncx', role: 'ncx' }] })), 'OEBPS/content.opf')).toThrow(
      expect.objectContaining({ code: 'FILE_UNREADABLE' })
    )
    expect(() => parseOpf(new Map(), 'OEBPS/content.opf')).toThrow(
      expect.objectContaining({ code: 'FILE_UNREADABLE', message: '不是有效的 EPUB 文件' })
    )
  })
})
```

- [ ] **Step 2: 确认失败**

```powershell
npx vitest run src/shared/core/epub/opf.test.ts
```
预期：FAIL，`Failed to resolve import "./opf"`。

- [ ] **Step 3: 最小实现**

```ts
// opf.ts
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
  isArray: ['item', 'itemref']
})
const text = (b: Uint8Array): string => new TextDecoder('utf-8').decode(b)
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

interface ManifestItem {
  id: string
  href: string
  type: string
  props: string
}

export function parseOpf(files: ReadonlyMap<string, Uint8Array>, opfPath: string): Opf {
  const raw = files.get(opfPath)
  if (!raw) throw appError('FILE_UNREADABLE', '不是有效的 EPUB 文件')
  const pkg = rec(rec(xml.parse(text(raw))).package)
  const base = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/') + 1) : ''

  const items = new Map<string, ManifestItem>()
  for (const it of arr(rec(pkg.manifest).item)) {
    const o = rec(it)
    if (typeof o.id !== 'string' || typeof o.href !== 'string') continue
    items.set(o.id, { id: o.id, href: o.href, type: String(o['media-type'] ?? ''), props: String(o.properties ?? '') })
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
```

- [ ] **Step 4: 确认通过 + 提交**

```powershell
npx vitest run src/shared/core/epub/opf.test.ts   # PASS 3
git add src/shared/core/epub/opf.ts src/shared/core/epub/opf.test.ts
git commit -m "feat(shared): EPUB OPF 解析（书名 / 阅读顺序 / 目录文件）"
```

---

### Task 4: `toc.ts`（NCX 与 EPUB 3 nav）

**Files:**
- Create: `src/shared/core/epub/toc.ts`
- Test: `src/shared/core/epub/toc.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest'
import { unzip } from './zip'
import { parseNcx, parseNav } from './toc'
import { buildEpub, nav, ncx } from './buildEpubForTest'

const filesOf = (path: string, content: string) => unzip(buildEpub([{ path, text: content }]))

describe('toc', () => {
  it('parseNcx：只取没有子 navPoint 的叶子；路径按 NCX 目录拼；空 label / src 丢弃；文件不存在 → []', () => {
    const files = filesOf(
      'OEBPS/toc.ncx',
      ncx([
        {
          label: 'Part I',
          src: 'part1.xhtml',
          children: [
            { label: 'Chapter 1', src: 'Text/c1.xhtml#c1' },
            { label: 'Chapter 2', src: 'Text/c2.xhtml' }
          ]
        },
        { label: 'Chapter 3', src: 'Text/c3.xhtml' },
        { label: '  ', src: 'Text/c4.xhtml' }
      ])
    )
    expect(parseNcx(files, 'OEBPS/toc.ncx')).toEqual([
      { label: 'Chapter 1', src: 'OEBPS/Text/c1.xhtml#c1' },
      { label: 'Chapter 2', src: 'OEBPS/Text/c2.xhtml' },
      { label: 'Chapter 3', src: 'OEBPS/Text/c3.xhtml' }
    ])
    expect(parseNcx(files, 'OEBPS/none.ncx')).toEqual([])
  })

  it('parseNav：取 epub:type="toc" 的 nav；有子 ol 的 li 不是叶子', () => {
    const files = filesOf(
      'OEBPS/nav.xhtml',
      nav([
        { label: 'Front', href: 'front.xhtml' },
        {
          label: 'Part I',
          href: 'part1.xhtml',
          children: [
            { label: 'Chapter 1', href: 'Text/c1.xhtml#c1' },
            { label: 'Chapter 2', href: 'Text/c2.xhtml' }
          ]
        }
      ])
    )
    expect(parseNav(files, 'OEBPS/nav.xhtml')).toEqual([
      { label: 'Front', src: 'OEBPS/front.xhtml' },
      { label: 'Chapter 1', src: 'OEBPS/Text/c1.xhtml#c1' },
      { label: 'Chapter 2', src: 'OEBPS/Text/c2.xhtml' }
    ])
  })
})
```

- [ ] **Step 2: 确认失败**

```powershell
npx vitest run src/shared/core/epub/toc.test.ts
```
预期：FAIL，`Failed to resolve import "./toc"`。

- [ ] **Step 3: 最小实现**

```ts
// toc.ts
import { XMLParser } from 'fast-xml-parser'
import { parse, type HTMLElement, type Node } from 'node-html-parser'
```

（`node-html-parser` 的子节点基类若不叫 `Node`，改成它导出的名字，或直接写成 `HTMLElement | TextNode`。）

```ts
import { joinPath } from './zip'

/** 目录叶子：label = 章标题；src = 路径[#fragment]，路径已按目录文件所在目录拼好 */
export interface TocLeaf {
  label: string
  src: string
}

const text = (b: Uint8Array): string => new TextDecoder('utf-8').decode(b)
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const baseOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '')
const joinSrc = (base: string, src: string): string => {
  const hash = src.indexOf('#')
  const path = hash >= 0 ? src.slice(0, hash) : src
  return hash >= 0 ? `${joinPath(base, path)}${src.slice(hash)}` : joinPath(base, path)
}
const isEl = (n: Node): n is HTMLElement => n.nodeType === 1
const tagOf = (n: Node): string => (isEl(n) ? n.tagName.toLowerCase() : '')

const ncxXml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', trimValues: true, isArray: ['navPoint'] })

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
  walk(arr(rec(rec(ncxXml.parse(text(raw))).ncx).navMap).navPoint)
  return out
}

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
```

说明：`getAttribute('epub:type')` 能否取到带冒号的属性名不确定，所以再用原始属性串 `rawAttrs` 兜底匹配一次；都不中就退到第一个 `nav`。

- [ ] **Step 4: 确认通过 + 提交**

```powershell
npx vitest run src/shared/core/epub/toc.test.ts   # PASS 2
git add src/shared/core/epub/toc.ts src/shared/core/epub/toc.test.ts
git commit -m "feat(shared): EPUB 目录叶子（NCX 与 EPUB 3 nav）"
```

---

### Task 5: `html.ts`

**Files:**
- Create: `src/shared/core/epub/html.ts`
- Test: `src/shared/core/epub/html.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest'
import { docToBlocks } from './html'
import { xhtml } from './buildEpubForTest'

describe('docToBlocks', () => {
  it('p / 标题 / 块级各一块；script、style、nav 不要；空白压成一个空格', () => {
    const blocks = docToBlocks(
      xhtml(
        '<h1 id="c1">Chapter   1</h1><p>A   one.</p><script>bad()</script><style>.x{}</style><nav><p>skip me</p></nav><blockquote>B.</blockquote>'
      )
    )
    expect(blocks).toEqual([
      { tag: 'h1', text: 'Chapter 1', ids: ['c1'] },
      { tag: 'p', text: 'A one.', ids: [] },
      { tag: 'blockquote', text: 'B.', ids: [] }
    ])
  })

  it('p 里的 <br> 切成多块；块收集自己和子孙的 id', () => {
    expect(docToBlocks(xhtml('<p id="a">line one<br/>line two<br>line three</p><div><span id="s">Deep <b>text</b></span></div>'))).toEqual([
      { tag: 'p', text: 'line one', ids: [] },
      { tag: 'p', text: 'line two', ids: [] },
      { tag: 'p', text: 'line three', ids: [] },
      { tag: 'div', text: 'Deep text', ids: ['s'] }
    ])
  })

  it('容器有块级子元素就递归、直接文本单独一块；li 里有块就展开；实体解码', () => {
    const html = xhtml(
      '<section>lead text<div><p>One &amp; two</p></div></section><ul><li><p>Item</p></li><li>Plain item</li></ul>'
    )
    expect(docToBlocks(html).map((b) => [b.tag, b.text])).toEqual([
      ['div', 'lead text'],
      ['p', 'One & two'],
      ['p', 'Item'],
      ['div', 'Plain item']
    ])
  })
})
```

- [ ] **Step 2: 确认失败**

```powershell
npx vitest run src/shared/core/epub/html.test.ts
```
预期：FAIL，`Failed to resolve import "./html"`。

- [ ] **Step 3: 最小实现**

```ts
// html.ts
import { parse, type HTMLElement, type Node } from 'node-html-parser'

/** 正文块：tag 只区分标题（h1–h6）与其他；ids 是自己和子孙的 id，给目录 fragment 定位 */
export interface Block {
  tag: string
  text: string
  ids: string[]
}

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const BLOCK = new Set(['p', 'blockquote', 'pre', 'dd', 'dt', 'td', 'th', 'figcaption'])
const CONTAINERS = new Set([
  'div',
  'section',
  'article',
  'aside',
  'body',
  'main',
  'header',
  'footer',
  'li',
  'blockquote',
  'td',
  'dd',
  'dt'
])

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()
const isEl = (n: Node): n is HTMLElement => n.nodeType === 1
const tagOf = (n: Node): string => (isEl(n) ? n.tagName.toLowerCase() : '')
const isBlockish = (n: Node): boolean => {
  const t = tagOf(n)
  return BLOCK.has(t) || CONTAINERS.has(t) || t === 'br'
}

export function docToBlocks(html: string): Block[] {
  const root = parse(html, { comment: false })
  root.querySelectorAll('script, style, head, nav').forEach((n) => n.remove())
  const blocks: Block[] = []
  const idsOf = (el: HTMLElement): string[] =>
    [el.id, ...el.querySelectorAll('[id]').map((x) => x.getAttribute('id') ?? '')].filter(Boolean)
  const push = (tag: string, raw: string, ids: string[]): void => {
    const t = squash(raw)
    if (t) blocks.push({ tag, text: t, ids })
  }
  const walk = (node: HTMLElement): void => {
    for (const el of node.childNodes) {
      if (!isEl(el)) continue
      const tag = tagOf(el)
      if (HEADINGS.has(tag)) {
        push(tag, el.text, idsOf(el))
        continue
      }
      if (BLOCK.has(tag)) {
        const hasNestedBlock = el.querySelectorAll('*').some((x) => BLOCK.has(tagOf(x)))
        if (tag === 'li' && hasNestedBlock) {
          walk(el)
          continue
        }
        if (el.querySelectorAll('br').length) {
          el.innerHTML
            .split(/<br\s*\/?>/i)
            .forEach((part) => push('p', parse(part).text, []))
        } else push(tag, el.text, idsOf(el))
        continue
      }
      if (CONTAINERS.has(tag)) {
        const hasBlockChild = el.childNodes.some(isBlockish)
        if (!hasBlockChild) {
          push('div', el.text, idsOf(el))
          continue
        }
        if (tag !== 'body') push('div', el.childNodes.filter((c) => !isEl(c)).map((c) => c.text).join(' '), idsOf(el))
        walk(el)
        continue
      }
      walk(el)
    }
  }
  const body = root.querySelector('body')
  walk(body ?? root)
  return blocks
}
```

说明：Task 4 的 `isEl / tagOf` 和这里重复，两处各自保留——`toc.ts` 引 `html.ts` 会让"目录"依赖"正文解析"，不如把两个 5 行的小函数复制一份。

- [ ] **Step 4: 确认通过 + 提交**

```powershell
npx vitest run src/shared/core/epub/html.test.ts   # PASS 3
git add src/shared/core/epub/html.ts src/shared/core/epub/html.test.ts
git commit -m "feat(shared): EPUB XHTML → 正文块"
```

---

### Task 6: `parseEpub.ts`（编排）

**Files:**
- Create: `src/shared/core/epub/parseEpub.ts`
- Test: `src/shared/core/epub/parseEpub.test.ts`

- [ ] **Step 1: 写失败测试**

```ts
import { describe, it, expect } from 'vitest'
import { parseEpub } from './parseEpub'
import { buildEpub, containerXml, encryption, nav, ncx, opf, xhtml, type EpubFile, type NcxPoint, type OpfDoc } from './buildEpubForTest'

/** 组一本 EPUB：docs 按阅读顺序，points 为目录；toc 缺省用 NCX */
function book(opts: {
  title?: string
  docs: Record<string, string>
  points?: NcxPoint[]
  nav?: boolean
  noToc?: boolean
  extra?: EpubFile[]
}): Uint8Array {
  const names = Object.keys(opts.docs)
  const opfDocs: OpfDoc[] = names.map((n, i) => ({ id: `d${i}`, href: n }))
  const files: EpubFile[] = [{ path: 'META-INF/container.xml', text: containerXml() }]
  if (!opts.noToc) {
    if (opts.nav) {
      opfDocs.push({ id: 'nav', href: 'nav.xhtml', role: 'nav' })
      files.push({ path: 'OEBPS/nav.xhtml', text: nav((opts.points ?? []).map((p) => ({ label: p.label, href: p.src }))) })
    } else {
      opfDocs.push({ id: 'ncx', href: 'toc.ncx', role: 'ncx' })
      files.push({ path: 'OEBPS/toc.ncx', text: ncx(opts.points ?? []) })
    }
  }
  files.push({ path: 'OEBPS/content.opf', text: opf({ title: opts.title, docs: opfDocs }) })
  for (const [n, body] of Object.entries(opts.docs)) files.push({ path: `OEBPS/${n}`, text: xhtml(body) })
  return buildEpub([...files, ...(opts.extra ?? [])])
}

const titles = (r: ReturnType<typeof parseEpub>): string[] => r.chapters.map((c) => c.title)

describe('parseEpub', () => {
  it('目录驱动：跨文件、带 fragment；首章之前的内容合成「前言」；索引连续', () => {
    const r = parseEpub(
      book({
        title: 'Huck',
        docs: {
          'titlepage.xhtml': '<p>Copyright 1884.</p><p>For J. W.</p>',
          'ch1.xhtml': '<h1 id="c1">Chapter 1</h1><p>A one.</p><p>A two.</p>',
          'ch2a.xhtml': '<h2 id="c2">Chapter 2</h2><p>B one.</p>',
          'ch2b.xhtml': '<p>B two.</p>'
        },
        points: [
          { label: 'Chapter 1', src: 'ch1.xhtml#c1' },
          { label: 'Chapter 2', src: 'ch2a.xhtml' }
        ]
      })
    )
    expect(r.title).toBe('Huck')
    expect(r.mode).toBe('toc')
    expect(r.chapters.map((c) => [c.index, c.title, c.kind, c.paragraphs.map((p) => p.text)])).toEqual([
      [0, '前言', 'front', ['Copyright 1884.', 'For J. W.']],
      [1, 'Chapter 1', undefined, ['A one.', 'A two.']],
      [2, 'Chapter 2', undefined, ['B one.', 'B two.']]
    ])
  })

  it('EPUB 3 nav 目录同样可用', () => {
    const r = parseEpub(
      book({
        docs: { 'c1.xhtml': '<p>One.</p>', 'c2.xhtml': '<p>Two.</p>' },
        points: [
          { label: 'First', src: 'c1.xhtml' },
          { label: 'Second', src: 'c2.xhtml' }
        ],
        nav: true
      })
    )
    expect(r.mode).toBe('toc')
    expect(titles(r)).toEqual(['First', 'Second'])
  })

  it('目录页过滤：标题是 Contents，或 80% 段落是 "Chapter N"', () => {
    const contents = Array.from({ length: 10 }, (_, i) => `<p>Chapter ${['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][i]}</p>`).join('')
    const r = parseEpub(
      book({
        docs: { 'toc.xhtml': `<p>Contents</p>${contents}`, 'c1.xhtml': '<p>Real.</p>' },
        points: [
          { label: 'Contents', src: 'toc.xhtml' },
          { label: 'Chapter 1', src: 'c1.xhtml' }
        ]
      })
    )
    expect(r.chapters.map((c) => [c.index, c.title])).toEqual([[0, 'Chapter 1']])
  })

  it('0 段的章丢弃；定位不到的叶子丢弃；后面的章重新编号', () => {
    const r = parseEpub(
      book({
        docs: {
          'c1.xhtml': '<p>One.</p>',
          'empty.xhtml': '<h1>Nothing</h1>',
          'c3.xhtml': '<p>Three.</p>'
        },
        points: [
          { label: 'Ch 1', src: 'c1.xhtml' },
          { label: 'Ch 2', src: 'empty.xhtml' },
          { label: 'Ghost', src: 'nowhere.xhtml' },
          { label: 'Ch 3', src: 'c3.xhtml' }
        ]
      })
    )
    expect(r.chapters.map((c) => [c.index, c.title])).toEqual([
      [0, 'Ch 1'],
      [1, 'Ch 3']
    ])
  })

  it('没有目录 → 按 h1–h3 标题切（2–200 个）；标题也没有 → 整本单章，标题 = 书名', () => {
    const byHeadings = parseEpub(
      book({
        title: 'T',
        noToc: true,
        docs: { 'a.xhtml': '<p>intro</p><h1>Alpha</h1><p>a</p><h2>Beta</h2><p>b</p><h4>Deep heading</h4><p>c</p>' }
      })
    )
    expect(byHeadings.mode).toBe('headings')
    // h4 不算切章依据，但它是标题块，同样不进正文
    expect(byHeadings.chapters.map((c) => [c.index, c.title, c.paragraphs.map((p) => p.text)])).toEqual([
      [0, '前言', ['intro']],
      [1, 'Alpha', ['a']],
      [2, 'Beta', ['c']]
    ])
    const single = parseEpub(book({ title: 'T', noToc: true, docs: { 'a.xhtml': '<p>Only text.</p>' } }))
    expect(single.mode).toBe('single')
    expect(single.chapters.map((c) => [c.index, c.title])).toEqual([[0, 'T']])
  })

  it('超过 700 字的块按句切开，拼回去不丢字；每段 ≤ 700', () => {
    const long = Array.from({ length: 120 }, (_, i) => `Sentence number ${i} is here.`).join(' ')
    const r = parseEpub(book({ noToc: true, docs: { 'a.xhtml': `<p>${long}</p>` } }))
    const paras = r.chapters[0]?.paragraphs ?? []
    expect(paras.length).toBeGreaterThan(1)
    expect(paras.map((p) => p.text).join(' ')).toBe(long)
    expect(paras.every((p) => p.text.length <= 700)).toBe(true)
    expect(paras.map((p) => p.index)).toEqual(paras.map((_, i) => i))
  })

  it('前言后面没有正文 → 前言也丢弃，返回空章列表', () => {
    const r = parseEpub(book({ docs: { 'c1.xhtml': '<p>x</p>' }, points: [{ label: 'Contents', src: 'c1.xhtml' }] }))
    expect(r.chapters).toEqual([])
  })

  it('DRM → FILE_UNREADABLE；不是 zip / 坏 OPF → FILE_UNREADABLE；只加密字体正常读', () => {
    const drm = book({ docs: { 'c1.xhtml': '<p>x</p>' }, extra: [{ path: 'META-INF/encryption.xml', text: encryption(['OEBPS/c1.xhtml']) }] })
    expect(() => parseEpub(drm)).toThrow(expect.objectContaining({ code: 'FILE_UNREADABLE', message: '这本 EPUB 带 DRM 加密，无法读取' }))
    expect(() => parseEpub(new Uint8Array([1, 2, 3]))).toThrow(expect.objectContaining({ code: 'FILE_UNREADABLE' }))
    const fontsOnly = book({ title: 'T', docs: { 'c1.xhtml': '<p>x</p>' }, extra: [{ path: 'META-INF/encryption.xml', text: encryption(['OEBPS/Fonts/f.otf']) }] })
    expect(titles(parseEpub(fontsOnly))).toEqual(['T'])
  })
})
```

- [ ] **Step 2: 确认失败**

```powershell
npx vitest run src/shared/core/epub/parseEpub.test.ts
```
预期：FAIL，`Failed to resolve import "./parseEpub"`。

- [ ] **Step 3: 最小实现**

```ts
// parseEpub.ts
import type { Chapter, Paragraph } from '@shared/types'
import { appError } from '@shared/errors'
import { splitLong } from '../splitLong'
import { findOpfPath, hasDrm, unzip } from './zip'
import { parseOpf } from './opf'
import { parseNav, parseNcx, type TocLeaf } from './toc'
import { docToBlocks, type Block } from './html'

export type EpubMode = 'toc' | 'headings' | 'single'

export interface EpubBook {
  title: string
  /** 章节边界是怎么定的 */
  mode: EpubMode
  chapters: Chapter[]
}

const HEADINGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const H1_TO_H3 = new Set(['h1', 'h2', 'h3'])
const CONTENTS_TITLE = /^(contents|table of contents|目录)$/i
const CHAPTER_LINE = /^chapter\s+[ivxlc\d]+$/i
const text = (b: Uint8Array): string => new TextDecoder('utf-8').decode(b)
const numbered = (texts: string[]): Paragraph[] => texts.map((t, index) => ({ index, text: t }))

/** 目录页：标题就是 Contents，或 ≥ 5 段里 ≥ 80% 是 "Chapter N" */
function isContentsPage(title: string, paras: string[]): boolean {
  if (CONTENTS_TITLE.test(title.trim())) return true
  if (paras.length < 5) return false
  const hits = paras.filter((t) => CHAPTER_LINE.test(t)).length
  return hits / paras.length >= 0.8
}

type Mark = { title: string; idx: number }

export function parseEpub(bytes: Uint8Array): EpubBook {
  const files = unzip(bytes)
  if (hasDrm(files)) throw appError('FILE_UNREADABLE', '这本 EPUB 带 DRM 加密，无法读取')
  const pkg = parseOpf(files, findOpfPath(files))

  // 1. 所有 spine 文档的块串成一条序列；锚点：文件路径 / 路径#id → 块下标
  const blocks: (Block & { file: number })[] = []
  const anchors = new Map<string, number>()
  pkg.spine.forEach((doc, fi) => {
    const data = files.get(doc.path)
    if (!data) return
    const start = blocks.length
    const docBlocks = docToBlocks(text(data))
    for (const b of docBlocks) blocks.push({ ...b, file: fi })
    if (docBlocks.length) anchors.set(doc.path, start)
    docBlocks.forEach((b, i) => b.ids.forEach((id) => anchors.set(`${doc.path}#${id}`, start + i)))
  })

  // 2. 目录叶子 → 块下标
  const leaves: TocLeaf[] = pkg.tocPath?.toLowerCase().endsWith('.ncx')
    ? parseNcx(files, pkg.tocPath)
    : pkg.tocPath
      ? parseNav(files, pkg.tocPath)
      : []
  const resolve = (leaf: TocLeaf): number => {
    const hash = leaf.src.indexOf('#')
    const path = hash >= 0 ? leaf.src.slice(0, hash) : leaf.src
    const withId = hash >= 0 ? anchors.get(leaf.src) : undefined
    if (withId !== undefined) return withId
    const docStart = anchors.get(path)
    if (docStart !== undefined) return docStart
    const fi = pkg.spine.findIndex((d) => d.path === path)
    return fi >= 0 ? blocks.findIndex((b) => b.file === fi) : -1
  }
  let mode: EpubMode = 'toc'
  let marks: Mark[] = leaves.map((l) => ({ title: l.label, idx: resolve(l) })).filter((m) => m.idx >= 0)

  // 3. 退路：正文标题 → 整本单章
  if (!marks.length) {
    const headings = blocks.filter((b) => H1_TO_H3.has(b.tag) && b.text.length <= 60)
    if (headings.length >= 2 && headings.length <= 200) {
      marks = headings.map((h) => ({ title: h.text, idx: blocks.indexOf(h) }))
      mode = 'headings'
    } else {
      marks = [{ title: pkg.title || '全文', idx: 0 }]
      mode = 'single'
    }
  }

  // 4. 排序、同一位置的只留第一个
  marks.sort((a, b) => a.idx - b.idx)
  marks = marks.filter((m, i) => i === 0 || m.idx !== marks[i - 1].idx)

  // 5. 切章：首章之前 = 前言；相邻叶子之间 = 一章
  const toParas = (slice: Block[]): string[] =>
    slice.filter((b) => !HEADINGS.has(b.tag)).flatMap((b) => splitLong(b.text))
  const chapters: Chapter[] = []
  const front = toParas(blocks.slice(0, marks[0].idx))
  if (front.length) chapters.push({ index: 0, title: '前言', paragraphs: numbered(front), kind: 'front' })
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].idx : blocks.length
    const paras = toParas(blocks.slice(m.idx, end))
    if (!paras.length || isContentsPage(m.title, paras)) return
    chapters.push({ index: 0, title: m.title.trim() || `第 ${i + 1} 节`, paragraphs: numbered(paras) })
  })

  // 6. 只有前言没有正文 → 全丢；否则重新编号
  const body = chapters.filter((c) => c.kind !== 'front')
  const kept = body.length ? [...chapters.filter((c) => c.kind === 'front'), ...body] : []
  kept.forEach((c, i) => {
    c.index = i
  })
  return { title: pkg.title, mode, chapters: kept }
}
```

- [ ] **Step 4: 确认通过 + 提交**

```powershell
npx vitest run src/shared/core/epub/parseEpub.test.ts   # PASS 8
npm run qa                                              # 全绿
git add src/shared/core/epub/parseEpub.ts src/shared/core/epub/parseEpub.test.ts
git commit -m "feat(shared): parseEpub 编排（目录驱动、三级退路、目录页过滤、前言、长段切分、DRM）"
```

---

### Task 7: 真书集成测试

**Files:**
- Test: `src/shared/core/epub/parseEpub.fixtures.test.ts`

- [ ] **Step 1: 先看 spike 的基准答案**

```powershell
Get-Content spikes\r1-epub\out\report.md -TotalCount 80
```
记下三本的章数与首末章标题：Huck Finn 目录 47 叶子（含一个 "Contents"）、Lighthouse 43 章、Old Man 单章 411 段。

- [ ] **Step 2: 写测试**

```ts
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import { parseEpub } from './parseEpub'

const load = (name: string): Uint8Array =>
  readFileSync(resolve(process.cwd(), 'tests/fixtures/epub', name))
const body = (r: ReturnType<typeof parseEpub>) => r.chapters.filter((c) => c.kind !== 'front')

describe('parseEpub · 真书', () => {
  it('Huck Finn：一章跨 3–4 个文件，目录 47 叶子，去掉目录页后 46 个正文章', () => {
    const r = parseEpub(load('huckfinn.epub'))
    expect(r.mode).toBe('toc')
    expect(body(r).length).toBe(46)
    expect(body(r)[0].title).toMatch(/^Chapter 1\b|^CHAPTER 1\b/i)
    expect(body(r).at(-1)?.title).toMatch(/Chapter 47|CHAPTER XLVII/i)
    expect(r.chapters.filter((c) => c.kind === 'front').length).toBeLessThanOrEqual(1)
  })

  it('Lighthouse：52 个空隔页不算章，43 个正文章，版权页进前言', () => {
    const r = parseEpub(load('lighthouse.epub'))
    expect(r.mode).toBe('toc')
    expect(body(r).length).toBe(43)
    expect(r.chapters[0]?.kind).toBe('front')
    expect(r.chapters[0]?.paragraphs.length ?? 0).toBeGreaterThan(0)
  })

  it('Old Man：目录为空 → 整本单章，长段被切开', () => {
    const r = parseEpub(load('oldman.epub'))
    expect(r.mode).toBe('single')
    expect(body(r).length).toBe(1)
    expect(body(r)[0].paragraphs.length).toBeGreaterThan(411)
    expect(body(r)[0].paragraphs.every((p) => p.text.length <= 700)).toBe(true)
  })

  it('三本共同的不变量：索引连续、没有空段、没有目录页混进正文', () => {
    for (const name of ['huckfinn.epub', 'lighthouse.epub', 'oldman.epub']) {
      const r = parseEpub(load(name))
      r.chapters.forEach((c, i) => {
        expect(c.index, name).toBe(i)
        expect(c.paragraphs.length, `${name} ${c.title}`).toBeGreaterThan(0)
        c.paragraphs.forEach((p, j) => {
          expect(p.index, `${name} ${c.title} #${j}`).toBe(j)
          expect(p.text, `${name} ${c.title} #${j}`).toBe(p.text.trim())
        })
      })
      expect(body(r).some((c) => /^(contents|table of contents)$/i.test(c.title)), name).toBe(false)
    }
  })
})
```

- [ ] **Step 3: 跑测试**

```powershell
npx vitest run src/shared/core/epub/parseEpub.fixtures.test.ts
```
预期：4 个 PASS。**若章数与断言不符**：先在 `spikes/r1-epub` 里跑 `node inspect.mjs` 对照该书的章标题列表，判断是解析器漏了还是 spike 把 0 段章 / 目录页算进去了；以前者改实现、后者改断言，并把判断记进 `.pm-wiki/log.md`。不许为了绿而改断言。

- [ ] **Step 4: 提交**

```powershell
git add src/shared/core/epub/parseEpub.fixtures.test.ts
git commit -m "test(shared): EPUB 解析真书集成（三本样本的章数与不变量）"
```

---

### Task 8: 主进程接入

**Files:**
- Modify: `src/main/services/bookService.ts:15`（SUPPORTED）、`:36-65`（openFile）、`:76`（getChapter）
- Modify: `src/main/index.ts:81`（对话框 filters）
- Test: `src/main/services/bookService.test.ts`（追加）

- [ ] **Step 1: 写失败测试（文件顶部的 import 区加一行；用例追加到末尾的 describe 内）**

```ts
import { buildEpub, containerXml, ncx, opf, xhtml } from '@shared/core/epub/buildEpubForTest'

const EPUB = buildEpub([
  { path: 'META-INF/container.xml', text: containerXml() },
  { path: 'OEBPS/content.opf', text: opf({ title: 'Real Title', docs: [{ id: 'ncx', href: 'toc.ncx', role: 'ncx' }, { id: 'c1', href: 'c1.xhtml' }, { id: 'c2', href: 'c2.xhtml' }] }) },
  { path: 'OEBPS/toc.ncx', text: ncx([{ label: 'One', src: 'c1.xhtml' }, { label: 'Two', src: 'c2.xhtml' }]) },
  { path: 'OEBPS/c1.xhtml', text: xhtml('<p>First.</p>') },
  { path: 'OEBPS/c2.xhtml', text: xhtml('<p>Second.</p>') }
])

it('.epub：走 parseEpub，书名取 dc:title，format = epub，章节带 paragraphs', async () => {
  const svc = makeService({ 'C:/books/b.epub': EPUB })
  const meta = await svc.openFile('C:/books/b.epub')
  expect(meta.format).toBe('epub')
  expect(meta.title).toBe('Real Title')
  expect(meta.chapters.map((c) => c.title)).toEqual(['One', 'Two'])
  const ch = await svc.getChapter(meta.id, 1)
  expect(ch.paragraphs[0].text).toBe('Second.')
})

it('.epub：dc:title 缺失 → 用文件名', async () => {
  const noTitle = buildEpub([
    { path: 'META-INF/container.xml', text: containerXml() },
    { path: 'OEBPS/content.opf', text: opf({ docs: [{ id: 'c1', href: 'c1.xhtml' }] }) },
    { path: 'OEBPS/c1.xhtml', text: xhtml('<p>Only.</p>') }
  ])
  const meta = await makeService({ 'C:/books/untitled.epub': noTitle }).openFile('C:/books/untitled.epub')
  expect(meta.title).toBe('untitled')
})

it('.epub：正文 0 段 → FILE_EMPTY；不是 EPUB → FILE_UNREADABLE', async () => {
  const empty = buildEpub([
    { path: 'META-INF/container.xml', text: containerXml() },
    { path: 'OEBPS/content.opf', text: opf({ docs: [{ id: 'c1', href: 'c1.xhtml' }] }) },
    { path: 'OEBPS/c1.xhtml', text: xhtml('<h1>Only a heading</h1>') }
  ])
  await expect(makeService({ 'C:/books/e.epub': empty }).openFile('C:/books/e.epub')).rejects.toMatchObject({
    code: 'FILE_EMPTY'
  })
  await expect(makeService({ 'C:/books/x.epub': enc('plain text') }).openFile('C:/books/x.epub')).rejects.toMatchObject({
    code: 'FILE_UNREADABLE',
    message: '不是有效的 EPUB 文件'
  })
})

it('不支持的扩展名：文案列出三种格式', async () => {
  await expect(makeService({}).openFile('C:/books/a.pdf')).rejects.toMatchObject({
    code: 'FILE_UNREADABLE',
    message: expect.stringContaining('.txt / .md / .epub')
  })
})
```

- [ ] **Step 2: 确认失败**

```powershell
npx vitest run src/main/services/bookService.test.ts
```
预期：新增 4 个 FAIL（现有用例仍 PASS）。

- [ ] **Step 3: 实现**

```ts
// bookService.ts 顶部加
import { parseEpub } from '@shared/core/epub/parseEpub'

const SUPPORTED: ReadonlySet<string> = new Set(['.txt', '.md', '.epub'])

  async function openFile(filePath: string): Promise<BookMeta> {
    const ext = extname(filePath).toLowerCase()
    if (!SUPPORTED.has(ext))
      throw appError('FILE_UNREADABLE', `暂不支持 ${ext || '无扩展名'} 文件，请选择 .txt / .md / .epub`)
    let bytes: Uint8Array
    try {
      bytes = await readBytes(filePath)
    } catch {
      throw appError('FILE_NOT_FOUND', `无法读取文件：${filePath}`)
    }
    const id = createHash('sha256').update(filePath).digest('hex').slice(0, 16)
    const fileTitle = basename(filePath, extname(filePath))
    let title: string
    let chapters: Chapter[]
    if (ext === '.epub') {
      const parsed = parseEpub(bytes)
      title = parsed.title || fileTitle
      chapters = parsed.chapters
    } else {
      const format = ext.slice(1) as 'txt' | 'md'
      title = fileTitle
      chapters = parsePlainText(decodeBuffer(bytes), format)
    }
    if (!chapters.length) throw appError('FILE_EMPTY', '文件里没有可读的段落')
    const book: Book = {
      id,
      title,
      format: ext.slice(1) as BookMeta['format'],
      filePath,
      chapterCount: chapters.length,
      chapters: chapters.map((c) => ({
        index: c.index,
        title: c.title,
        paragraphCount: c.paragraphs.length,
        ...(c.kind ? { kind: c.kind } : {})
      })),
      chapterBodies: chapters.map((c) => c.paragraphs)
    }
    books.set(id, book)
    return metaOf(book)
  }

  function getChapter(bookId: string, chapterIndex: number): Chapter {
    const book = books.get(bookId)
    const paragraphs = book?.chapterBodies[chapterIndex]
    if (!book || !paragraphs) throw appError('FILE_UNREADABLE', '找不到该章节')
    const meta = book.chapters[chapterIndex]
    return { index: chapterIndex, title: meta.title, paragraphs, ...(meta.kind ? { kind: meta.kind } : {}) }
  }
```

`metaOf` 同时把 `kind` 带出去：

```ts
const metaOf = (book: Book): BookMeta => ({
  id: book.id,
  title: book.title,
  format: book.format,
  chapterCount: book.chapterCount,
  chapters: book.chapters
})
```

（已是整对象透传，无需改。）

对话框（`src/main/index.ts`）：

```ts
filters: [{ name: '书籍', extensions: ['txt', 'md', 'epub'] }]
```

- [ ] **Step 4: 确认通过 + 提交**

```powershell
npx vitest run src/main/services/bookService.test.ts   # 全 PASS
npm run qa
git add src/main/services/bookService.ts src/main/services/bookService.test.ts src/main/index.ts
git commit -m "feat(main): 打开 .epub（按扩展名分派、书名取 dc:title、对话框接受 epub）"
```

---

### Task 9: 渲染层——跳过前言、目录栏样式

**Files:**
- Modify: `src/renderer/src/stores/useReaderStore.ts:81`（openBook 末行）
- Modify: `src/renderer/src/features/reader/ChapterList.vue:26-29`（序号）、样式
- Modify: `src/renderer/src/features/reader/OpenBookScreen.vue:13`（文案）
- Test: `src/renderer/src/stores/useReaderStore.test.ts`（追加）、`src/renderer/src/features/reader/ChapterList.test.ts`（新建）

- [ ] **Step 1: 写失败测试**

```ts
// useReaderStore.test.ts 追加
it('打开带前言的 EPUB：初始章是第一个正文章，不进前言', async () => {
  vi.mocked(bookApi.open).mockResolvedValue({
    ...meta,
    format: 'epub' as const,
    chapterCount: 3,
    chapters: [
      { index: 0, title: '前言', paragraphCount: 2, kind: 'front' as const },
      { index: 1, title: 'Ch1', paragraphCount: 3 },
      { index: 2, title: 'Ch2', paragraphCount: 1 }
    ]
  })
  const s = useReaderStore()
  await s.openBook()
  expect(s.chapterIndex).toBe(1)
  expect(bookApi.getChapter).toHaveBeenCalledWith({ bookId: 'b1', chapterIndex: 1 })
})
```

```ts
// ChapterList.test.ts
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ChapterList from './ChapterList.vue'

describe('ChapterList', () => {
  it('前言章不显示序号并带 front 样式；正文章显示序号；点击发出 select', async () => {
    const w = mount(ChapterList, {
      props: {
        chapters: [
          { index: 0, title: '前言', paragraphCount: 2, kind: 'front' as const },
          { index: 1, title: 'Chapter 1', paragraphCount: 9 }
        ],
        current: 1
      }
    })
    const items = w.findAll('.toc-item')
    expect(items[0].classes()).toContain('front')
    expect(items[0].find('.toc-no').text()).toBe('')
    expect(items[1].find('.toc-no').text()).toBe('2')
    expect(items[1].classes()).toContain('active')
    await items[0].trigger('click')
    expect(w.emitted('select')).toEqual([[0]])
  })
})
```

- [ ] **Step 2: 确认失败**

```powershell
npx vitest run src/renderer/src/stores/useReaderStore.test.ts src/renderer/src/features/reader/ChapterList.test.ts
```
预期：store 新用例 FAIL（`chapterIndex` 为 0）；ChapterList 用例 FAIL（无 `front` 类）。

- [ ] **Step 3: 实现**

```ts
// useReaderStore.ts：openBook 里 `await loadChapter(0)` 改为
    // EPUB 的第 0 章可能是版权页 / 献词合成的前言，打开书直接进第一个正文章
    await loadChapter(meta.chapters.find((c) => c.kind !== 'front')?.index ?? 0)
```

```vue
<!-- ChapterList.vue：toc-no 那一行 -->
          <span class="toc-no">{{ c.kind === 'front' ? '' : c.index + 1 }}</span>
        <!-- 同一个 button 上加类 -->
          :class="{ active: c.index === current, front: c.kind === 'front' }"
```

```css
/* ChapterList.vue <style scoped> 末尾 */
.toc-item.front .toc-title {
  color: var(--text-3);
  font-style: italic;
}
```

```vue
<!-- OpenBookScreen.vue 第 13 行 -->
    <p>打开一本 .txt / .md / .epub 书籍：左侧英文原文，右侧中文译文与语境注释。</p>
```

- [ ] **Step 4: 确认通过 + 提交**

```powershell
npx vitest run src/renderer/src/stores/useReaderStore.test.ts src/renderer/src/features/reader/ChapterList.test.ts   # 全 PASS
npm run qa
git add src/renderer/src
git commit -m "feat(renderer): 打开 EPUB 跳过前言、目录栏前言样式、空状态文案"
```

---

### Task 10: 文档同步与验收准备

**Files:**
- Modify: `docs/prototype/bet1-ugly-version/spec.md` §0 表格（EPUB 行标 ④a ✅）、§1 目录树（`shared/core/epub/`、`bookService` 分派说明）
- Modify: `README.md`（功能表加 EPUB、"已知限制"去掉"仅支持 TXT / MD"、测试数）
- Modify: `.pm-wiki/log.md`（bet④a 记录）

- [ ] **Step 1: 改全局契约**

§0 表格 EPUB 行改为：

```markdown
| EPUB 解析（目录驱动、空目录退路、目录页过滤、前言分组；④a 见 `docs/prototype/bet4a-epub/spec.md`） | | | | ✅ | |
```

§1 目录树 `core/splitLong.ts` 之后加：

```markdown
      core/epub/{zip,opf,toc,html,parseEpub}.ts  ④a EPUB → Chapter[]（纯函数，无 Node 依赖）
```

`services/bookService.ts` 一行改为：

```markdown
      services/bookService.ts       读文件 → 按扩展名分派：txt/md → parsePlainText，epub → parseEpub → 内存 Map<bookId, Book>
```

- [ ] **Step 2: 改 README**

功能表「打开 TXT / MD」一行加 EPUB；"已知限制"删掉"仅支持 TXT / MD"，改为"EPUB 只取文字，不带图片与原排版；固定版式 EPUB 不支持"；`npm test` 的测试数以 `npm test` 实际输出为准。

- [ ] **Step 3: 全量 QA + 提交**

```powershell
npm run qa
git add docs README.md .pm-wiki/log.md
git commit -m "docs: bet④a EPUB 契约同步、README、日志"
```

- [ ] **Step 4: 交给用户手工验收（主进程有改动，提醒重开 `启动阅读器.cmd`）**

1. 「打开书籍」对话框的文件类型里有 `.epub`，能选中 `spikes/fixtures/` 下的 EPUB。
2. 三本各开一次：目录栏正文章数 46 / 46 / 1（Lighthouse = 43 章 + 3 个部名页 `The Window` / `Time Passes` / `The Lighthouse`，前言另算；验收后规则变更，见 spec §3 第 4 条），Old Man 只有一章但段落都在，目录里标题是书名。
3. Lighthouse 的目录第一项是灰斜体「前言」，没有序号；打开书直接落在第 1 章而不是前言。
4. 任一章翻几段，译文正常；长段（Old Man 的对话段）被切成多段而不是一整块 6000 字。
5. 把任意 `.txt` 改名成 `.epub` 再打开 → 横幅提示「不是有效的 EPUB 文件」。
6. （有商店买的 DRM 书才做）打开 → 提示「带 DRM 加密」。
