import { ipcMain, shell } from 'electron'
import { IPC } from '@shared/ipc-contract'
import { loadSettings, settingsPath } from '../services/settingsFile'
import { wrap } from './wrap'

export function registerSettingsHandlers(userDataPath: string): void {
  ipcMain.handle(IPC.SETTINGS_STATUS, () =>
    wrap(() => {
      const llm = loadSettings(userDataPath).llm
      return {
        configured: llm.apiKey.trim().length > 0,
        model: llm.model,
        concurrency: llm.concurrency,
        settingsPath: settingsPath(userDataPath)
      }
    })
  )
  ipcMain.handle(IPC.SETTINGS_SHOW_FILE, () =>
    wrap(() => shell.showItemInFolder(settingsPath(userDataPath)))
  )
}
