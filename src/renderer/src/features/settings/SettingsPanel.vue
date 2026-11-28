<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { LineSpacing, PaletteId, SettingsPatch, ThemeMode } from '@shared/types'
import { FONT_MAX, FONT_MIN, LINE_SPACINGS, PALETTES, THEMES } from '@shared/appearance'
import {
  LLM_PRESETS,
  MANUAL_MODEL,
  applyPreset,
  formatBytes,
  modelOptions,
  presetIdOf,
  type PresetId
} from '@shared/settingsForm'
import { shellApi } from '@renderer/api'
import { useSettingsStore } from '@renderer/stores/useSettingsStore'

const emit = defineEmits<{ close: [] }>()
const settings = useSettingsStore()

/** 模型表单是本地副本，点「保存」才提交；阅读 / 数据区的操作即时生效 */
const form = reactive({
  baseUrl: '',
  model: '',
  apiKey: '',
  temperature: 0.3,
  timeoutMs: 30000,
  concurrency: 4
})
watch(
  () => settings.view?.llm,
  (llm) => {
    if (llm) Object.assign(form, llm)
  },
  { immediate: true }
)

const presetId = computed(() => presetIdOf(form.baseUrl))
const preset = computed(() => LLM_PRESETS.find((p) => p.id === presetId.value))
function onPreset(id: string): void {
  manual.value = false
  Object.assign(form, applyPreset(form, id as PresetId))
}

/** 这家服务（按表单里的地址）已保存 key 的掩码；切预设立刻变 */
const savedKeyMask = computed(() => settings.keyMask(form.baseUrl))
/** 下拉候选 = 预设静态 ∪ 该服务拉取过的 */
const modelList = computed(() => modelOptions(preset.value, settings.modelsFor(form.baseUrl)))
/** 用户主动选了「手动输入…」；切预设时重置 */
const manual = ref(false)
/** 下拉当前值：表单模型在候选里且没选手动就是它，否则显示「手动输入…」 */
const modelSelect = computed({
  get: () =>
    !manual.value && modelList.value.some((m) => m.id === form.model.trim())
      ? form.model.trim()
      : MANUAL_MODEL,
  set: (id: string) => {
    manual.value = id === MANUAL_MODEL
    if (id !== MANUAL_MODEL) form.model = id
  }
})
const manualMode = computed(() => modelSelect.value === MANUAL_MODEL)
const modelsHint = computed(() => settings.modelsMessage || preset.value?.modelHint || '')
async function fetchModels(): Promise<void> {
  await settings.listModels({ baseUrl: form.baseUrl, apiKey: form.apiKey })
}
/**
 * 预设没有固定模型表（方舟 / Ollama / 自定义）且这家服务存过 key → 自动拉一次，
 * 免得每次都要先点「拉取列表」。拉过（含失败）就不再自动拉。
 */
function autoFetch(): void {
  if (!preset.value || preset.value.models.length > 0) return
  if (!savedKeyMask.value || settings.modelsTried(form.baseUrl)) return
  void fetchModels()
}
watch(presetId, autoFetch, { immediate: true })

const toInt = (v: string | number): number => Math.trunc(Number(v))

async function save(): Promise<void> {
  const patch: SettingsPatch = {
    llm: {
      baseUrl: form.baseUrl,
      model: form.model,
      temperature: Number(form.temperature),
      timeoutMs: toInt(form.timeoutMs),
      concurrency: toInt(form.concurrency)
    }
  }
  if (form.apiKey.trim()) patch.apiKey = form.apiKey
  try {
    await settings.save(patch)
    emit('close')
  } catch {
    // 原因已写进 settings.error，面板里显示
  }
}

async function runTest(): Promise<void> {
  await settings.test({
    baseUrl: form.baseUrl,
    model: form.model,
    temperature: Number(form.temperature),
    timeoutMs: toInt(form.timeoutMs),
    apiKey: form.apiKey
  })
}

const setLineSpacing = (id: LineSpacing): void => {
  void settings.save({ reader: { lineSpacing: id } })
}
const setTheme = (id: ThemeMode): void => {
  void settings.setTheme(id)
}
const setPalette = (id: PaletteId): void => {
  if (id !== settings.reader?.palette) void settings.save({ reader: { palette: id } })
}

const confirmClear = ref(false)
let confirmTimer: number | undefined
async function clearCache(): Promise<void> {
  if (!confirmClear.value) {
    confirmClear.value = true
    confirmTimer = window.setTimeout(() => {
      confirmClear.value = false
    }, 3000)
    return
  }
  window.clearTimeout(confirmTimer)
  confirmClear.value = false
  await settings.clearCache()
}

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') emit('close')
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.clearTimeout(confirmTimer)
})
</script>

<template>
  <div class="sp-mask" @click.self="emit('close')">
    <aside class="sp-panel" role="dialog" aria-label="设置">
      <header class="sp-head">
        <h2>设置</h2>
        <button type="button" class="sp-btn" title="关闭（Esc）" @click="emit('close')">
          关闭
        </button>
      </header>

      <div class="sp-body">
        <p v-if="settings.error" class="sp-error" role="alert">{{ settings.error }}</p>

        <section class="sp-section">
          <h3>模型</h3>
          <label class="sp-field">
            <span>服务预设</span>
            <select
              :value="presetId"
              data-testid="preset"
              @change="onPreset(($event.target as HTMLSelectElement).value)"
            >
              <option v-for="p in LLM_PRESETS" :key="p.id" :value="p.id">{{ p.label }}</option>
            </select>
          </label>
          <label class="sp-field">
            <span>接口地址 baseUrl</span>
            <input
              v-model="form.baseUrl"
              data-testid="baseurl"
              type="text"
              spellcheck="false"
              placeholder="https://api.deepseek.com"
            />
          </label>
          <div class="sp-field">
            <span>模型名</span>
            <div class="sp-model">
              <select v-model="modelSelect" data-testid="model-select">
                <option v-for="m in modelList" :key="m.id" :value="m.id">
                  {{ m.id }}{{ m.note ? ` · ${m.note}` : '' }}
                </option>
                <option :value="MANUAL_MODEL">手动输入…</option>
              </select>
              <input
                v-if="manualMode"
                v-model="form.model"
                data-testid="model"
                type="text"
                spellcheck="false"
                placeholder="填模型名 / 接入点 ID"
              />
              <button
                type="button"
                class="sp-btn"
                data-testid="fetch-models"
                :disabled="settings.modelsState === 'loading'"
                @click="fetchModels"
              >
                {{ settings.modelsState === 'loading' ? '拉取中…' : '拉取列表' }}
              </button>
            </div>
          </div>
          <p
            v-if="modelsHint"
            class="sp-hint sp-under"
            :class="{
              'sp-test': settings.modelsState === 'error',
              error: settings.modelsState === 'error'
            }"
          >
            {{ modelsHint }}
          </p>
          <label class="sp-field">
            <span>API Key</span>
            <input
              v-model="form.apiKey"
              data-testid="apikey"
              type="password"
              spellcheck="false"
              autocomplete="off"
              :placeholder="savedKeyMask ? '留空则不修改' : '粘贴这家服务的 key'"
            />
          </label>
          <p v-if="preset?.keyHint || savedKeyMask" class="sp-hint sp-under">
            <template v-if="savedKeyMask">这家服务已保存：{{ savedKeyMask }}。</template>
            {{ preset?.keyHint }}
          </p>
          <p class="sp-hint">
            每家服务各存一把 key，互不覆盖。密钥只存本机，{{
              settings.view?.secureStorage
                ? '经系统加密后写入 settings.json'
                : '以明文写入 settings.json（本机不支持系统加密）'
            }}。
          </p>
          <div class="sp-row">
            <label class="sp-field sp-sm">
              <span>温度</span>
              <input v-model="form.temperature" type="number" step="0.1" min="0" max="2" />
            </label>
            <label class="sp-field sp-sm">
              <span>超时 ms</span>
              <input v-model="form.timeoutMs" type="number" step="1000" min="1000" max="120000" />
            </label>
            <label class="sp-field sp-sm">
              <span>并发数</span>
              <input v-model="form.concurrency" type="number" step="1" min="1" max="8" />
            </label>
          </div>
          <div class="sp-actions">
            <button
              type="button"
              class="sp-btn"
              :disabled="settings.testState === 'running'"
              @click="runTest"
            >
              {{ settings.testState === 'running' ? '测试中…' : '测试连接' }}
            </button>
            <button
              type="button"
              class="sp-btn sp-primary"
              data-testid="save"
              :disabled="settings.saving"
              @click="save"
            >
              {{ settings.saving ? '保存中…' : '保存模型设置' }}
            </button>
          </div>
          <p v-if="settings.testMessage" class="sp-test" :class="settings.testState" role="status">
            {{ settings.testMessage }}
          </p>
        </section>

        <section class="sp-section">
          <h3>阅读</h3>
          <div class="sp-field">
            <span>字号</span>
            <div class="sp-seg">
              <button
                type="button"
                class="sp-btn"
                :disabled="(settings.reader?.fontSize ?? 17) <= FONT_MIN"
                @click="settings.zoom(-1)"
              >
                A−
              </button>
              <span class="sp-value">{{ settings.reader?.fontSize ?? 17 }}px</span>
              <button
                type="button"
                class="sp-btn"
                :disabled="(settings.reader?.fontSize ?? 17) >= FONT_MAX"
                @click="settings.zoom(1)"
              >
                A+
              </button>
            </div>
          </div>
          <div class="sp-field">
            <span>行距</span>
            <div class="sp-seg">
              <button
                v-for="s in LINE_SPACINGS"
                :key="s.id"
                type="button"
                class="sp-btn"
                :class="{ on: settings.reader?.lineSpacing === s.id }"
                @click="setLineSpacing(s.id)"
              >
                {{ s.label }}
              </button>
            </div>
          </div>
          <div class="sp-field">
            <span>主题</span>
            <div class="sp-seg">
              <button
                v-for="t in THEMES"
                :key="t.id"
                type="button"
                class="sp-btn"
                :class="{ on: settings.reader?.theme === t.id }"
                @click="setTheme(t.id)"
              >
                {{ t.label }}
              </button>
            </div>
          </div>
          <div class="sp-field">
            <span>色卡</span>
            <div class="sp-seg sp-grow">
              <button
                v-for="p in PALETTES"
                :key="p.id"
                type="button"
                class="sp-btn"
                :class="{ on: settings.reader?.palette === p.id }"
                :title="p.hint"
                @click="setPalette(p.id)"
              >
                {{ p.label }}
                <small>{{ p.hint }}</small>
              </button>
            </div>
          </div>
        </section>

        <section class="sp-section">
          <h3>数据</h3>
          <p class="sp-hint">
            译文缓存 {{ settings.cache?.count ?? 0 }} 条 ·
            {{ formatBytes(settings.cache?.bytes ?? 0) }}。清空后再次打开的书会重新翻译。
          </p>
          <div class="sp-actions">
            <button type="button" class="sp-btn" data-testid="clear-cache" @click="clearCache">
              {{ confirmClear ? '确认清空？' : '清空缓存' }}
            </button>
            <button type="button" class="sp-btn" @click="shellApi.openUserData()">
              打开数据文件夹
            </button>
          </div>
          <p class="sp-hint sp-path">配置文件：{{ settings.view?.settingsPath }}</p>
        </section>
      </div>
    </aside>
  </div>
</template>

<style scoped>
.sp-mask {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: flex;
  justify-content: flex-end;
  background: var(--scrim);
}
.sp-panel {
  display: flex;
  flex-direction: column;
  width: 440px;
  max-width: 100%;
  height: 100%;
  background: var(--bg);
  border-left: 1px solid var(--rule-strong);
  box-shadow: var(--shadow);
}
.sp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--toolbar-h);
  padding: 0 var(--space-5);
  border-bottom: 1px solid var(--rule);
}
.sp-head h2 {
  margin: 0;
  font-size: 15px;
  color: var(--text);
}
.sp-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--space-5);
}
.sp-section {
  margin-bottom: var(--space-6);
}
.sp-section h3 {
  margin: 0 0 var(--space-3);
  padding-bottom: var(--space-2);
  border-bottom: 1px dashed var(--rule-strong);
  font-size: 12px;
  letter-spacing: 0.14em;
  color: var(--text-3);
}
.sp-field {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}
.sp-field > span {
  flex: 0 0 112px;
  font-size: 13px;
  color: var(--text-2);
}
.sp-field input,
.sp-field select {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 var(--space-3);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text);
  font: inherit;
}
.sp-field input:focus,
.sp-field select:focus {
  border-color: var(--accent);
  outline: none;
}
.sp-row {
  display: flex;
  gap: var(--space-3);
}
.sp-sm {
  flex: 1;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
}
.sp-sm > span {
  flex: none;
}
.sp-hint {
  margin: 0 0 var(--space-3);
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-3);
}
.sp-path {
  overflow-wrap: anywhere;
}
.sp-under {
  margin: calc(-1 * var(--space-1)) 0 var(--space-3) calc(112px + var(--space-3));
}
.sp-model {
  display: flex;
  flex: 1;
  gap: var(--space-2);
  min-width: 0;
}
.sp-model select,
.sp-model input {
  flex: 1;
  min-width: 0;
}
.sp-model select,
.sp-model input,
.sp-field input,
.sp-field select {
  height: 32px;
  padding: 0 var(--space-3);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text);
  font: inherit;
}
.sp-actions {
  display: flex;
  gap: var(--space-2);
  margin-top: var(--space-3);
}
.sp-btn {
  height: 32px;
  padding: 0 var(--space-3);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  background: var(--surface);
  color: var(--text-2);
  font-size: 13px;
  white-space: nowrap;
}
.sp-btn:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
}
.sp-btn.on {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
}
.sp-btn small {
  display: block;
  font-size: 11px;
  color: var(--text-3);
}
.sp-primary {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
}
.sp-primary:hover:not(:disabled) {
  color: var(--bg);
  opacity: 0.9;
}
.sp-seg {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--space-2);
}
.sp-grow .sp-btn {
  flex: 1;
  height: auto;
  padding: var(--space-2) var(--space-3);
  text-align: left;
}
.sp-value {
  min-width: 40px;
  text-align: center;
  font-size: 13px;
  color: var(--text-2);
}
.sp-error {
  margin: 0 0 var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--err);
  border-radius: var(--radius-sm);
  color: var(--err);
  font-size: 13px;
}
.sp-test {
  margin: var(--space-2) 0 0;
  font-size: 13px;
}
.sp-test.ok {
  color: var(--ok);
}
.sp-test.error {
  color: var(--err);
}
</style>
