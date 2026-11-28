import { describe, it, expect } from 'vitest'
import { parseEpub } from './parseEpub'
import {
  buildEpub,
  containerXml,
  encryption,
  nav,
  ncx,
  opf,
  xhtml,
  type EpubFile,
  type NcxPoint,
  type OpfDoc
} from './buildEpubForTest'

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
      files.push({
        path: 'OEBPS/nav.xhtml',
        text: nav((opts.points ?? []).map((p) => ({ label: p.label, href: p.src })))
      })
    } else {
      opfDocs.push({ id: 'ncx', href: 'toc.ncx', role: 'ncx' })
      files.push({ path: 'OEBPS/toc.ncx', text: ncx(opts.points ?? []) })
    }
  }
  files.push({ path: 'OEBPS/content.opf', text: opf({ title: opts.title, docs: opfDocs }) })
  for (const [n, body] of Object.entries(opts.docs))
    files.push({ path: `OEBPS/${n}`, text: xhtml(body) })
  return buildEpub([...files, ...(opts.extra ?? [])])
}

const titles = (r: ReturnType<typeof parseEpub>): string[] => r.chapters.map((c) => c.title)

describe('parseEpub', () => {
  it('目录驱动：跨文件、带 fragment；首章之前的内容合成「前言」；索引连续', () => {
    // ch2b 是第二章的续页（只剩一段短句）：没进目录、很短、夹在两章之间，也不能被当成"分部标题页"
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
    expect(
      r.chapters.map((c) => [c.index, c.title, c.kind, c.paragraphs.map((p) => p.text)])
    ).toEqual([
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
    const numerals = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']
    const contents = numerals.map((n) => `<p>Chapter ${n}</p>`).join('')
    const byRatio = parseEpub(
      book({
        docs: { 'toc.xhtml': contents, 'c1.xhtml': '<p>Real.</p>' },
        points: [
          { label: 'The Book', src: 'toc.xhtml' },
          { label: 'Chapter 1', src: 'c1.xhtml' }
        ]
      })
    )
    expect(byRatio.chapters.map((c) => [c.index, c.title])).toEqual([[0, 'Chapter 1']])
    const byTitle = parseEpub(
      book({
        docs: { 'toc.xhtml': '<p>whatever</p>', 'c1.xhtml': '<p>Real.</p>' },
        points: [
          { label: 'Contents', src: 'toc.xhtml' },
          { label: 'Chapter 1', src: 'c1.xhtml' }
        ]
      })
    )
    expect(titles(byTitle)).toEqual(['Chapter 1'])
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
        docs: {
          'a.xhtml':
            '<p>intro</p><h1>Alpha</h1><p>a</p><h2>Beta</h2><p>b</p><h4>Deep heading</h4><p>c</p>'
        }
      })
    )
    expect(byHeadings.mode).toBe('headings')
    // h4 不是切章依据；它不是章名，所以是内容，进正文（bet④a 验收修正：原先整块丢弃，丢了出版社拿 h4 排的广告语）
    expect(
      byHeadings.chapters.map((c) => [c.index, c.title, c.paragraphs.map((p) => p.text)])
    ).toEqual([
      [0, '前言', ['intro']],
      [1, 'Alpha', ['a']],
      [2, 'Beta', ['b', 'Deep heading', 'c']]
    ])
    const single = parseEpub(
      book({ title: 'T', noToc: true, docs: { 'a.xhtml': '<p>Only text.</p>' } })
    )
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

  describe('被出版社拆散的一句话并回去（诗句 / 对话单独成块，前后正文各是一个 <p>）', () => {
    const parasOf = (html: string): string[] =>
      parseEpub(book({ noToc: true, docs: { 'a.xhtml': html } })).chapters[0]?.paragraphs.map(
        (p) => p.text
      ) ?? []

    it('前一段没写完 + 引用块 + 后一段小写接着写 → 一段', () => {
      expect(
        parasOf(
          '<p>Suddenly a loud cry, as of a sleep-walker, half roused, something about</p>' +
            '<blockquote><em>Stormed at with shot and shell</em></blockquote>' +
            '<p>sung out with the utmost intensity in her ear, made her turn.</p>'
        )
      ).toEqual([
        'Suddenly a loud cry, as of a sleep-walker, half roused, something about ' +
          'Stormed at with shot and shell sung out with the utmost intensity in her ear, made her turn.'
      ])
    })

    it('引用块后面的正文另起一句（大写开头）→ 只并前一段', () => {
      expect(
        parasOf(
          '<p>he cried out aloud,</p>' +
            '<blockquote>“We perished,” and then again, “each alone.”</blockquote>' +
            '<p>And then with his head sunk back.</p>'
        )
      ).toEqual([
        'he cried out aloud, “We perished,” and then again, “each alone.”',
        'And then with his head sunk back.'
      ])
    })

    it('前一段已经句号收尾（题词 / 独立引文）→ 引用块保持独立', () => {
      expect(
        parasOf(
          '<p>It was done.</p><blockquote>Stormed at with shot and shell</blockquote><p>She left.</p>'
        )
      ).toEqual(['It was done.', 'Stormed at with shot and shell', 'She left.'])
    })

    it('带 <br> 的诗行引用块同样认得出来，并回时按空格接', () => {
      expect(
        parasOf(
          '<p>he said,</p>' +
            '<blockquote><em>I wonder if it seems to you,<br/>Luriana, Lurilee</em></blockquote>' +
            '<p>with the same sort of relief and pleasure.</p>'
        )
      ).toEqual([
        'he said, I wonder if it seems to you, Luriana, Lurilee with the same sort of relief and pleasure.'
      ])
    })

    it('对话 / 诗行做成普通 <p>（不是 blockquote）：前一段没收尾就并，一直并到句末标点', () => {
      expect(
        parasOf(
          '<p>It made it necessary for her to call out, as he passed,</p>' +
            '<p>“Going indoors, Mr. Carmichael?”</p>' +
            '<p>she asked.</p>' +
            '<p>He did not answer.</p>'
        )
      ).toEqual([
        'It made it necessary for her to call out, as he passed, “Going indoors, Mr. Carmichael?” she asked.',
        'He did not answer.'
      ])
      expect(
        parasOf(
          '<p>He began to sing some song about</p>' +
            '<p>Damn your eyes, damn your eyes,</p>' +
            '<p>but it would be fatal to let the tide come in.</p>'
        )
      ).toEqual([
        'He began to sing some song about Damn your eyes, damn your eyes, but it would be fatal to let the tide come in.'
      ])
    })

    it('像标题的短行（THE END、About the Author）没有标点也不算截断句', () => {
      expect(
        parasOf('<p>THE END</p><p>About the Author</p><p>One of the most talented novelists.</p>')
      ).toEqual(['THE END', 'About the Author', 'One of the most talented novelists.'])
    })

    it('小写开头但不是普通单词（网址 www.x.com）不算残句', () => {
      expect(
        parasOf(
          '<p>We suggest you visit the RosettaBooks Connection at:</p>' +
            '<p>www.RosettaBooks.com/ToTheLighthouse</p>'
        )
      ).toEqual([
        'We suggest you visit the RosettaBooks Connection at:',
        'www.RosettaBooks.com/ToTheLighthouse'
      ])
    })

    it('章首的题词不被并，也不吞掉第一段正文', () => {
      expect(
        parasOf(
          '<h1>Chapter 1</h1><blockquote>Stormed at with shot and shell</blockquote><p>It was a fine day.</p>'
        )
      ).toEqual(['Stormed at with shot and shell', 'It was a fine day.'])
    })
  })

  it('前言后面没有正文 → 前言也丢弃，返回空章列表', () => {
    const r = parseEpub(
      book({ docs: { 'c1.xhtml': '<p>x</p>' }, points: [{ label: 'Contents', src: 'c1.xhtml' }] })
    )
    expect(r.chapters).toEqual([])
  })

  it('DRM → FILE_UNREADABLE；不是 zip / 坏 OPF → FILE_UNREADABLE；只加密字体正常读', () => {
    const drm = book({
      docs: { 'c1.xhtml': '<p>x</p>' },
      extra: [{ path: 'META-INF/encryption.xml', text: encryption(['OEBPS/c1.xhtml']) }]
    })
    expect(() => parseEpub(drm)).toThrow(
      expect.objectContaining({
        code: 'FILE_UNREADABLE',
        message: '这本 EPUB 带 DRM 加密，无法读取'
      })
    )
    expect(() => parseEpub(new Uint8Array([1, 2, 3]))).toThrow(
      expect.objectContaining({ code: 'FILE_UNREADABLE' })
    )
    const noOpf = buildEpub([{ path: 'META-INF/container.xml', text: containerXml() }])
    expect(() => parseEpub(noOpf)).toThrow(
      expect.objectContaining({ code: 'FILE_UNREADABLE', message: '不是有效的 EPUB 文件' })
    )
    const fontsOnly = book({
      title: 'T',
      docs: { 'c1.xhtml': '<p>x</p>' },
      extra: [{ path: 'META-INF/encryption.xml', text: encryption(['OEBPS/Fonts/f.otf']) }]
    })
    expect(titles(parseEpub(fontsOnly))).toEqual(['T'])
  })

  it('标题块：章名本身、重复的章名、纯装饰不进正文；其余标题（被当加粗用的、节内小标题）进正文', () => {
    const r = parseEpub(
      book({
        docs: {
          'c1.xhtml':
            '<h2>Chapter One</h2><p>Body.</p><h4>www.example.com/Book</h4><h2>* * *</h2><h3>II</h3><p>More.</p><h2>CHAPTER ONE</h2><p>End.</p>'
        },
        points: [{ label: 'Chapter One', src: 'c1.xhtml' }]
      })
    )
    expect(r.chapters[0]?.paragraphs.map((p) => p.text)).toEqual([
      'Body.',
      'www.example.com/Book',
      'II',
      'More.',
      'End.'
    ])
  })

  it('首章之前的目录页（整页都是目录条目）不进前言；标题退路切章时同样只丢章名标题', () => {
    const r = parseEpub(
      book({
        docs: {
          'title.xhtml': '<p>Copyright.</p>',
          'toc.xhtml':
            '<p>eForeword</p><p>Chapter 1</p><p>Chapter 2</p><p>Chapter 3</p><p>Chapter 4</p><p>Chapter 5</p>',
          'c1.xhtml': '<p>Body.</p>'
        },
        points: [
          { label: 'Chapter 1', src: 'c1.xhtml' },
          { label: 'Chapter 2', src: 'c1.xhtml' }
        ]
      })
    )
    expect(r.chapters[0]).toMatchObject({
      kind: 'front',
      paragraphs: [{ index: 0, text: 'Copyright.' }]
    })
    expect(r.chapters[0]?.paragraphs.length).toBe(1)

    // 标题退路模式：h1–h3 本身是切章依据，所以节内小标题用 h4 验证"只丢章名"
    const byHeadings = parseEpub(
      book({
        noToc: true,
        docs: {
          'a.xhtml':
            '<p>Intro.</p><h1>Part I</h1><p>Text.</p><h4>A section</h4><p>More.</p><h1>Part II</h1><p>Two.</p><h2>Part I</h2>'
        }
      })
    )
    expect(byHeadings.mode).toBe('headings')
    expect(byHeadings.chapters.map((c) => [c.title, c.paragraphs.map((p) => p.text)])).toEqual([
      ['前言', ['Intro.']],
      ['Part I', ['Text.', 'A section', 'More.']],
      ['Part II', ['Two.']]
    ])
  })

  it('未入目录、正文只有一两行短文字的文件 = 分部标题页，自成一章；正文续页不算', () => {
    const r = parseEpub(
      book({
        docs: {
          'title.xhtml': '<h2>TO THE BOOK</h2><h4>AUTHOR</h4>',
          'fore.xhtml': '<p>One of the great books.</p><p>Second line.</p><p>Third line.</p>',
          'part1.xhtml': '<td><h2><em>The Window</em></h2></td>',
          'c1.xhtml': '<h2>Chapter 1</h2><p>Body.</p>',
          'c1b.xhtml': '<p>Tail one.</p><p>Tail two.</p><p>Tail three.</p>',
          'part2.xhtml': '<div>Time Passes</div>',
          'c2.xhtml': '<h2>Chapter 2</h2><p>More.</p>'
        },
        points: [
          { label: 'Chapter 1', src: 'c1.xhtml' },
          { label: 'Chapter 2', src: 'c2.xhtml' }
        ]
      })
    )
    expect(r.mode).toBe('toc')
    // 书名页也是"没进目录的短文件"，但它在更前面：不算标题页，连标题一起留在前言里
    expect(r.chapters.map((c) => [c.title, c.paragraphs.map((p) => p.text)])).toEqual([
      ['前言', ['TO THE BOOK', 'AUTHOR', 'One of the great books.', 'Second line.', 'Third line.']],
      ['The Window', ['The Window']],
      ['Chapter 1', ['Body.', 'Tail one.', 'Tail two.', 'Tail three.']],
      ['Time Passes', ['Time Passes']],
      ['Chapter 2', ['More.']]
    ])
    expect(r.chapters.map((c) => c.index)).toEqual([0, 1, 2, 3, 4])
  })
})
