import type { ChapterRequest, TranslateRequest, TranslateResult } from '@shared/ipc-contract'
import type { BookMeta, Chapter, SettingsStatus } from '@shared/types'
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
  showFile: (): Promise<void> => unwrap(window.api.settings.showFile())
}
