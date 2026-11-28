import type {
  BookMeta,
  CacheStats,
  Chapter,
  ConnectionTestForm,
  ConnectionTestResult,
  ListModelsForm,
  Result,
  SettingsPatch,
  SettingsStatus,
  SettingsView,
  Translation
} from './types'

export const IPC = {
  DIALOG_OPEN_BOOK: 'dialog:openBook',
  BOOK_GET_CHAPTER: 'book:getChapter',
  TRANSLATE_PARAGRAPH: 'translate:paragraph',
  SETTINGS_STATUS: 'settings:status',
  SETTINGS_GET: 'settings:get',
  SETTINGS_SAVE: 'settings:save',
  SETTINGS_TEST: 'settings:testConnection',
  SETTINGS_LIST_MODELS: 'settings:listModels',
  CACHE_STATS: 'cache:stats',
  CACHE_CLEAR: 'cache:clear',
  SHELL_OPEN_USERDATA: 'shell:openUserData'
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

/** translate:paragraph 的出参；cached=true 表示来自本地缓存、未调用模型 */
export type TranslateResult = Translation & { cached: boolean }

/** 渲染进程可用的全部能力。apiKey 永远不在这里出现（设置页只拿掩码）。 */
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
    get: () => Promise<Result<SettingsView>>
    save: (patch: SettingsPatch) => Promise<Result<SettingsView>>
    test: (form: ConnectionTestForm) => Promise<Result<ConnectionTestResult>>
    listModels: (form: ListModelsForm) => Promise<Result<string[]>>
  }
  cache: {
    stats: () => Promise<Result<CacheStats>>
    clear: () => Promise<Result<void>>
  }
  shell: {
    openUserData: () => Promise<Result<void>>
  }
}
