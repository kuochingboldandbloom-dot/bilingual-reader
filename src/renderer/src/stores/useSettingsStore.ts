import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type {
  AppError,
  CacheStats,
  ConnectionTestForm,
  ListModelsForm,
  SettingsPatch,
  SettingsView,
  ThemeMode
} from '@shared/types'
import { FONT_MAX, FONT_MIN, resolveTheme } from '@shared/appearance'
import { hostOf } from '@shared/settingsForm'
import { cacheApi, settingsApi } from '@renderer/api'
import { applyAppearance, systemPrefersDark } from '@renderer/features/settings/appearance'
import { useReaderStore } from './useReaderStore'

/** 设置页状态：配置（只有掩码）、面板开关、缓存统计、测试连接结果、保存中的错误 */
export const useSettingsStore = defineStore('settings', () => {
  const view = ref<SettingsView | null>(null)
  const open = ref(false)
  const cache = ref<CacheStats | null>(null)
  const saving = ref(false)
  const error = ref<string | null>(null)
  const testState = ref<'idle' | 'running' | 'ok' | 'error'>('idle')
  const testMessage = ref('')

  /** 当前配置那家服务（按 baseUrl 主机名）有没有 key */
  const configured = computed(() => {
    const v = view.value
    return !!v && !!v.keyMasks[hostOf(v.llm.baseUrl)]
  })
  const reader = computed(() => view.value?.reader)
  const isDark = computed(
    () => !!reader.value && resolveTheme(reader.value.theme, systemPrefersDark()) === 'dark'
  )

  function apply(): void {
    if (view.value)
      applyAppearance(document.documentElement, view.value.reader, systemPrefersDark())
  }

  async function load(): Promise<void> {
    try {
      view.value = await settingsApi.get()
      error.value = null
    } catch (e) {
      error.value = (e as AppError).message
      return
    }
    apply()
    await loadCache()
  }

  async function loadCache(): Promise<void> {
    cache.value = await cacheApi.stats()
  }

  async function save(patch: SettingsPatch): Promise<void> {
    saving.value = true
    error.value = null
    try {
      view.value = await settingsApi.save(patch)
      apply()
      // 阅读页的并发数 / 模型名来自 settings:status，保存后刷新
      await useReaderStore().loadSettings()
    } catch (e) {
      error.value = (e as AppError).message
      throw e
    } finally {
      saving.value = false
    }
  }

  async function test(form: ConnectionTestForm): Promise<void> {
    testState.value = 'running'
    testMessage.value = ''
    try {
      const r = await settingsApi.test(form)
      testState.value = 'ok'
      testMessage.value = `连接成功 · ${r.model} · ${r.ms} ms`
    } catch (e) {
      testState.value = 'error'
      testMessage.value = (e as AppError).message
    }
  }

  async function clearCache(): Promise<void> {
    await cacheApi.clear()
    await loadCache()
  }

  /** 主机名 → 拉取过的模型列表（只存内存，重开程序清空） */
  const modelsByHost = ref<Record<string, string[]>>({})
  const modelsState = ref<'idle' | 'loading' | 'done' | 'error'>('idle')
  const modelsMessage = ref('')

  /** 某个服务已保存 key 的掩码（按表单里的地址查，切预设立刻变） */
  const keyMask = (baseUrl: string): string => view.value?.keyMasks[hostOf(baseUrl)] ?? ''
  const modelsFor = (baseUrl: string): string[] => modelsByHost.value[hostOf(baseUrl)] ?? []
  /** 这家服务有没有拉过列表（失败也算，避免自动拉取反复重试） */
  const modelsTriedByHost = ref<Record<string, boolean>>({})
  const modelsTried = (baseUrl: string): boolean => !!modelsTriedByHost.value[hostOf(baseUrl)]

  /** 从服务的 /models 拉列表；失败只记原因，不影响手动输入 */
  async function listModels(form: ListModelsForm): Promise<void> {
    const host = hostOf(form.baseUrl)
    modelsTriedByHost.value = { ...modelsTriedByHost.value, [host]: true }
    modelsState.value = 'loading'
    modelsMessage.value = ''
    try {
      const list = await settingsApi.listModels({
        baseUrl: form.baseUrl,
        apiKey: form.apiKey?.trim() ?? ''
      })
      modelsByHost.value = { ...modelsByHost.value, [host]: list }
      modelsState.value = 'done'
      modelsMessage.value = list.length
        ? `已拉取 ${list.length} 个模型`
        : '服务返回了空列表，请手动输入'
    } catch (e) {
      modelsState.value = 'error'
      modelsMessage.value = (e as AppError).message
    }
  }

  async function zoom(delta: number): Promise<void> {
    const cur = reader.value?.fontSize ?? 17
    const next = Math.min(FONT_MAX, Math.max(FONT_MIN, cur + delta))
    if (next === cur) return
    await save({ reader: { fontSize: next } })
  }

  /** 浅 ↔ 深；跟随系统时按当前实际显示的那个取反 */
  async function toggleTheme(): Promise<void> {
    await save({ reader: { theme: isDark.value ? 'light' : 'dark' } })
  }

  async function setTheme(mode: ThemeMode): Promise<void> {
    if (mode === reader.value?.theme) return
    await save({ reader: { theme: mode } })
  }

  return {
    view,
    open,
    cache,
    saving,
    error,
    testState,
    testMessage,
    configured,
    reader,
    isDark,
    load,
    loadCache,
    save,
    test,
    clearCache,
    modelsState,
    modelsMessage,
    keyMask,
    modelsFor,
    modelsTried,
    listModels,
    zoom,
    toggleTheme,
    setTheme
  }
})
