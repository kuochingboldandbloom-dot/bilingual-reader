import type {
  BookMeta,
  BookOpenResult,
  CacheStats,
  Chapter,
  ConnectionTestForm,
  ConnectionTestResult,
  ListModelsForm,
  ReadingProgress,
  Result,
  SettingsPatch,
  SettingsStatus,
  SettingsView,
  ShelfEntry,
  ShelfInfo,
  Translation
} from './types'

export const IPC = {
  DIALOG_IMPORT_BOOK: 'dialog:importBook',
  BOOK_GET_CHAPTER: 'book:getChapter',
  TRANSLATE_PARAGRAPH: 'translate:paragraph',
  SETTINGS_STATUS: 'settings:status',
  SETTINGS_GET: 'settings:get',
  SETTINGS_SAVE: 'settings:save',
  SETTINGS_TEST: 'settings:testConnection',
  SETTINGS_LIST_MODELS: 'settings:listModels',
  CACHE_STATS: 'cache:stats',
  CACHE_CLEAR: 'cache:clear',
  SHELL_OPEN_USERDATA: 'shell:openUserData',
  SHELF_LIST: 'shelf:list',
  SHELF_INFO: 'shelf:info',
  SHELF_OPEN: 'shelf:open',
  SHELF_RELOCATE: 'shelf:relocate',
  SHELF_REMOVE: 'shelf:remove',
  SHELF_SAVE_PROGRESS: 'shelf:saveProgress',
  SHELL_OPEN_LIBRARY: 'shell:openLibrary'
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
export interface ShelfIdRequest {
  bookId: string
}
export interface SaveProgressRequest extends ShelfIdRequest {
  progress: ReadingProgress
}

/** translate:paragraph 的出参；cached=true 表示来自本地缓存、未调用模型 */
export type TranslateResult = Translation & { cached: boolean }

/** 渲染进程可用的全部能力。apiKey 永远不在这里出现（设置页只拿掩码）。 */
export interface AppApi {
  book: {
    /** 导入：复制进书库并登记到书架；取消返回 null */
    import: () => Promise<Result<BookOpenResult | null>>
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
  shelf: {
    list: () => Promise<Result<ShelfEntry[]>>
    info: () => Promise<Result<ShelfInfo>>
    open: (req: ShelfIdRequest) => Promise<Result<BookMeta>>
    relocate: (req: ShelfIdRequest) => Promise<Result<ShelfEntry | null>>
    remove: (req: ShelfIdRequest) => Promise<Result<ShelfEntry[]>>
    saveProgress: (req: SaveProgressRequest) => Promise<Result<void>>
  }
  shell: {
    openUserData: () => Promise<Result<void>>
    openLibrary: () => Promise<Result<void>>
  }
}
