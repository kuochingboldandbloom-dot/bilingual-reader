import type { BookMeta, Chapter, Result, SettingsStatus, Translation } from './types'

/** translate:paragraph 的出参；cached=true 表示来自本地缓存、未调用模型 */
export type TranslateResult = Translation & { cached: boolean }

export const IPC = {
  DIALOG_OPEN_BOOK: 'dialog:openBook',
  BOOK_GET_CHAPTER: 'book:getChapter',
  TRANSLATE_PARAGRAPH: 'translate:paragraph',
  SETTINGS_STATUS: 'settings:status',
  SETTINGS_SHOW_FILE: 'settings:showFile'
} as const

export interface TranslateRequest {
  bookId: string
  bookTitle: string
  chapterIndex: number
  chapterTitle: string
  paragraphIndex: number
  text: string
  /** 上一段末尾 ≤ 200 字符，首段为 '' */
  prevTail: string
}

export interface ChapterRequest {
  bookId: string
  chapterIndex: number
}

/** 渲染进程可用的全部能力。apiKey 永远不在这里出现。 */
export interface AppApi {
  book: {
    open: () => Promise<Result<BookMeta | null>>
    getChapter: (req: ChapterRequest) => Promise<Result<Chapter>>
  }
  translate: {
    paragraph: (req: TranslateRequest) => Promise<Result<TranslateResult>>
  }
  settings: {
    status: () => Promise<Result<SettingsStatus>>
    showFile: () => Promise<Result<void>>
  }
}
