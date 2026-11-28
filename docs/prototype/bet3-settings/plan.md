# bet③「设置页」实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use pm-executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 不再手改 settings.json：设置页里配模型（含测试连接、密钥加密）、调字号 / 行距 / 主题 / 色卡，管理缓存；保存即生效并持久化（FR-12/13/23/24/25/26/27/28）。
**Architecture:** 密钥只在主进程解密（`safeStorage`），渲染进程只拿掩码；配置的校验与默认值全在 `shared/settingsForm.ts`（纯函数）；外观（色卡 / 主题 / 字号 / 行距）= 写 `<html>` 的 `data-palette` / `data-theme` 与两个 CSS 变量；设置页是一个覆盖在阅读页上的面板。
**Tech Stack:** 不变。
**Input Spec:** `docs/prototype/bet1-ugly-version/spec.md`（Task 7 同步）

**前置探针（已做）**：`spikes/safestorage-probe.cjs` 在本机 Electron 44.11.6 / win32 上 `isEncryptionAvailable() = true`，加解密往返正确（DPAPI）。

**全局约定**：同 bet②（项目根、PowerShell 7、每 Task `npm run qa` 全绿再提交、测试同目录）。

**设计决定**

| 决定 | 选择 | 理由 |
|------|------|------|
| 密钥落盘 | `apiKeyEnc`（safeStorage 密文的 base64）；保存新 key 时写入并删掉明文 `apiKey`；启动时若发现明文且加密可用 → 自动迁移 | FR-25；用户现有 settings.json 已有明文 key，必须无痛迁移 |
| 加密不可用时 | 明文保存，设置页显示黄色提示 | 不能因为系统加密坏了就不让人用 |
| 测试连接 | 一条 `max_tokens: 8` 的最小 chat 请求，走现有 `chatContent`（自动带错误分类） | 复用错误矩阵，HTTP 401/404/429/超时原因可直接显示 |
| `thinking` 字段 | 只对 `deepseek.com` 主机发送 | 其他 OpenAI 兼容服务可能拒绝未知字段（规格 §4.5 遗留项） |
| 外观落地 | `document.documentElement` 的 `data-palette` / `data-theme` + `--font-size-body` / `--line-height-body` | 色卡机制本来就是 `[data-palette]` 变量切换；字号 / 行距已在 tokens.css 做成变量 |
| 跟随系统 | 渲染层 `matchMedia('(prefers-color-scheme: dark)')`；主进程同步 `nativeTheme.themeSource` | 窗口标题栏颜色跟主题走 |

---

### Task 0: 分支

```powershell
git -C "D:\豆包工作\个人项目\personal program\bilingual-reader" switch -c feat/bet3-settings master
```

---

### Task 1: 契约与纯函数（types / ipc-contract / api / settingsForm / appearance）

**Files:**
- Modify: `src/shared/types.ts`、`src/shared/ipc-contract.ts`、`src/renderer/src/api/index.ts`
- Create: `src/shared/appearance.ts` + `.test.ts`、`src/shared/settingsForm.ts` + `.test.ts`

- [ ] **Step 1: 失败测试** `src/shared/appearance.test.ts`

```ts
import { describe, it, expect } from 'vitest'
import { clampFontSize, lineHeightOf, resolveTheme, PALETTES } from './appearance'

describe('appearance', () => {
  it('字号夹在 14–22，非法值回默认', () => {
    expect(clampFontSize(10)).toBe(14)
    expect(clampFontSize(22.6)).toBe(22)
    expect(clampFontSize(NaN)).toBe(17)
  })
  it('行距三档取值', () => {
    expect(lineHeightOf('compact')).toBe(1.5)
    expect(lineHeightOf('normal')).toBe(1.75)
    expect(lineHeightOf('loose')).toBe(2.05)
  })
  it('跟随系统时按系统深浅解析', () => {
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
    expect(resolveTheme('dark', false)).toBe('dark')
  })
  it('三套色卡', () => {
    expect(PALETTES.map((p) => p.id)).toEqual(['paper', 'indigo', 'pine'])
  })
})
```

- [ ] **Step 2: 失败测试** `src/shared/settingsForm.test.ts`

```ts
import { describe, it, expect } from 'vitest'
import { sanitizeLlm, sanitizeReader, maskKey, presetIdOf, formatBytes } from './settingsForm'
import { DEFAULT_READER } from './types'

const base = { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', temperature: 0.3, timeoutMs: 30000, concurrency: 4 }

describe('sanitizeLlm', () => {
  it('合法值原样，地址去尾部斜杠', () => {
    expect(sanitizeLlm({ baseUrl: 'https://x.com/v1/' }, base)).toMatchObject({ baseUrl: 'https://x.com/v1', model: 'deepseek-flash' })
  })
  it('数值越界夹到边界，非法回默认', () => {
    const r = sanitizeLlm({ temperature: 9, timeoutMs: 10, concurrency: 100 }, base)
    expect(r.temperature).toBe(2)
    expect(r.timeoutMs).toBe(1000)
    expect(r.concurrency).toBe(8)
    expect(sanitizeLlm({ temperature: NaN }, base).temperature).toBe(0.3)
  })
  it('地址不是 http(s) 或模型名为空 → CONFIG', () => {
    expect(() => sanitizeLlm({ baseUrl: 'ftp://x' }, base)).toThrowError(expect.objectContaining({ code: 'CONFIG' }))
    expect(() => sanitizeLlm({ model: '  ' }, base)).toThrowError(expect.objectContaining({ code: 'CONFIG' }))
  })
})

describe('sanitizeReader', () => {
  it('非法枚举回默认，字号夹范围', () => {
    const r = sanitizeReader({ theme: 'neon', palette: 'x', lineSpacing: 'y', fontSize: 99 }, DEFAULT_READER)
    expect(r).toEqual({ ...DEFAULT_READER, fontSize: 22 })
  })
})

describe('maskKey / presetIdOf / formatBytes', () => {
  it('掩码只露头 3 尾 4', () => {
    expect(maskKey('sk-abcdef1234')).toBe('sk-****1234')
    expect(maskKey('short')).toBe('****')
    expect(maskKey('')).toBe('')
  })
  it('预设识别', () => {
    expect(presetIdOf('https://api.deepseek.com/')).toBe('deepseek')
    expect(presetIdOf('https://ark.cn-beijing.volces.com/api/v3')).toBe('doubao')
    expect(presetIdOf('http://localhost:11434/v1')).toBe('ollama')
    expect(presetIdOf('https://example.com')).toBe('custom')
  })
  it('字节可读化', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1536)).toBe('1.5 KB')
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB')
  })
})
```

- [ ] **Step 3: 跑测试确认失败**（`Failed to resolve import`）

- [ ] **Step 4: 实现** `src/shared/types.ts` 追加

```ts
export type ThemeMode = 'light' | 'dark' | 'system'
export type PaletteId = 'paper' | 'indigo' | 'pine'
export type LineSpacing = 'compact' | 'normal' | 'loose'

export interface ReaderSettings {
  /** 正文字号 px，14–22 */
  fontSize: number
  lineSpacing: LineSpacing
  theme: ThemeMode
  palette: PaletteId
}
export const DEFAULT_READER: ReaderSettings = { fontSize: 17, lineSpacing: 'normal', theme: 'system', palette: 'paper' }

// Settings 改为：
export interface Settings {
  llm: LlmSettings
  reader: ReaderSettings
  lastDir?: string
}

/** 设置页可见的配置：密钥只给掩码 */
export interface SettingsView {
  llm: Omit<LlmSettings, 'apiKey'>
  hasApiKey: boolean
  apiKeyMasked: string
  reader: ReaderSettings
  settingsPath: string
  /** 本机是否能用系统级加密；false 时密钥只能明文存 */
  secureStorage: boolean
}
/** 设置页保存：只传改了的字段；apiKey 空串或省略 = 不修改 */
export interface SettingsPatch {
  llm?: Partial<Omit<LlmSettings, 'apiKey'>>
  apiKey?: string
  reader?: Partial<ReaderSettings>
}
/** 测试连接用的表单；apiKey 留空则用已保存的 */
export interface ConnectionTestForm {
  baseUrl: string
  apiKey?: string
  model: string
  temperature: number
  timeoutMs: number
}
export interface ConnectionTestResult {
  model: string
  ms: number
}
export interface CacheStats {
  count: number
  bytes: number
}
```

- [ ] **Step 5: 实现** `src/shared/appearance.ts`

```ts
import type { LineSpacing, PaletteId, ThemeMode } from './types'

export const FONT_MIN = 14
export const FONT_MAX = 22
export const FONT_DEFAULT = 17

export const PALETTES: ReadonlyArray<{ id: PaletteId; label: string; hint: string }> = [
  { id: 'paper', label: '纸上书房', hint: '暖纸 · 铜棕' },
  { id: 'indigo', label: '青黛', hint: '冷灰 · 靛蓝' },
  { id: 'pine', label: '松烟', hint: '灰绿 · 松绿' }
]
export const THEMES: ReadonlyArray<{ id: ThemeMode; label: string }> = [
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
  { id: 'system', label: '跟随系统' }
]
export const LINE_SPACINGS: ReadonlyArray<{ id: LineSpacing; label: string; value: number }> = [
  { id: 'compact', label: '紧凑', value: 1.5 },
  { id: 'normal', label: '标准', value: 1.75 },
  { id: 'loose', label: '宽松', value: 2.05 }
]

export function clampFontSize(n: unknown): number {
  if (typeof n !== 'number' || !Number.isFinite(n)) return FONT_DEFAULT
  return Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(n)))
}
export function lineHeightOf(id: LineSpacing): number {
  return LINE_SPACINGS.find((s) => s.id === id)?.value ?? 1.75
}
export function resolveTheme(mode: ThemeMode, systemDark: boolean): 'light' | 'dark' {
  return mode === 'system' ? (systemDark ? 'dark' : 'light') : mode
}
```

- [ ] **Step 6: 实现** `src/shared/settingsForm.ts`

```ts
import { appError } from './errors'
import { clampConcurrency } from './core/concurrency'
import { clampFontSize } from './appearance'
import type { LineSpacing, LlmSettings, PaletteId, ReaderSettings, ThemeMode } from './types'

export type LlmPublic = Omit<LlmSettings, 'apiKey'>

export const LLM_PRESETS = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com' },
  { id: 'doubao', label: '豆包（火山方舟）', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3' },
  { id: 'ollama', label: 'Ollama（本机）', baseUrl: 'http://localhost:11434/v1' },
  { id: 'custom', label: '自定义', baseUrl: '' }
] as const
export type PresetId = (typeof LLM_PRESETS)[number]['id']

export function presetIdOf(baseUrl: string): PresetId {
  const norm = baseUrl.trim().replace(/\/+$/, '')
  return LLM_PRESETS.find((p) => p.id !== 'custom' && p.baseUrl === norm)?.id ?? 'custom'
}

const num = (v: unknown, fallback: number, min: number, max: number, integer = false): number => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback
  const n = integer ? Math.trunc(v) : v
  return Math.min(max, Math.max(min, n))
}

/** 校验并规范化模型配置；地址 / 模型名不合法直接抛 CONFIG */
export function sanitizeLlm(input: Partial<LlmPublic>, fallback: LlmPublic): LlmPublic {
  const baseUrl = (input.baseUrl ?? fallback.baseUrl).trim().replace(/\/+$/, '')
  const model = (input.model ?? fallback.model).trim()
  if (!/^https?:\/\/\S+$/i.test(baseUrl))
    throw appError('CONFIG', '接口地址必须以 http:// 或 https:// 开头')
  if (!model) throw appError('CONFIG', '模型名不能为空')
  return {
    baseUrl,
    model,
    temperature: num(input.temperature, fallback.temperature, 0, 2),
    timeoutMs: num(input.timeoutMs, fallback.timeoutMs, 1000, 120000, true),
    concurrency: clampConcurrency(input.concurrency ?? fallback.concurrency)
  }
}

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly string[]).includes(v as string) ? (v as T) : fallback

export function sanitizeReader(input: Partial<ReaderSettings>, fallback: ReaderSettings): ReaderSettings {
  return {
    fontSize: clampFontSize(input.fontSize ?? fallback.fontSize),
    lineSpacing: oneOf(input.lineSpacing, ['compact', 'normal', 'loose'], fallback.lineSpacing),
    theme: oneOf(input.theme, ['light', 'dark', 'system'], fallback.theme),
    palette: oneOf(input.palette, ['paper', 'indigo', 'pine'], fallback.palette)
  }
}

/** 只露头 3 尾 4；短 key 全遮 */
export function maskKey(key: string): string {
  if (!key) return ''
  if (key.length <= 8) return '****'
  return `${key.slice(0, 3)}****${key.slice(-4)}`
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
```

- [ ] **Step 7: 契约** `src/shared/ipc-contract.ts`

```ts
import type {
  BookMeta, CacheStats, Chapter, ConnectionTestForm, ConnectionTestResult, Result, SettingsPatch, SettingsStatus, SettingsStatus as _S, SettingsView, Translation
} from './types'
```
（上面 import 里去掉无用的 `_S`，实际写：`BookMeta, CacheStats, Chapter, ConnectionTestForm, ConnectionTestResult, Result, SettingsPatch, SettingsStatus, SettingsView, Translation`。）

`IPC` 改为：

```ts
export const IPC = {
  DIALOG_OPEN_BOOK: 'dialog:openBook',
  BOOK_GET_CHAPTER: 'book:getChapter',
  TRANSLATE_PARAGRAPH: 'translate:paragraph',
  SETTINGS_STATUS: 'settings:status',
  SETTINGS_GET: 'settings:get',
  SETTINGS_SAVE: 'settings:save',
  SETTINGS_TEST: 'settings:testConnection',
  CACHE_STATS: 'cache:stats',
  CACHE_CLEAR: 'cache:clear',
  SHELL_OPEN_USERDATA: 'shell:openUserData'
} as const
```

`AppApi.settings / cache / shell`：

```ts
  settings: {
    status: () => Promise<Result<SettingsStatus>>
    get: () => Promise<Result<SettingsView>>
    save: (patch: SettingsPatch) => Promise<Result<SettingsView>>
    test: (form: ConnectionTestForm) => Promise<Result<ConnectionTestResult>>
  }
  cache: {
    stats: () => Promise<Result<CacheStats>>
    clear: () => Promise<Result<void>>
  }
  shell: { openUserData: () => Promise<Result<void>> }
```
（删除 `showFile`。）

`src/renderer/src/api/index.ts` 的 `settingsApi` 改为 `status / get / save / test`，新增：

```ts
export const cacheApi = {
  stats: (): Promise<CacheStats> => unwrap(window.api.cache.stats()),
  clear: (): Promise<void> => unwrap(window.api.cache.clear())
}
export const shellApi = {
  openUserData: (): Promise<void> => unwrap(window.api.shell.openUserData())
}
```

- [ ] **Step 8: 让 typecheck 过**（此 Task 末 `npm run typecheck` 允许只在 `main/ipc/settings.ts`、`preload/index.ts`、`ReaderView.vue`、`OpenBookScreen.vue`、store 测试报错，Task 4/6 修；`npx vitest run src/shared` 必须全绿）

- [ ] **Step 9: 提交** `feat(shared): 设置契约（View/Patch/测试/缓存）、校验与外观纯函数`

---

### Task 2: 密钥加密存储 + settings.json 读写迁移 + 缓存清空

**Files:**
- Create: `src/main/services/secretStore.ts` + `.test.ts`
- Modify: `src/main/services/settingsFile.ts` + `.test.ts`
- Modify: `src/main/services/translationCache.ts` + `.test.ts`

- [ ] **Step 1: 失败测试** `src/main/services/secretStore.test.ts`

```ts
import { describe, it, expect } from 'vitest'
import { createSecretStore } from './secretStore'

const fake = (available = true) => ({
  isEncryptionAvailable: () => available,
  encryptString: (s: string) => new TextEncoder().encode('enc:' + s),
  decryptString: (b: Uint8Array) => new TextDecoder().decode(b).replace(/^enc:/, '')
})

describe('createSecretStore', () => {
  it('base64 往返', () => {
    const s = createSecretStore(fake())
    const c = s.encrypt('sk-abc')
    expect(c).not.toContain('sk-abc')
    expect(s.decrypt(c)).toBe('sk-abc')
    expect(s.available).toBe(true)
  })
  it('不可用时 encrypt 抛错', () => {
    const s = createSecretStore(fake(false))
    expect(s.available).toBe(false)
    expect(() => s.encrypt('x')).toThrow()
  })
})
```

- [ ] **Step 2: 在 `settingsFile.test.ts` 追加**

```ts
import { createSecretStore } from './secretStore'
import { loadSettings as load, saveSettings, migrateApiKey } from './settingsFile'
const secrets = createSecretStore({
  isEncryptionAvailable: () => true,
  encryptString: (s) => new TextEncoder().encode('enc:' + s),
  decryptString: (b) => new TextDecoder().decode(b).replace(/^enc:/, '')
})

describe('settingsFile · bet③', () => {
  it('reader 缺省补默认', () => {
    ensureSettingsFile(dir)
    expect(load(dir).reader).toEqual(DEFAULT_READER)
  })
  it('保存：加密写入 apiKeyEnc 并删除明文；留空 key 不改', () => {
    ensureSettingsFile(dir)
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ llm: { apiKey: 'sk-plain-0001' } }))
    const s1 = saveSettings(dir, { apiKey: 'sk-new-123456', reader: { fontSize: 20, theme: 'dark' } }, secrets)
    expect(s1.llm.apiKey).toBe('sk-new-123456')
    expect(s1.reader).toMatchObject({ fontSize: 20, theme: 'dark', palette: 'paper' })
    const raw = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
    expect(raw.llm.apiKey).toBeUndefined()
    expect(raw.llm.apiKeyEnc).not.toContain('sk-new')
    const s2 = saveSettings(dir, { apiKey: '  ' }, secrets)
    expect(s2.llm.apiKey).toBe('sk-new-123456')
  })
  it('加密不可用时明文保存', () => {
    ensureSettingsFile(dir)
    saveSettings(dir, { apiKey: 'sk-fallback-123' })
    expect(load(dir).llm.apiKey).toBe('sk-fallback-123')
  })
  it('启动迁移：明文 → 密文', () => {
    ensureSettingsFile(dir)
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ llm: { apiKey: 'sk-migrate-123' } }))
    migrateApiKey(dir, secrets)
    const raw = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
    expect(raw.llm.apiKey).toBeUndefined()
    expect(load(dir, secrets).llm.apiKey).toBe('sk-migrate-123')
  })
  it('不合法的保存 → CONFIG，文件不动', () => {
    ensureSettingsFile(dir)
    const before = readFileSync(join(dir, 'settings.json'), 'utf8')
    expect(() => saveSettings(dir, { llm: { baseUrl: 'nope' } })).toThrowError(expect.objectContaining({ code: 'CONFIG' }))
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe(before)
  })
})
```
（文件顶部 import 加 `DEFAULT_READER`，`import { ..., loadSettings }` 保持原名；上面用别名 `load` 避免与旧用例冲突——实际写法：旧 import 保留，另加 `saveSettings, migrateApiKey`，新 describe 里直接用 `loadSettings(dir, secrets)`。）

- [ ] **Step 3: 在 `translationCache.test.ts` 追加**

```ts
  it('clear 清空并落盘；bytes 反映文件大小', () => {
    const c = createTranslationCache(file)
    c.set('k', entry)
    expect(c.stats().count).toBe(1)
    expect(c.stats().bytes).toBeGreaterThan(0)
    c.clear()
    expect(c.get('k')).toBeUndefined()
    expect(c.stats()).toEqual({ count: 0, bytes: 2 }) // "{}"
  })
```

- [ ] **Step 4: 跑测试确认失败**

- [ ] **Step 5: 实现** `src/main/services/secretStore.ts`

```ts
/** Electron safeStorage 的最小抽象，方便用假实现单测 */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean
  encryptString(plain: string): Uint8Array
  decryptString(encrypted: Uint8Array): string
}

export interface SecretStore {
  readonly available: boolean
  /** 返回 base64 文本，适合放进 JSON */
  encrypt(plain: string): string
  decrypt(cipher: string): string
}

export function createSecretStore(safe: SafeStorageLike): SecretStore {
  return {
    get available() {
      return safe.isEncryptionAvailable()
    },
    encrypt(plain) {
      if (!safe.isEncryptionAvailable()) throw new Error('secure storage unavailable')
      return Buffer.from(safe.encryptString(plain)).toString('base64')
    },
    decrypt(cipher) {
      return safe.decryptString(Buffer.from(cipher, 'base64'))
    }
  }
}
```

- [ ] **Step 6: 实现** `src/main/services/settingsFile.ts` 整体替换

```ts
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DEFAULT_READER, DEFAULT_SETTINGS, type LlmSettings, type ReaderSettings, type Settings, type SettingsPatch } from '@shared/types'
import { sanitizeLlm, sanitizeReader, type LlmPublic } from '@shared/settingsForm'
import type { SecretStore } from './secretStore'

const FILE = 'settings.json'
export const settingsPath = (userDataPath: string): string => join(userDataPath, FILE)

type Raw = Record<string, unknown>

function readRaw(userDataPath: string): Raw {
  try {
    return JSON.parse(readFileSync(settingsPath(userDataPath), 'utf8')) as Raw
  } catch {
    return {}
  }
}
const writeRaw = (userDataPath: string, raw: Raw): void => {
  writeFileSync(settingsPath(userDataPath), JSON.stringify(raw, null, 2) + '\n', 'utf8')
}
const llmOf = (raw: Raw): Record<string, unknown> => (raw.llm as Record<string, unknown>) ?? {}

/** 文件不存在则写入默认模板（apiKey 留空）；返回文件路径 */
export function ensureSettingsFile(userDataPath: string): string {
  const p = settingsPath(userDataPath)
  if (!existsSync(p)) writeFileSync(p, JSON.stringify(DEFAULT_SETTINGS, null, 2) + '\n', 'utf8')
  return p
}

/** 明文 key 存在且系统加密可用 → 换成密文（只做一次，之后文件里不再有明文） */
export function migrateApiKey(userDataPath: string, secrets: SecretStore): void {
  const raw = readRaw(userDataPath)
  const plain = llmOf(raw).apiKey
  if (typeof plain !== 'string' || !plain || !secrets.available) return
  try {
    const next = { ...raw, llm: { ...llmOf(raw), apiKeyEnc: secrets.encrypt(plain) } }
    delete (next.llm as Record<string, unknown>).apiKey
    writeRaw(userDataPath, next)
  } catch {
    // 加密失败就保留明文，下次启动再试
  }
}

function readApiKey(raw: Raw, secrets?: SecretStore): string {
  const enc = llmOf(raw).apiKeyEnc
  if (typeof enc === 'string' && enc && secrets?.available) {
    try {
      return secrets.decrypt(enc)
    } catch {
      return ''
    }
  }
  const plain = llmOf(raw).apiKey
  return typeof plain === 'string' ? plain : ''
}

/** 读 settings.json，缺字段用默认值补齐；损坏返回默认值 */
export function loadSettings(userDataPath: string, secrets?: SecretStore): Settings {
  const raw = readRaw(userDataPath)
  const llmRaw = llmOf(raw)
  const { apiKey: _plain, apiKeyEnc: _enc, ...publicFields } = llmRaw as LlmPublic & { apiKey?: string; apiKeyEnc?: string }
  let llm: LlmPublic
  try {
    llm = sanitizeLlm(publicFields as Partial<LlmPublic>, DEFAULT_SETTINGS.llm)
  } catch {
    llm = { ...DEFAULT_SETTINGS.llm }
  }
  return {
    llm: { ...llm, apiKey: readApiKey(raw, secrets) },
    reader: sanitizeReader((raw.reader as Partial<ReaderSettings>) ?? {}, DEFAULT_READER),
    ...(typeof raw.lastDir === 'string' && raw.lastDir ? { lastDir: raw.lastDir } : {})
  }
}

/** 应用补丁并写回；不合法抛 CONFIG 且不动文件；返回写入后的完整配置 */
export function saveSettings(userDataPath: string, patch: SettingsPatch, secrets?: SecretStore): Settings {
  const raw = readRaw(userDataPath)
  const current = loadSettings(userDataPath, secrets)
  const { apiKey: _k, ...currentPublic } = current.llm
  const llm = sanitizeLlm({ ...currentPublic, ...(patch.llm ?? {}) }, currentPublic)
  const reader = sanitizeReader({ ...current.reader, ...(patch.reader ?? {}) }, current.reader)
  const nextLlm: Record<string, unknown> = { ...llmOf(raw), ...llm }
  if (patch.apiKey && patch.apiKey.trim()) {
    const key = patch.apiKey.trim()
    if (secrets?.available) {
      nextLlm.apiKeyEnc = secrets.encrypt(key)
      delete nextLlm.apiKey
    } else {
      nextLlm.apiKey = key
    }
  }
  writeRaw(userDataPath, { ...raw, llm: nextLlm, reader })
  return loadSettings(userDataPath, secrets)
}

/** 只改 lastDir，其余字段（尤其 apiKey）原样保留 */
export function rememberLastDir(userDataPath: string, filePath: string): void {
  const raw = readRaw(userDataPath)
  const dir = dirname(filePath)
  if (raw.lastDir === dir) return
  writeRaw(userDataPath, { ...raw, lastDir: dir })
}

export function lastDirOf(settings: Settings): string | undefined {
  return settings.lastDir && existsSync(settings.lastDir) ? settings.lastDir : undefined
}
```
`rememberLastDir` 旧测试"保留 apiKey"仍成立（现在保留一切原字段）。旧测试"缺字段补齐"仍成立。

- [ ] **Step 7: `translationCache.ts`**：`entries` 改回 `let`；接口改

```ts
export interface TranslationCache {
  get(key: string): CacheEntry | undefined
  set(key: string, entry: CacheEntry): void
  /** 把内存表写到磁盘；没有改动则什么都不做 */
  flush(): void
  /** 先落盘再统计，bytes = 文件大小 */
  stats(): CacheStats
  clear(): void
}
```
实现：`clear() { entries = {}; dirty = true; flush() }`；`stats() { flush(); const bytes = existsSync(filePath) ? statSync(filePath).size : JSON.stringify({ version: 1, entries }).length; return { count: Object.keys(entries).length, bytes } }`。import `statSync` 与 `CacheStats` 类型。

- [ ] **Step 8: `npm run qa`**（允许的 typecheck 报错范围同 Task 1）→ 提交 `feat(main): 密钥加密存储、settings 读写迁移、缓存清空`

---

### Task 3: `thinking` 仅 DeepSeek + 测试连接

**Files:**
- Modify: `src/main/services/llmClient.ts` + `.test.ts`
- Create: `src/main/services/connectionTest.ts` + `.test.ts`

- [ ] **Step 1: 在 `llmClient.test.ts` 追加**

```ts
  it('thinking 字段只发给 deepseek.com', async () => {
    const bodies: string[] = []
    const f: FetchLike = async (_u, init) => {
      bodies.push(String(init.body))
      return new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 })
    }
    await chatContent({ ...opts, baseUrl: 'https://api.deepseek.com' }, [{ role: 'user', content: 'hi' }], f)
    await chatContent({ ...opts, baseUrl: 'https://ark.cn-beijing.volces.com/api/v3' }, [{ role: 'user', content: 'hi' }], f)
    expect(JSON.parse(bodies[0]).thinking).toEqual({ type: 'disabled' })
    expect(JSON.parse(bodies[1]).thinking).toBeUndefined()
  })
```
（`opts` / `FetchLike` 按该测试文件已有的 fixture 名；若没有 `opts`，用 `{ baseUrl: 'x', apiKey: 'sk', model: 'm', temperature: 0.3, timeoutMs: 1000 }`。）

- [ ] **Step 2: 失败测试** `src/main/services/connectionTest.test.ts`

```ts
import { describe, it, expect, vi } from 'vitest'
import { testConnection } from './connectionTest'
import type { FetchLike } from './llmClient'

const form = { baseUrl: 'https://api.deepseek.com', apiKey: 'sk-x', model: 'deepseek-flash', temperature: 0.3, timeoutMs: 5000 }
const ok: FetchLike = async () => new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }), { status: 200 })

describe('testConnection', () => {
  it('成功返回模型名与耗时', async () => {
    const r = await testConnection(form, { fetch: ok })
    expect(r.model).toBe('deepseek-flash')
    expect(r.ms).toBeGreaterThanOrEqual(0)
  })
  it('401 → CONFIG（可读原因）', async () => {
    const f: FetchLike = async () => new Response('', { status: 401 })
    await expect(testConnection(form, { fetch: f })).rejects.toMatchObject({ code: 'CONFIG' })
  })
  it('没有 key（表单与已保存都为空）→ CONFIG', async () => {
    await expect(testConnection({ ...form, apiKey: '' }, { fetch: ok })).rejects.toMatchObject({ code: 'CONFIG' })
  })
})
```

- [ ] **Step 3: 实现** `llmClient.ts`：`LlmCallOptions` 加 `maxTokens?: number`；body 改为

```ts
export function isDeepSeekHost(baseUrl: string): boolean {
  try {
    return /(^|\.)deepseek\.com$/i.test(new URL(baseUrl).hostname)
  } catch {
    return false
  }
}
```
```ts
      body: JSON.stringify({
        model: opts.model,
        messages,
        temperature: opts.temperature,
        max_tokens: opts.maxTokens ?? 2000,
        ...(isDeepSeekHost(opts.baseUrl) ? { thinking: { type: 'disabled' } } : {}),
        response_format: { type: 'json_object' }
      }),
```

- [ ] **Step 4: 实现** `connectionTest.ts`

```ts
import type { ConnectionTestForm, ConnectionTestResult } from '@shared/types'
import { appError } from '@shared/errors'
import { chatContent, type LlmDeps } from './llmClient'

/** 发一条最小请求验证表单里的配置可用；错误分类复用 chatContent */
export async function testConnection(form: ConnectionTestForm, deps: LlmDeps = {}): Promise<ConnectionTestResult> {
  const apiKey = form.apiKey?.trim() ?? ''
  if (!apiKey) throw appError('CONFIG', '没有可用的 API Key：请在表单里填写或先保存')
  const t0 = Date.now()
  await chatContent(
    { baseUrl: form.baseUrl, apiKey, model: form.model, temperature: form.temperature, timeoutMs: form.timeoutMs, maxTokens: 8 },
    [{ role: 'user', content: 'Reply with exactly: ok' }],
    deps.fetch ?? fetch
  )
  return { model: form.model, ms: Date.now() - t0 }
}
```

- [ ] **Step 5: 跑测试 → 提交** `feat(main): thinking 仅发 DeepSeek；测试连接`

---

### Task 4: IPC 通道 + 主进程接线 + preload

**Files:**
- Modify: `src/main/ipc/settings.ts`、`src/main/index.ts`、`src/preload/index.ts`、`src/preload/index.d.ts`（若有 AppApi 相关声明）

- [ ] **Step 1: 实现** `src/main/ipc/settings.ts` 整体替换

```ts
import { ipcMain, shell } from 'electron'
import { IPC, type ConnectionTestForm, type SettingsPatch } from '@shared/ipc-contract'
import type { Settings, SettingsView } from '@shared/types'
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

const toView = (deps: SettingsDeps): SettingsView => {
  const { apiKey, ...llm } = loadSettings(deps.userDataPath, deps.secrets).llm
  return {
    llm,
    hasApiKey: apiKey.length > 0,
    apiKeyMasked: maskKey(apiKey),
    reader: loadSettings(deps.userDataPath, deps.secrets).reader,
    settingsPath: settingsPath(deps.userDataPath),
    secureStorage: deps.secrets.available
  }
}

export function registerSettingsHandlers(deps: SettingsDeps): void {
  ipcMain.handle(IPC.SETTINGS_STATUS, () =>
    wrap(() => {
      const llm = loadSettings(deps.userDataPath, deps.secrets).llm
      return {
        configured: llm.apiKey.trim().length > 0,
        model: llm.model,
        concurrency: llm.concurrency,
        settingsPath: settingsPath(deps.userDataPath)
      }
    })
  )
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
      const apiKey = form.apiKey?.trim() || loadSettings(deps.userDataPath, deps.secrets).llm.apiKey
      return testConnection({ ...form, apiKey })
    })
  )
  ipcMain.handle(IPC.CACHE_STATS, () => wrap(() => deps.cache.stats()))
  ipcMain.handle(IPC.CACHE_CLEAR, () => wrap(() => deps.cache.clear()))
  ipcMain.handle(IPC.SHELL_OPEN_USERDATA, () => wrap(() => shell.openPath(deps.userDataPath)))
}
```
（`toView` 里 loadSettings 调两次，改成 `const s = loadSettings(...)` 一次读取，再拆 `const { apiKey, ...llm } = s.llm; reader: s.reader`。）

- [ ] **Step 2: `index.ts`**：import 加 `safeStorage, nativeTheme`、`createSecretStore`、`migrateApiKey`；`registerSettingsHandlers(userData)` 改为

```ts
  const secrets = createSecretStore(safeStorage)
  ensureSettingsFile(userData)
  migrateApiKey(userData, secrets)
  const cache = createTranslationCache(join(userData, 'cache', 'translations.json'))
  nativeTheme.themeSource = loadSettings(userData, secrets).reader.theme
  registerSettingsHandlers({
    userDataPath: userData,
    secrets,
    cache,
    onThemeChange: (theme) => {
      nativeTheme.themeSource = theme
    }
  })
```
其余 `loadSettings(userData)` 的调用（`lastDirOf`、`registerTranslateHandlers`）改为 `loadSettings(userData, secrets)`。

- [ ] **Step 3: `preload/index.ts`** 的 `api` 对象与新契约一致：

```ts
  settings: {
    status: () => ipcRenderer.invoke(IPC.SETTINGS_STATUS),
    get: () => ipcRenderer.invoke(IPC.SETTINGS_GET),
    save: (patch) => ipcRenderer.invoke(IPC.SETTINGS_SAVE, patch),
    test: (form) => ipcRenderer.invoke(IPC.SETTINGS_TEST, form)
  },
  cache: {
    stats: () => ipcRenderer.invoke(IPC.CACHE_STATS),
    clear: () => ipcRenderer.invoke(IPC.CACHE_CLEAR)
  },
  shell: { openUserData: () => ipcRenderer.invoke(IPC.SHELL_OPEN_USERDATA) }
```

- [ ] **Step 4: `npm run typecheck`**（此时只剩 renderer 入口文件与 store 测试的报错，Task 6 修）→ 提交 `feat(main): 设置 / 测试连接 / 缓存 / 数据目录 IPC 与 safeStorage 接线`

---

### Task 5: 三套色卡 + 外观应用 + 设置 store

**Files:**
- Modify: `src/renderer/src/styles/tokens.css`
- Create: `src/renderer/src/features/settings/appearance.ts` + `.test.ts`
- Create: `src/renderer/src/stores/useSettingsStore.ts` + `.test.ts`

- [ ] **Step 1: 失败测试** `appearance.test.ts`

```ts
// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import { applyAppearance } from './appearance'
import { DEFAULT_READER } from '@shared/types'

describe('applyAppearance', () => {
  it('写 data-palette / data-theme 与字号、行距变量', () => {
    const el = document.documentElement
    applyAppearance(el, { ...DEFAULT_READER, palette: 'indigo', theme: 'system', fontSize: 20, lineSpacing: 'loose' }, true)
    expect(el.dataset.palette).toBe('indigo')
    expect(el.dataset.theme).toBe('dark')
    expect(el.style.getPropertyValue('--font-size-body')).toBe('20px')
    expect(el.style.getPropertyValue('--line-height-body')).toBe('2.05')
  })
})
```

- [ ] **Step 2: 失败测试** `useSettingsStore.test.ts`

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useSettingsStore } from './useSettingsStore'
import { settingsApi, cacheApi } from '@renderer/api'

vi.mock('@renderer/api', () => ({
  settingsApi: { get: vi.fn(), save: vi.fn(), test: vi.fn(), status: vi.fn() },
  cacheApi: { stats: vi.fn(), clear: vi.fn() },
  bookApi: { open: vi.fn(), getChapter: vi.fn() },
  translateApi: { paragraph: vi.fn() }
}))

const view = {
  llm: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', temperature: 0.3, timeoutMs: 30000, concurrency: 4 },
  hasApiKey: true,
  apiKeyMasked: 'sk-****1234',
  reader: { fontSize: 17, lineSpacing: 'normal' as const, theme: 'system' as const, palette: 'paper' as const },
  settingsPath: 'x',
  secureStorage: true
}

describe('useSettingsStore', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    vi.mocked(settingsApi.get).mockResolvedValue(view)
    vi.mocked(settingsApi.save).mockImplementation(async (p) => ({ ...view, reader: { ...view.reader, ...p.reader } }))
    vi.mocked(cacheApi.stats).mockResolvedValue({ count: 12, bytes: 2048 })
  })

  it('load 拉取配置与缓存并应用到 <html>', async () => {
    const s = useSettingsStore()
    await s.load()
    expect(s.configured).toBe(true)
    expect(s.cache?.count).toBe(12)
    expect(document.documentElement.dataset.palette).toBe('paper')
  })
  it('字号加减有边界，走保存', async () => {
    const s = useSettingsStore()
    await s.load()
    s.zoom(-1); s.zoom(5); s.zoom(99)
    expect(settingsApi.save).toHaveBeenLastCalledWith({ reader: { fontSize: 22 } })
  })
  it('toggleTheme 在浅深间切换；跟随系统时取当前实际值取反', async () => {
    const s = useSettingsStore()
    await s.load()
    s.toggleTheme()
    expect(settingsApi.save).toHaveBeenLastCalledWith({ reader: { theme: 'dark' } })
  })
  it('测试连接成功 / 失败', async () => {
    const s = useSettingsStore()
    await s.load()
    vi.mocked(settingsApi.test).mockResolvedValueOnce({ model: 'm', ms: 12 })
    await s.test({ baseUrl: 'https://x', model: 'm', temperature: 0.3, timeoutMs: 3000 })
    expect(s.testState).toBe('ok')
    expect(s.testMessage).toContain('12 ms')
    vi.mocked(settingsApi.test).mockRejectedValueOnce({ code: 'CONFIG', message: 'bad key', retryable: false })
    await s.test({ baseUrl: 'https://x', model: 'm', temperature: 0.3, timeoutMs: 3000 })
    expect(s.testState).toBe('error')
    expect(s.testMessage).toContain('bad key')
  })
})
```
（`toggleTheme` 用例假设 jsdom 的 `matchMedia` 不存在 → 系统深色视为 false → system 解析为 light → 切到 dark。）

- [ ] **Step 3: 实现** `tokens.css` 追加 B 青黛 / C 松烟（值取自 `docs/mockups/reader-v1.html` 第 40–76 行）

```css
/* B 青黛：冷灰底 + 靛蓝强调，次强调青绿，错误橙红 */
[data-palette='indigo'] {
  --bg: #f3f5f7;
  --surface: #ffffff;
  --surface-2: #e8edf3;
  --text: #1b232b;
  --text-2: #44515d;
  --text-3: #8794a1;
  --accent: #3b5bdb;
  --accent-soft: rgba(59, 91, 219, 0.1);
  --accent-2: #2a9d8f;
  --rule: #dde3ea;
  --rule-strong: #c4cdd7;
  --ok: var(--accent-2);
  --err: #d9480f;
  --shadow: 0 1px 2px rgba(27, 35, 43, 0.06);
}
[data-palette='indigo'][data-theme='dark'] {
  --bg: #15191f;
  --surface: #1b2027;
  --surface-2: #232a33;
  --text: #e6e9ed;
  --text-2: #b4bcc6;
  --text-3: #7b858f;
  --accent: #7c93f0;
  --accent-soft: rgba(124, 147, 240, 0.14);
  --accent-2: #5fc3b5;
  --rule: #2a313a;
  --rule-strong: #38414c;
  --ok: var(--accent-2);
  --err: #f08c60;
  --shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
}
/* C 松烟：灰绿底 + 松绿强调，次强调暖金，错误砖红 */
[data-palette='pine'] {
  --bg: #f1f3ee;
  --surface: #f9faf7;
  --surface-2: #e4e8df;
  --text: #1e241f;
  --text-2: #46514a;
  --text-3: #8c978f;
  --accent: #3f6b4f;
  --accent-soft: rgba(63, 107, 79, 0.12);
  --accent-2: #b8862e;
  --rule: #dbe0d6;
  --rule-strong: #c2c9bd;
  --ok: #3f6b4f;
  --err: #b23a3a;
  --shadow: 0 1px 2px rgba(30, 36, 31, 0.06);
}
[data-palette='pine'][data-theme='dark'] {
  --bg: #141815;
  --surface: #1a1f1b;
  --surface-2: #222924;
  --text: #e4e9e3;
  --text-2: #b2bbb3;
  --text-3: #79837b;
  --accent: #7fb48f;
  --accent-soft: rgba(127, 180, 143, 0.14);
  --accent-2: #d9a94e;
  --rule: #2a312b;
  --rule-strong: #38413a;
  --ok: var(--accent-2);
  --err: #e08080;
  --shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
}
```

- [ ] **Step 4: 实现** `appearance.ts`

```ts
import type { ReaderSettings } from '@shared/types'
import { lineHeightOf, resolveTheme } from '@shared/appearance'

/** 外观只落在这四个东西上：换肤 = 换 data-palette，主题 = 换 data-theme，排版 = 两个 CSS 变量 */
export function applyAppearance(root: HTMLElement, reader: ReaderSettings, systemDark: boolean): void {
  root.dataset.palette = reader.palette
  root.dataset.theme = resolveTheme(reader.theme, systemDark)
  root.style.setProperty('--font-size-body', `${reader.fontSize}px`)
  root.style.setProperty('--line-height-body', String(lineHeightOf(reader.lineSpacing)))
}

export function systemPrefersDark(): boolean {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false
}
```

- [ ] **Step 5: 实现** `useSettingsStore.ts`

```ts
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { AppError, CacheStats, ConnectionTestForm, SettingsPatch, SettingsView } from '@shared/types'
import { FONT_MAX, FONT_MIN } from '@shared/appearance'
import { cacheApi, settingsApi } from '@renderer/api'
import { applyAppearance, systemPrefersDark } from '@renderer/features/settings/appearance'
import { useReaderStore } from './useReaderStore'

export const useSettingsStore = defineStore('settings', () => {
  const view = ref<SettingsView | null>(null)
  const open = ref(false)
  const cache = ref<CacheStats | null>(null)
  const saving = ref(false)
  const testState = ref<'idle' | 'running' | 'ok' | 'error'>('idle')
  const testMessage = ref('')
  const error = ref<string | null>(null)

  const configured = computed(() => view.value?.hasApiKey ?? false)
  const reader = computed(() => view.value?.reader)

  const apply = (): void => {
    if (view.value) applyAppearance(document.documentElement, view.value.reader, systemPrefersDark())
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

  async function zoom(delta: number): Promise<void> {
    const cur = reader.value?.fontSize ?? 17
    const next = Math.min(FONT_MAX, Math.max(FONT_MIN, cur + delta))
    if (next === cur) return
    await save({ reader: { fontSize: next } })
  }

  async function toggleTheme(): Promise<void> {
    const cur = reader.value?.theme ?? 'system'
    const nowDark = applyResolvedDark(cur)
    await save({ reader: { theme: nowDark ? 'light' : 'dark' } })
  }
  const applyResolvedDark = (mode: SettingsView['reader']['theme']): boolean => {
    const r = reader.value
    if (!r) return false
    return resolveTheme(mode, systemPrefersDark()) === 'dark'
  }

  return { view, open, cache, saving, testState, testMessage, error, configured, reader, load, loadCache, save, test, clearCache, zoom, toggleTheme }
})
```
（写文件时把 `resolveTheme` 加进 import：`import { FONT_MAX, FONT_MIN, resolveTheme } from '@shared/appearance`。）

- [ ] **Step 6: 跑测试 → 提交** `feat(renderer): 三套色卡、外观应用、设置 store`

---

### Task 6: 设置面板 + 工具栏入口 + 替换旧的"打开 settings.json"

**Files:**
- Create: `src/renderer/src/features/settings/SettingsPanel.vue` + `.test.ts`
- Modify: `Toolbar.vue`、`ReaderView.vue`、`OpenBookScreen.vue`、`App.vue`、`stores/useReaderStore.test.ts`（mock 去掉 showFile）

- [ ] **Step 1: 失败测试** `SettingsPanel.test.ts`

```ts
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import SettingsPanel from './SettingsPanel.vue'
import { useSettingsStore } from '@renderer/stores/useSettingsStore'
import { settingsApi, cacheApi } from '@renderer/api'

vi.mock('@renderer/api', () => ({
  settingsApi: { get: vi.fn(), save: vi.fn(), test: vi.fn(), status: vi.fn() },
  cacheApi: { stats: vi.fn(), clear: vi.fn() },
  bookApi: { open: vi.fn(), getChapter: vi.fn() },
  translateApi: { paragraph: vi.fn() }
}))

const view = { /* 同 useSettingsStore.test.ts 的 view */ }

describe('SettingsPanel', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
    vi.mocked(settingsApi.get).mockResolvedValue(view)
    vi.mocked(settingsApi.save).mockResolvedValue(view)
    vi.mocked(cacheApi.stats).mockResolvedValue({ count: 3, bytes: 1024 })
    const s = useSettingsStore()
    s.open = true
    await s.load()
  })

  it('渲染三组设置，密钥只显示掩码', () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    expect(w.text()).toContain('模型')
    expect(w.text()).toContain('阅读')
    expect(w.text()).toContain('数据')
    expect(w.text()).toContain('sk-****1234')
    expect(w.html()).not.toContain('sk-abcdef1234')
  })
  it('保存：带表单值，key 留空则不传', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    await w.find('[data-testid="save"]').trigger('click')
    await flushPromises()
    const patch = vi.mocked(settingsApi.save).mock.calls[0]?.[0]
    expect(patch?.apiKey).toBeUndefined()
    expect(patch?.llm).toMatchObject({ model: 'deepseek-flash', concurrency: 4 })
    expect(w.emitted('close')).toHaveLength(1)
  })
  it('清空缓存需要点两次', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    await w.find('[data-testid="clear-cache"]').trigger('click')
    expect(cacheApi.clear).not.toHaveBeenCalled()
    await w.find('[data-testid="clear-cache"]').trigger('click')
    await flushPromises()
    expect(cacheApi.clear).toHaveBeenCalledTimes(1)
  })
})
```

- [ ] **Step 2: 实现** `SettingsPanel.vue`（完整文件见执行时写入；结构：遮罩 + 面板，三段 `field-group`：模型 / 阅读 / 数据；表单值来自 `view.llm`，`apiKey` 输入框 `type="password"` 留空表示不改；预设下拉改 `baseUrl`；「测试连接」用当前表单值 + 输入的 key；「保存」组装 `SettingsPatch`（key 为空则不传）→ `settings.save` → `emit('close')`；阅读段：A−/A+、行距 / 主题 / 色卡三组分段按钮；数据段：缓存条数与大小、「清空缓存」两步确认、「打开数据文件夹」、settings.json 路径、加密不可用提示）

- [ ] **Step 3: `Toolbar.vue`** 加 props `fontSize: number; dark: boolean`，emits 加 `zoomIn / zoomOut / toggleTheme / openSettings`；在 `.tb-chapter` 前插入

```html
    <div class="tb-view">
      <button type="button" class="tb-icon" title="减小字号" @click="emit('zoomOut')">A−</button>
      <span class="tb-font">{{ fontSize }}</span>
      <button type="button" class="tb-icon" title="增大字号" @click="emit('zoomIn')">A+</button>
      <button type="button" class="tb-icon" :title="dark ? '切换为浅色' : '切换为深色'" @click="emit('toggleTheme')">
        {{ dark ? '☀' : '☾' }}
      </button>
      <button type="button" class="tb-btn" title="设置" @click="emit('openSettings')">设置</button>
    </div>
```
样式：`.tb-view { display:flex; align-items:center; gap: var(--space-2); margin-left:auto }`，`.tb-chapter` 的 `margin-left:auto` 去掉；`.tb-icon` 与 `.tb-nav` 同尺寸；`.tb-font` 取 `var(--text-3)` 12px。

- [ ] **Step 4: `ReaderView.vue`**：引入 `useSettingsStore`；`<Toolbar>` 加 `:font-size="settings.reader?.fontSize ?? 17" :dark="isDark"` 与四个事件（`@zoom-in="settings.zoom(1)"` 等，`@open-settings="settings.open = true"`）；横幅动作改为 `@action="settings.open = true"`，文案「打开设置」；删除 `settingsApi` import。

- [ ] **Step 5: `OpenBookScreen.vue`**：未配置提示改为「去设置」按钮 → `settings.open = true`；顶部加「设置」入口按钮。

- [ ] **Step 6: `App.vue`**：`onMounted` 调 `settings.load()`；模板加 `<SettingsPanel v-if="settings.open" @close="settings.open = false" />`。

- [ ] **Step 7: `useReaderStore.test.ts`** 的 `vi.mock('@renderer/api')` 去掉 `showFile`（避免类型不匹配）。

- [ ] **Step 8: `npm run qa` → 提交** `feat(renderer): 设置面板、工具栏字号/主题/设置入口`

---

### Task 7: 文档同步

- `spec.md`：§3 表加 6 个通道、删 `settings:showFile`；§5.1 改为 `loadSettings(userData, secrets?) / saveSettings / migrateApiKey`，新增 `5.5 secretStore.ts`、`5.6 connectionTest.ts`；§6 加 `useSettingsStore` 与 `SettingsPanel`；§0 切片表不改。
- `README.md`：当前版本改 bet③；「配置模型」一节改为"在设置页填"；路线图 bet③ ✅；已知限制更新。
- `.pm-wiki/decisions/bet3-apikey-enc.md`：密钥加密 / 迁移 / 明文回退的决定。
- `.pm-wiki/log.md` 追加。
- 删除探针 `spikes/safestorage-probe.cjs`（结论已记入 log）。
- 提交 `docs: bet③ 契约同步、README、决策与日志`

---

## 自审

- **Spec 覆盖**：FR-12（Task 1 clamp + Task 5 zoom + Task 6 按钮）✅；FR-13（Task 1 resolveTheme + Task 5 apply + Task 6 切换）✅；FR-23（预设 + 表单 + 保存即生效）✅；FR-24（Task 3 + Task 6）✅；FR-25（Task 2 加密 / 掩码 / 留空不改）✅；FR-26（Task 2 clear/stats + Task 6 两步确认）✅；FR-27（Task 4 openUserData）✅；FR-28（Task 5 三套卡组 + Task 6 切换）✅；规格 §4.5 遗留的 `thinking`（Task 3）✅。
- **类型一致**：`SettingsView` / `SettingsPatch` / `ConnectionTestForm` / `CacheStats`（Task 1）→ Task 4 handler、Task 5/6 store；`SecretStore`（Task 2）→ Task 4；`TranslationCache.stats(): CacheStats`（Task 2）→ Task 4。
- **刻意不做**：FR-10 悬停高亮、FR-14 长段折叠（未切片，v1.1）；token 用量显示；多模型档。
