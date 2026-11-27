import type { Chapter } from '../types'
import { splitLong } from './splitLong'
import { normalizeNewlines, stripBom } from './text'

const MD_HEADING = /^(#{1,3})\s+(.+?)\s*#*\s*$/
// 只接受罗马数字 / 阿拉伯数字 / 全大写词，避免把 "Book by the name of…" 这类句子误判为标题
const TXT_HEADING =
  /^((?:Chapter|CHAPTER|chapter)|(?:Part|PART)|(?:Book|BOOK)|(?:Prologue|PROLOGUE)|(?:Epilogue|EPILOGUE))\s+(?:[IVXLC]+|\d+|[A-Z][A-Z' -]{0,30})\s*$/

type Format = 'txt' | 'md'

interface Section {
  title: string
  lines: string[]
}

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim()

const isHeading = (line: string, format: Format): boolean =>
  format === 'md' ? MD_HEADING.test(line) : TXT_HEADING.test(line)

const titleOf = (line: string, format: Format): string =>
  format === 'md' ? (line.match(MD_HEADING)?.[2] ?? line) : line.trim()

function stripMd(line: string): string {
  return line
    .replace(/^\s*(?:>|[-*+]|\d+\.)\s+/, '')
    .replace(/\*\*?|__?|`/g, '')
    .trim()
}

/** 一行行文本 → 段落文本：空行分段；MD 代码围栏内整体一段并保留换行 */
function toParagraphTexts(lines: string[], format: Format): string[] {
  const texts: string[] = []
  let buf: string[] = []
  let fence = false
  let code: string[] = []
  const flush = (): void => {
    const t = squash(buf.join(' '))
    if (t) texts.push(t)
    buf = []
  }
  for (const line of lines) {
    if (format === 'md' && /^\s*```/.test(line)) {
      if (fence) {
        texts.push(code.join('\n'))
        code = []
        fence = false
      } else {
        flush()
        fence = true
      }
      continue
    }
    if (fence) {
      code.push(line)
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    buf.push(format === 'md' ? stripMd(line) : line)
  }
  if (fence && code.length) texts.push(code.join('\n'))
  flush()
  return texts
}

/** 退路：连续 ≥ 3 个空行作为节与节的分隔；节内保留单个空行，供 toParagraphTexts 分段 */
function splitByBlankLines(lines: string[]): Section[] {
  const sections: Section[] = []
  let cur: string[] = []
  let blankRun = 0
  const hasText = (arr: string[]): boolean => arr.some((l) => l.trim())
  for (const line of lines) {
    if (!line.trim()) {
      blankRun++
      cur.push(line)
      continue
    }
    if (blankRun >= 3 && hasText(cur)) {
      sections.push({ title: '', lines: cur })
      cur = []
    }
    blankRun = 0
    cur.push(line)
  }
  if (hasText(cur)) sections.push({ title: '', lines: cur })
  return sections
}

/**
 * 目录页过滤：书前若连续 ≥ 5 个标题行、且相邻标题之间只有 ≤ 3 行短行（≤ 40 字符，如 "Time Passes"），
 * 这一段就是出版社目录而不是正文，整段删掉。正文第一章后面一定跟着长段落，所以扫描到那里就停。
 */
function stripTocBlock(lines: string[], format: Format): string[] {
  const idx: number[] = []
  lines.forEach((l, i) => {
    if (isHeading(l, format)) idx.push(i)
  })
  if (idx.length < 6 || idx[0] > 150) return lines
  let run = 1
  for (let k = 1; k < idx.length; k++) {
    const between = lines.slice(idx[k - 1] + 1, idx[k]).filter((l) => l.trim())
    if (between.length <= 3 && between.every((l) => l.trim().length <= 40)) run++
    else break
  }
  if (run < 5) return lines
  // run 个标题里最后一个可能已经是正文第一章：正文标题后第一个非空行就是长段落；
  // 目录项后面先跟的是 "About the Author" 之类的短行，再往后才是出版社前言 → 仍是目录，只删到第一个非空行为止
  const last = idx[run - 1]
  const firstText = lines.findIndex((l, i) => i > last && l.trim())
  const hasBody = firstText !== -1 && lines[firstText].trim().length > 40
  const end = hasBody ? last : firstText === -1 ? (idx[run] ?? lines.length) : firstText
  return [...lines.slice(0, idx[0]), ...lines.slice(end)]
}

export function parsePlainText(raw: string, format: Format): Chapter[] {
  const lines = stripTocBlock(normalizeNewlines(stripBom(raw)).split('\n'), format)

  // 1. 标题切章
  let sections: Section[] = []
  let cur: Section | null = null
  for (const line of lines) {
    if (isHeading(line, format)) {
      if (cur) sections.push(cur)
      cur = { title: titleOf(line, format), lines: [] }
    } else if (cur) {
      cur.lines.push(line)
    }
  }
  if (cur) sections.push(cur)

  // 标题之前若有正文，归入「前言」
  const firstHeading = lines.findIndex((l) => isHeading(l, format))
  if (firstHeading > 0 && lines.slice(0, firstHeading).join('').trim()) {
    sections = [{ title: '前言', lines: lines.slice(0, firstHeading) }, ...sections]
  }

  // 2. 退路：完全没有标题 → 按连续空行分节；仍不足 → 单章「全文」
  //    （只有一个标题时保留它，不要退回空行分节，否则标题会被当成正文段落）
  if (firstHeading === -1) sections = splitByBlankLines(lines)

  // 3. 段落
  const chapters: Chapter[] = []
  for (const s of sections) {
    const paragraphs = toParagraphTexts(s.lines, format)
      .flatMap((t) => splitLong(t))
      .map((text, i) => ({ index: i, text }))
    if (!paragraphs.length) continue
    chapters.push({
      index: chapters.length,
      title: s.title || `第 ${chapters.length + 1} 节`,
      paragraphs
    })
  }
  if (chapters.length === 1 && !sections[0]?.title) chapters[0].title = '全文'
  return chapters
}
