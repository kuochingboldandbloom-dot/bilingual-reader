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

/**
 * XHTML → 正文块。标题块只做锚点和退路切章依据，不进正文；
 * 块级元素一块；容器没有块级子元素就整体一块，有就递归、直接文本单独一块。
 */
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
          // 按行拆开，标签保留（引用块里的诗行拆开后还得认得出是引用块）
          el.innerHTML.split(/<br\s*\/?>/i).forEach((part) => push(tag, parse(part).text, []))
        } else push(tag, el.text, idsOf(el))
        continue
      }
      if (CONTAINERS.has(tag)) {
        const hasBlockChild = el.childNodes.some(isBlockish)
        if (!hasBlockChild) {
          push('div', el.text, idsOf(el))
          continue
        }
        if (tag !== 'body')
          push(
            'div',
            el.childNodes
              .filter((c) => !isEl(c))
              .map((c) => c.text)
              .join(' '),
            idsOf(el)
          )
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
