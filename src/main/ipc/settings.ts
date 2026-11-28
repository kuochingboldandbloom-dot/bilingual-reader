import { ipcMain, shell } from 'electron'
import { IPC } from '@shared/ipc-contract'
import type {
  ConnectionTestForm,
  ListModelsForm,
  Settings,
  SettingsPatch,
  SettingsStatus,
  SettingsView
} from '@shared/types'
import {
  keyFor,
  keyMasks,
  loadSettings,
  saveSettings,
  settingsPath
} from '../services/settingsFile'
import { testConnection } from '../services/connectionTest'
import { listModels } from '../services/modelList'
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

/** 设置页看到的配置：密钥只给掩码，按接口主机名分组 */
const toView = (deps: SettingsDeps): SettingsView => {
  const s = loadSettings(deps.userDataPath, deps.secrets)
  const { baseUrl, model, temperature, timeoutMs, concurrency } = s.llm
  return {
    llm: { baseUrl, model, temperature, timeoutMs, concurrency },
    reader: s.reader,
    settingsPath: settingsPath(deps.userDataPath),
    secureStorage: deps.secrets.available,
    keyMasks: keyMasks(deps.userDataPath, deps.secrets)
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
  /** 表单 key 留空 → 用该服务（按 baseUrl 主机名）已保存的那把 */
  const resolveKey = (form: ConnectionTestForm | ListModelsForm): string =>
    form.apiKey?.trim() || keyFor(deps.userDataPath, deps.secrets, form.baseUrl)
  ipcMain.handle(IPC.SETTINGS_TEST, (_e, form: ConnectionTestForm) =>
    wrap(() => testConnection({ ...form, apiKey: resolveKey(form) }))
  )
  ipcMain.handle(IPC.SETTINGS_LIST_MODELS, (_e, form: ListModelsForm) =>
    wrap(() => listModels(form.baseUrl, resolveKey(form)))
  )
  ipcMain.handle(IPC.CACHE_STATS, () => wrap(() => deps.cache.stats()))
  ipcMain.handle(IPC.CACHE_CLEAR, () => wrap(() => deps.cache.clear()))
  ipcMain.handle(IPC.SHELL_OPEN_USERDATA, () => wrap(() => shell.openPath(deps.userDataPath)))
}
