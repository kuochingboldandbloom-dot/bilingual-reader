import type { ReaderSettings } from '@shared/types'
import { lineHeightOf, resolveTheme } from '@shared/appearance'

/** 外观只落在这四个东西上：换肤 = 换 data-palette，主题 = 换 data-theme，排版 = 两个 CSS 变量 */
export function applyAppearance(root: HTMLElement, reader: ReaderSettings, systemDark: boolean): void {
  root.dataset.palette = reader.palette
  root.dataset.theme = resolveTheme(reader.theme, systemDark)
  root.style.setProperty('--font-size-body', `${reader.fontSize}px`)
  root.style.setProperty('--line-height-body', String(lineHeightOf(reader.lineSpacing)))
}

/** 系统是否为深色；测试环境没有 matchMedia 时按浅色 */
export function systemPrefersDark(): boolean {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
}
