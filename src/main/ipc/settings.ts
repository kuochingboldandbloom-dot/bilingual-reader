import { ipcMain, shell } from 'electron'
import { IPC } from '@shared/ipc-contract'
import type { ConnectionTestForm, Settings, SettingsPatch, SettingsStatus, SettingsView } from '@shared/types'
import { maskKey } from '@shared/settingsForm'
import { loadSettings, saveSettings, settingsPath } from '../services/settingsFile'
import { testConnection } from '../services/connectionTest'
import type { SecretStore } from '../services/secretStore'
import type { TranslationCache } from '../services/translationCache'
import { wrap } from './wrap'

export interface SettingsDeps {
  userDataPath: string
  secrets: SecretStore
  cache: TranslationCache
  /** 主题变化时同步窗口原生主题（标题栏颜色） */
  onThemeChange?: (theme: Settings['reader']['theme']) => void
}

const statusOf = (deps: SettingsDeps): SettingsStatus => {
  const llm = loadSettings(deps.userDataPath, deps.secrets).llm
  return {
    configured: llm.apiKey.trim().length > 0,
    model: llm.model,
    concurrency: llm.concurrency,
    settingsPath: settingsPath(deps.userDataPath)
  }
}

/** 设置页看到的配置：密钥只给掩码 */
const toView = (deps: SettingsDeps): SettingsView => {
  const s = loadSettings(deps.userDataPath, deps.secrets)
  const { apiKey, ...llm } = s.llm
  return {
    llm,
    hasApiKey: apiKey.length > 0,
    apiKeyMasked: maskKey(apiKey),
    reader: s.reader,
    settingsPath: settingsPath(deps.userDataPath),
    secureStorage: deps.secrets.available
  }
}

/** 每次调用现读 settings，用户改完不用重启 */
export function registerSettingsHandlers(deps: SettingsDeps): void {
  ipcMain.handle(IPC.SETTINGS_STATUS, () => wrap(() => statusOf(deps)))
  ipcMain.handle(IPC.SETTINGS_GET, () => wrap(() => toView(deps)))
  ipcMain.handle(IPC.SETTINGS_SAVE, (_e, patch: SettingsPatch) =>
    wrap(() => {
      const saved = saveSettings(deps.userDataPath, patch, deps.secrets)
      deps.onThemeChange?.(saved.reader.theme)
      return toView(deps)
    })
  )
  ipcMain.handle(IPC.SETTINGS_TEST, (_e, form: ConnectionTestForm) =>
    wrap(() => {
      const apiKey =
        form.apiKey?.trim() || loadSettings(deps.userDataPath, deps.secrets).llm.apiKey
      return testConnection({ ...form, apiKey })
    })
  )
  ipcMain.handle(IPC.CACHE_STATS, () => wrap(() => deps.cache.stats()))
  ipcMain.handle(IPC.CACHE_CLEAR, () => wrap(() => deps.cache.clear()))
  ipcMain.handle(IPC.SHELL_OPEN_USERDATA, () => wrap(() => shell.openPath(deps.userDataPath)))
}
