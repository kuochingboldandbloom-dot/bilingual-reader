import type { ChapterRequest, TranslateRequest, TranslateResult } from '@shared/ipc-contract'
import type {
  BookMeta,
  CacheStats,
  Chapter,
  ConnectionTestForm,
  ConnectionTestResult,
  ListModelsForm,
  SettingsPatch,
  SettingsStatus,
  SettingsView
} from '@shared/types'
import { unwrap } from './guard'

export const bookApi = {
  open: (): Promise<BookMeta | null> => unwrap(window.api.book.open()),
  getChapter: (req: ChapterRequest): Promise<Chapter> => unwrap(window.api.book.getChapter(req))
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
  openUserData: (): Promise<void> => unwrap(window.api.shell.openUserData())
}
