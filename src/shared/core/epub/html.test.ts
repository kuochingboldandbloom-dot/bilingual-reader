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
    expect(
      docToBlocks(
        xhtml('<p id="a">line one<br/>line two<br>line three</p><div><span id="s">Deep <b>text</b></span></div>')
      )
    ).toEqual([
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
