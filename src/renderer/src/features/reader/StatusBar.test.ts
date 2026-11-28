// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import StatusBar from './StatusBar.vue'

const base = {
  done: 1,
  total: 3,
  model: 'deepseek-flash',
  busy: true,
  configured: true
}

describe('StatusBar', () => {
  it('未配置时提供「去设置」入口', () => {
    const w = mount(StatusBar, { props: { ...base, configured: false, cached: 0 } })
    expect(w.text().replace(/\s+/g, ' ')).toBe('尚未配置模型 去设置')
    void w.find('button').trigger('click')
    expect(w.emitted('openSettings')).toHaveLength(1)
  })
  it('进行中显示进度；有缓存命中时附带数量', () => {
    expect(mount(StatusBar, { props: { ...base, cached: 0 } }).text()).toBe(
      '已译 1 / 3 段 · deepseek-flash'
    )
    expect(mount(StatusBar, { props: { ...base, cached: 2 } }).text()).toBe(
      '已译 1 / 3 段 · 缓存 2 · deepseek-flash'
    )
  })
  it('全部完成显示完成文案；无命中不显示缓存', () => {
    const done = { ...base, done: 3, busy: false }
    expect(mount(StatusBar, { props: { ...done, cached: 3 } }).text()).toBe(
      '本章翻译完成 · 缓存 3 段 · deepseek-flash'
    )
    expect(mount(StatusBar, { props: { ...done, cached: 0 } }).text()).toBe(
      '本章翻译完成 · deepseek-flash'
    )
  })
})
