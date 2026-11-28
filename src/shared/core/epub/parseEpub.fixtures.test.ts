import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect } from 'vitest'
import { parseEpub } from './parseEpub'

type Chapters = ReturnType<typeof parseEpub>['chapters']

/**
 * 三本样本不入库（商业出版版本，见 .gitignore）。本机把 spikes/fixtures 的 EPUB 复制到
 * tests/fixtures/epub 即可跑；文件缺失时整组跳过，而不是让别的克隆报红。
 */
const FIXTURES = resolve(process.cwd(), 'tests/fixtures/epub')
const NAMES = ['huckfinn.epub', 'lighthouse.epub', 'oldman.epub'] as const
const haveFixtures = NAMES.every((n) => existsSync(resolve(FIXTURES, n)))

const load = (name: string): Uint8Array => readFileSync(resolve(FIXTURES, name))
const body = (r: ReturnType<typeof parseEpub>): Chapters =>
  r.chapters.filter((c) => c.kind !== 'front')

// 基准答案来自 spikes/r1-epub/out/report.md（公版书， Gutenberg #76、#144、#2487 系）
describe.skipIf(!haveFixtures)('parseEpub · 真书', () => {
  it('三本样本都在（否则本组静默跳过，不会有人发现）', () => {
    expect(haveFixtures).toBe(true)
  })
  it('Huck Finn：目录 47 叶子，去掉目录页 Contents 后 46 个正文章，末章是 Chapter the Last', () => {
    const r = parseEpub(load('huckfinn.epub'))
    expect(r.title).toMatch(/Huckleberry Finn/i)
    expect(r.mode).toBe('toc')
    expect(body(r).length).toBe(46)
    // 目录第一片叶子就是书名页，所以首章标题是书名，不是 Chapter I
    expect(body(r)[0]?.title).toBe('THE ADVENTURES OF HUCKLEBERRY FINN')
    expect(body(r)[1]?.title).toBe('Notice')
    expect(body(r)[3]?.title).toBe('Chapter I')
    // 原书 43 章：Chapter I–XLII + Chapter the Last
    expect(body(r).at(-1)?.title).toBe('Chapter the Last')
    expect(r.chapters.filter((c) => c.kind === 'front').length).toBe(0)
    // 章名标题不重复进正文；作者名、场景分隔之外的标题保留；`* * *` 装饰不进
    expect(body(r)[3]?.paragraphs[0]?.text).toMatch(/^YOU don't know about me/)
    expect(body(r)[0]?.paragraphs.map((p) => p.text)).toContain('MARK TWAIN')
    expect(r.chapters.every((c) => c.paragraphs.every((p) => !/^[\s*]+$/.test(p.text)))).toBe(true)
  })

  it('Lighthouse：52 个空隔页不算章，43 个正文章 + 3 个分部标题页，版权页进前言', () => {
    const r = parseEpub(load('lighthouse.epub'))
    expect(r.title).toMatch(/Lighthouse/i)
    expect(r.mode).toBe('toc')
    // NCX 是平的（Chapter 1–43，每部重排），三个部名页不在目录里，靠"未入目录的短标题页"规则找回
    expect(body(r).map((c) => c.title).filter((t) => /^(The Window|Time Passes|The Lighthouse)$/.test(t))).toEqual([
      'The Window',
      'Time Passes',
      'The Lighthouse'
    ])
    expect(body(r).length).toBe(46)
    // 部名页后面紧跟该部的 Chapter 1
    expect(body(r).slice(0, 3).map((c) => c.title)).toEqual(['The Window', 'Chapter 1', 'Chapter 2'])
    expect(r.chapters[0]?.kind).toBe('front')
    expect(r.chapters[0]?.paragraphs.length ?? 0).toBeGreaterThan(0)
    // 书名页的两个标题留在前言里，没有被当成分部页
    expect(r.chapters[0]?.paragraphs.map((p) => p.text)).toEqual(
      expect.arrayContaining(['TO THE LIGHTHOUSE', 'VIRGINIA WOOLF'])
    )
    expect(body(r).at(-1)?.title).toBe('eBook Info')
    // 验收发现：出版社拿 <h4> 当加粗排的网址原先被当"标题"整块丢掉
    const front = r.chapters[0]?.paragraphs.map((p) => p.text) ?? []
    expect(front).toContain('www.RosettaBooks.com/ToTheLighthouse')
    expect(
      r.chapters.flatMap((c) => c.paragraphs.filter((p) => p.text === 'www.RosettaBooks.com/ToTheLighthouse'))
    ).toHaveLength(2)
    // 书自带的目录页（43 行 Chapter N 链接）不进前言
    expect(front.filter((t) => /^chapter\s+\d+$/i.test(t)).length).toBe(0)
    // 分部标题页现在是独立的一章，前言以 eForeword 的网址收尾
    expect(front.at(-1)).toBe('www.RosettaBooks.com/ToTheLighthouse')
  })

  it('Old Man：目录为空 → 整本单章，长段被切开', () => {
    const r = parseEpub(load('oldman.epub'))
    expect(r.title).toMatch(/Old Man/i)
    expect(r.mode).toBe('single')
    expect(body(r).length).toBe(1)
    expect(body(r)[0]?.paragraphs.length).toBeGreaterThan(411)
    expect(body(r)[0]?.paragraphs.every((p) => p.text.length <= 700)).toBe(true)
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
