import { ipcMain } from 'electron'
import { IPC, type TranslateRequest } from '@shared/ipc-contract'
import type { LlmSettings } from '@shared/types'
import { appError } from '@shared/errors'
import { translateParagraph } from '../services/llmClient'
import { wrap } from './wrap'

/** 每次调用现读 settings，用户改完 settings.json 不用重启 */
export function registerTranslateHandlers(getSettings: () => LlmSettings): void {
  ipcMain.handle(IPC.TRANSLATE_PARAGRAPH, (_e, req: TranslateRequest) =>
    wrap(async () => {
      const settings = getSettings()
      if (!settings.apiKey.trim()) throw appError('CONFIG', '尚未配置 API Key')
      return translateParagraph(req, settings)
    })
  )
}
