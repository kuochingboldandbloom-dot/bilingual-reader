import type { ChapterRequest, TranslateRequest, TranslateResult } from '@shared/ipc-contract'
import type {
  BookMeta,
  BookOpenResult,
  CacheStats,
  Chapter,
  ConnectionTestForm,
  ConnectionTestResult,
  ListModelsForm,
  ReadingProgress,
  SettingsPatch,
  SettingsStatus,
  SettingsView,
  ShelfEntry,
  ShelfInfo
} from '@shared/types'
import { unwrap } from './guard'

export const bookApi = {
  importBook: (): Promise<BookOpenResult | null> => unwrap(window.api.book.import()),
  getChapter: (req: ChapterRequest): Promise<Chapter> => unwrap(window.api.book.getChapter(req))
}

export const shelfApi = {
  list: (): Promise<ShelfEntry[]> => unwrap(window.api.shelf.list()),
  info: (): Promise<ShelfInfo> => unwrap(window.api.shelf.info()),
  open: (bookId: string): Promise<BookMeta> => unwrap(window.api.shelf.open({ bookId })),
  relocate: (bookId: string): Promise<ShelfEntry | null> =>
    unwrap(window.api.shelf.relocate({ bookId })),
  remove: (bookId: string): Promise<ShelfEntry[]> => unwrap(window.api.shelf.remove({ bookId })),
  saveProgress: (bookId: string, progress: ReadingProgress): Promise<void> =>
    unwrap(window.api.shelf.saveProgress({ bookId, progress }))
}

export const translateApi = {
  paragraph: (req: TranslateRequest): Promise<TranslateResult> =>
    unwrap(window.api.translate.paragraph(req))
}

export const settingsApi = {
  status: (): Promise<SettingsStatus> => unwrap(window.api.settings.status()),
  get: (): Promise<SettingsView> => unwrap(window.api.settings.get()),
  save: (patch: SettingsPatch): Promise<SettingsView> => unwrap(window.api.settings.save(patch)),
  test: (form: ConnectionTestForm): Promise<ConnectionTestResult> =>
    unwrap(window.api.settings.test(form)),
  listModels: (form: ListModelsForm): Promise<string[]> =>
    unwrap(window.api.settings.listModels(form))
}

export const cacheApi = {
  stats: (): Promise<CacheStats> => unwrap(window.api.cache.stats()),
  clear: (): Promise<void> => unwrap(window.api.cache.clear())
}

export const shellApi = {
  openUserData: (): Promise<void> => unwrap(window.api.shell.openUserData()),
  openLibrary: (): Promise<void> => unwrap(window.api.shell.openLibrary())
}
