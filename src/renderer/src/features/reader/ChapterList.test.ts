// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ChapterList from './ChapterList.vue'
import type { ChapterMeta } from '@shared/types'

describe('ChapterList', () => {
  const chapters: ChapterMeta[] = [
    { index: 0, title: '前言', paragraphCount: 2, kind: 'front' },
    { index: 1, title: 'Chapter 1', paragraphCount: 9 }
  ]

  it('前言章带 front 样式且不显示序号；正文章按 index+1 显示序号', () => {
    const items = mount(ChapterList, { props: { chapters, current: 1 } }).findAll('.toc-item')
    expect(items[0].classes()).toContain('front')
    expect(items[0].find('.toc-no').text()).toBe('')
    expect(items[0].find('.toc-title').text()).toBe('前言')
    expect(items[1].classes()).not.toContain('front')
    expect(items[1].find('.toc-no').text()).toBe('2')
    expect(items[1].classes()).toContain('active')
  })

  it('前言章当前时也高亮；点击任意项发出 select', async () => {
    const w = mount(ChapterList, { props: { chapters, current: 0 } })
    const items = w.findAll('.toc-item')
    expect(items[0].classes()).toContain('active')
    await items[0].trigger('click')
    await items[1].trigger('click')
    expect(w.emitted('select')).toEqual([[0], [1]])
  })

  it('没有 kind 的纯 TXT 书：序号从 1 连续编号', () => {
    const plain: ChapterMeta[] = [
      { index: 0, title: 'Ch1', paragraphCount: 3 },
      { index: 1, title: 'Ch2', paragraphCount: 1 }
    ]
    const nos = mount(ChapterList, { props: { chapters: plain, current: 0 } })
      .findAll('.toc-no')
      .map((n) => n.text())
    expect(nos).toEqual(['1', '2'])
  })
})
