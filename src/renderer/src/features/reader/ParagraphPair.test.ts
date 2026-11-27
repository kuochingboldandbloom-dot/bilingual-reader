// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ParagraphPair from './ParagraphPair.vue'

describe('ParagraphPair', () => {
  it('loading：显示骨架，原文可见，不显示译文', () => {
    const w = mount(ParagraphPair, { props: { original: 'Hello.', state: 'loading' } })
    expect(w.find('.sk').exists()).toBe(true)
    expect(w.find('.original').text()).toBe('Hello.')
    expect(w.find('.tb-text').exists()).toBe(false)
  })

  it('ready：显示译文与注释列表', () => {
    const w = mount(ParagraphPair, {
      props: {
        original: 'Hello.',
        state: 'ready',
        translation: {
          translation: '你好。',
          notes: [{ term: 'Hello', note: '问候语' }],
          model: 'm',
          promptVersion: 2
        }
      }
    })
    expect(w.find('.tb-text').text()).toBe('你好。')
    expect(w.findAll('.tb-notes li')).toHaveLength(1)
    expect(w.text()).toContain('〔1〕Hello')
    expect(w.text()).toContain('问候语')
  })

  it('error：显示原因，点击重试触发 retry 事件', async () => {
    const w = mount(ParagraphPair, {
      props: { original: 'Hello.', state: 'error', errorMessage: 'HTTP 500' }
    })
    expect(w.text()).toContain('翻译失败（HTTP 500）')
    await w.find('.tb-retry').trigger('click')
    expect(w.emitted('retry')).toHaveLength(1)
  })

  it('idle：有占位文案时显示占位', () => {
    const w = mount(ParagraphPair, {
      props: { original: 'Hello.', state: 'idle', placeholder: '尚未配置模型' }
    })
    expect(w.find('.tb-idle').text()).toBe('尚未配置模型')
  })

  it('idle：没有占位文案时译文区为空', () => {
    const w = mount(ParagraphPair, { props: { original: 'Hello.', state: 'idle' } })
    expect(w.find('.tb-idle').exists()).toBe(false)
    expect(w.find('.tb').text()).toBe('')
  })
})
