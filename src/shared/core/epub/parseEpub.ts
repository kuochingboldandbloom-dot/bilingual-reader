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
/** 只有标点、符号、空白：`* * *`、`※`、分隔线之类的场景分隔装饰 */
const DECORATION = /^[\s\p{P}\p{S}]*$/u
const text = (b: Uint8Array): string => new TextDecoder('utf-8').decode(b)
const numbered = (texts: string[]): Paragraph[] => texts.map((t, index) => ({ index, text: t }))
const norm = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * 目录页：整页都是"目录条目"——≥ 5 段里 ≥ 80% 是目录标签或 "Chapter N"。
 * 书自带的 Contents 页通常整页是 `<a>` 链接文字，标题可能是 Contents，也可能没有标题。
 */
function isContentsPage(paras: string[], labels: ReadonlySet<string>): boolean {
  if (paras.length < 5) return false
  const hits = paras.filter((t) => labels.has(norm(t)) || CHAPTER_LINE.test(t)).length
  return hits / paras.length >= 0.8
}

/**
 * 标题块进不进正文。章名标题只是标签的重复，不进；纯装饰不进；
 * 其余标题（出版社拿 h4 当加粗用的广告语、章内小节名）是正文，进——丢了就是丢内容。
 */
function isContentHeading(b: Block): boolean {
  const n = norm(b.text)
  return !!n && !DECORATION.test(n)
}

type Mark = { title: string; idx: number; titlePage?: boolean }

/** 分部标题页：没进目录的文件里，正文至多这么多段、总共至多这么多字（"The Window" 这类一页一句话） */
const TITLE_PAGE_PARAS = 2
const TITLE_PAGE_CHARS = 60

/**
 * EPUB 字节 → 章节 / 段落。
 * 章节由目录驱动（NCX 或 EPUB 3 nav），目录定位不到就按正文 h1–h3 切，再不行整本单章。
 * 失败一律抛 AppError（FILE_UNREADABLE）；正文 0 段返回空 chapters，由调用方判 FILE_EMPTY。
 */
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
  let marks: Mark[] = leaves
    .map((l) => ({ title: l.label, idx: resolve(l) }))
    .filter((m) => m.idx >= 0)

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

  const labels = new Set(leaves.map((l) => norm(l.label)))
  // 其余标题块只放行"是内容"的，且不重复章名
  const keepBlock = (b: Block, i: number, title: string, keepFirst: boolean): boolean => {
    if (!HEADINGS.has(b.tag)) return true
    if (i === 0 && !keepFirst) return false
    return isContentHeading(b) && norm(b.text) !== norm(title)
  }
  /**
   * 把被出版社拆散的一句话并回去。常见两种：
   *   诗句单独成块：<p>…something about</p><blockquote>Stormed at with shot and shell</blockquote><p>sung out…</p>
   *   对话 / 诗行做成普通 <p>：<p>…as he passed,</p><p>“Going indoors, Mr. Carmichael?”</p>
   * 分开翻译两头都是残句。信号：正规排版里段落一定以句末标点收尾，没收尾就是被截断的句子。
   *   前一段没有句末标点 → 并，但"像标题的短行"（THE END、About the Author）不算截断；
   *   并过之后紧跟的小写正文 / 引用块 / 后面的同类残句继续并，直到出现句末标点。
   * 章首的块没有"前一段"，不会被并（题词安全）。前言、版权页这类样板文字整体不并。
   */
  const ENDS_SENTENCE = /[.!?:…]["'”’)\]]*$/
  /** 像标题的短行：几个词、没有任何标点。THE END、About the Author、Copyright——本来就没句末标点，不算截断句 */
  const TITLE_LIKE = (s: string): boolean =>
    s.length <= 60 && s.split(/\s+/).length <= 5 && !/[,;:—.!?'"]/.test(s)
  /** 小写单词开头（she asked / but it would）；网址 www.x.com、eForeword 这类不算 */
  const LOWER_START = /^[a-z]+[’',;!?)]*(\s|$)/
  const joinBroken = (kept: Block[]): string[] => {
    const out: string[] = []
    // out[i] 是否是"没收尾的截断句"，后面的块要接着并
    const open: boolean[] = []
    for (let i = 0; i < kept.length; i++) {
      const b = kept[i]
      const prev = out.at(-1)
      // 前一段没收尾 → 并；前一段收了尾但这一段小写开头（"…Carmichael?" / "she asked."）→ 也是被拆的
      if (prev !== undefined && (open.at(-1) || (LOWER_START.test(b.text) && !TITLE_LIKE(prev)))) {
        out[out.length - 1] = `${prev} ${b.text}`
        open[open.length - 1] = !ENDS_SENTENCE.test(b.text)
        continue
      }
      const next = kept[i + 1]
      // 引用块 / 被当加粗用的标题行自己不开头：章首题词（诗行常没有句末标点）不能吞掉后面的正文；
      // 除非后面紧跟小写残句
      const selfOpening = b.tag !== 'blockquote' && !HEADINGS.has(b.tag)
      const leads = !!next && LOWER_START.test(next.text)
      out.push(b.text)
      open.push(!ENDS_SENTENCE.test(b.text) && !TITLE_LIKE(b.text) && (selfOpening || leads))
    }
    return out
  }
  const toParas = (slice: Block[], title: string, keepFirst = false, join = true): string[] => {
    const kept = slice.filter((b, i) => keepBlock(b, i, title, keepFirst))
    return (join ? joinBroken(kept) : kept.map((b) => b.text)).flatMap((t) => splitLong(t))
  }
  const byFile = Map.groupBy(blocks, (b) => b.file)

  // 3.5 分部标题页：NCX 常是平的、没有"部"，但书里有一页只写着 "The Window" 的文件。
  //     没进目录、正文只有一两行短文字的文件自成一章，否则它会落成相邻章的普通段落。
  //     首章之前要更严：书的第一个有内容的文件是书名页，永远不算；其余短页须紧挨第一章
  //    （部名页就在这个位置；更靠前的书名页、版权页、目录页归前言）。
  const referenced = new Set(leaves.map((l) => l.src.split('#')[0]))
  if (mode === 'toc') {
    const firstLeaf = Math.min(...marks.map((m) => m.idx))
    const firstContentFile = byFile.keys().next().value
    for (const [fi, seg] of byFile) {
      const doc = pkg.spine[fi]
      if (!doc || referenced.has(doc.path)) continue
      const idx = blocks.indexOf(seg[0])
      if (marks.some((m) => m.idx === idx)) continue
      if (
        idx < firstLeaf &&
        (fi === firstContentFile || blocks.indexOf(seg[seg.length - 1]) + 1 !== firstLeaf)
      )
        continue
      const texts = toParas(seg, '', true, false)
      const total = texts.reduce((n, t) => n + t.length, 0)
      // 章的续页尾巴也是"没进目录、很短、夹在两章之间"，结构上和部名页分不开；
      // 只能看文字：部名页是标题，不以句末标点收尾
      const looksLikeTitle = !/[.!?:;,]["'”’)\]]*$/.test(texts.at(-1) ?? '.')
      if (
        looksLikeTitle &&
        texts.length >= 1 &&
        texts.length <= TITLE_PAGE_PARAS &&
        total <= TITLE_PAGE_CHARS
      )
        marks.push({ title: texts.join(' '), idx, titlePage: true })
    }
  }

  // 4. 排序、同一位置的只留第一个
  marks.sort((a, b) => a.idx - b.idx)
  marks = marks.filter((m, i) => i === 0 || m.idx !== marks[i - 1].idx)

  // 5. 切章：首章之前 = 前言；相邻叶子之间 = 一章
  const chapters: Chapter[] = []
  // 前言按文件拼：书自带的目录页整页是链接条目，不是正文，按文件剔除。
  // 前言里没有"章名"可言，标题一律保留
  const front: string[] = []
  for (const [, seg] of Map.groupBy(blocks.slice(0, marks[0].idx), (b) => b.file)) {
    const paras = toParas(seg, '', true, false) // 前言是版权页 / 目录之类的样板文字，不并
    if (!isContentsPage(paras, labels)) front.push(...paras)
  }
  if (front.length)
    chapters.push({ index: 0, title: '前言', paragraphs: numbered(front), kind: 'front' })
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].idx : blocks.length
    const paras = toParas(blocks.slice(m.idx, end), m.title, !!m.titlePage)
    if (!paras.length || CONTENTS_TITLE.test(m.title.trim()) || isContentsPage(paras, labels))
      return
    chapters.push({
      index: 0,
      title: m.title.trim() || `第 ${i + 1} 节`,
      paragraphs: numbered(paras)
    })
  })

  // 6. 只有前言没有正文 → 全丢；否则重新编号
  const body = chapters.filter((c) => c.kind !== 'front')
  const kept = body.length ? [...chapters.filter((c) => c.kind === 'front'), ...body] : []
  kept.forEach((c, i) => {
    c.index = i
  })
  return { title: pkg.title, mode, chapters: kept }
}
