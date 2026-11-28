# bet③.1「多服务 key 钥匙串 + 模型下拉」实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use pm-executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 切换服务不再重填 key（每家各存一把、各自加密）；模型名改为下拉（预设候选 + 从服务拉取 + 手动输入兜底）；新增智谱 GLM、Kimi 两个预设。

**Architecture:** `settings.json` 的密钥从 `llm.apiKeyEnc` 改为 `keyring: { <接口域名>: <密文> }`，主进程按当前 `baseUrl` 的域名取 key，渲染层只拿"域名 → 掩码"的映射。模型列表由 `shared/settingsForm.ts` 的纯函数合并（静态候选 ∪ 拉取结果），拉取走 OpenAI 兼容的 `GET {baseUrl}/models`，新服务 `main/services/modelList.ts`。

**Tech Stack:** 不变。

**Input Spec:** `docs/prototype/bet1-ugly-version/spec.md`（Task 5 同步）

**全局约定**：同 bet③（项目根、PowerShell 7、每个 Task `npm run qa` 全绿再提交、测试与源码同目录、不派子代理、中文提交信息 `<type>(<scope>): 描述`）。

**设计决定**

| 决定 | 选择 | 理由 |
|------|------|------|
| key 槽位 | 按接口主机名（`hostOf(baseUrl)`，小写） | 不与预设耦合：自定义服务天然按域名分开；预设换了地址也不用迁数据 |
| 密文 / 明文标记 | 密文 = `safeStorage` 原样 base64；明文回退写成 `plain:<key>` | 保存时加密不可用、之后可用了，要能分清；也便于以后统一重新加密 |
| 迁移 | 启动时 `migrateKeyring`：把 `llm.apiKeyEnc` / 明文 `llm.apiKey` 挪到 `keyring[host(llm.baseUrl)]`，删除旧字段 | 用户现有文件是 bet③ 的 `apiKeyEnc`，必须无痛；幂等 |
| `Settings.llm.apiKey` | 保留（主进程内存里按当前 baseUrl 解析出来的那把） | 翻译链路零改动 |
| 渲染层可见 | `SettingsView.keyMasks: Record<host, mask>` 取代 `hasApiKey / apiKeyMasked` | 面板按表单里的 baseUrl 查掩码，切预设立刻能看"这家存没存" |
| 测试连接的 key 回退 | 回退到 `keyring[hostOf(form.baseUrl)]` | 之前是"整个配置唯一 key"，现在按表单里的服务取 |
| 模型下拉 | 候选 = 预设静态列表 ∪ 该域名拉取过的列表（去重，静态在前）；末项「手动输入…」 | 静态会过时，拉取补齐；方舟 / Ollama 只能拉取或手填 |
| 拉取接口 | `GET {baseUrl}/models`，Bearer = 表单 key 或该域名已存的 key，10 s 超时；取 `data[].id` | OpenAI 兼容标准接口；DeepSeek / 智谱 / Kimi / Ollama 均支持；方舟不支持时提示手填 |
| GLM / Kimi 预设默认模型 | `glm-5.3-flash`、`kimi-k2.6` | 翻译任务要快、便宜；旗舰模型在候选里但不作默认。**未经真实 key 验证，Task 5 验收项** |

---

### Task 0: 分支

```powershell
git -C "D:\豆包工作\个人项目\personal program\bilingual-reader" switch -c feat/bet3-1-keyring-models master
```

---

### Task 1: 共享契约（types / ipc-contract / api / preload / settingsForm）

**Files:**
- Modify: `src/shared/types.ts`、`src/shared/ipc-contract.ts`、`src/renderer/src/api/index.ts`、`src/preload/index.ts`、`src/shared/settingsForm.ts`
- Test: `src/shared/settingsForm.test.ts`
- Create: `.pm-wiki/decisions/bet3-1-keyring.md`

- [ ] **Step 1: 失败测试** —— 在 `src/shared/settingsForm.test.ts` 末尾追加

```ts
describe('bet③.1 预设 / 域名 / 模型候选', () => {
  it('预设含 GLM 与 Kimi，地址与官方一致', () => {
    const glm = LLM_PRESETS.find((p) => p.id === 'glm')
    const kimi = LLM_PRESETS.find((p) => p.id === 'kimi')
    expect(glm?.baseUrl).toBe('https://open.bigmodel.cn/api/paas/v4')
    expect(glm?.model).toBe('glm-5.3-flash')
    expect(kimi?.baseUrl).toBe('https://api.moonshot.cn/v1')
    expect(kimi?.model).toBe('kimi-k2.6')
    expect(presetIdOf('https://open.bigmodel.cn/api/paas/v4')).toBe('glm')
  })
  it('hostOf：小写主机名，非法地址为空', () => {
    expect(hostOf('https://API.DeepSeek.com/v1/')).toBe('api.deepseek.com')
    expect(hostOf('http://localhost:11434/v1')).toBe('localhost')
    expect(hostOf('nope')).toBe('')
  })
  it('modelOptions：静态在前、拉取去重、手动输入不在列表里', () => {
    const preset = LLM_PRESETS.find((p) => p.id === 'deepseek')!
    const r = modelOptions(preset, ['zzz-model', 'deepseek-flash', 'deepseek-v4-pro'])
    expect(r.map((m) => m.id)).toEqual(['deepseek-flash', 'deepseek-v4-pro', 'zzz-model'])
    expect(r.find((m) => m.id === 'zzz-model')?.note).toBe('')
    expect(modelOptions(undefined, ['a'])).toEqual([{ id: 'a', note: '' }])
  })
  it('applyPreset：切到 GLM / Kimi 时模型名换成其默认', () => {
    expect(applyPreset({ baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' }, 'glm').model).toBe('glm-5.3-flash')
    expect(applyPreset({ baseUrl: 'https://api.deepseek.com', model: 'glm-5.3-flash' }, 'kimi').model).toBe('kimi-k2.6')
  })
})
```

同步把文件顶部 import 改为：

```ts
import {
  sanitizeLlm,
  sanitizeReader,
  maskKey,
  presetIdOf,
  formatBytes,
  applyPreset,
  hostOf,
  modelOptions,
  LLM_PRESETS
} from './settingsForm'
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/shared/settingsForm.test.ts`
Expected: FAIL，`glm` 为 undefined / `hostOf is not a function`

- [ ] **Step 3: 改 `src/shared/settingsForm.ts`**

把 `PresetId` 到 `applyPreset` 整段替换为：

```ts
export type PresetId = 'deepseek' | 'doubao' | 'glm' | 'kimi' | 'ollama' | 'custom'

export interface LlmModel {
  id: string
  /** 下拉项后面的小字说明 */
  note: string
}

export interface LlmPreset {
  id: PresetId
  label: string
  baseUrl: string
  /** 该预设的默认模型名；'' 表示必须由用户填或拉取 */
  model: string
  /** 静态候选；会被「从服务拉取」的结果补齐 */
  models: readonly LlmModel[]
  /** 模型名下方的提示，'' 不显示 */
  modelHint: string
  /** key 输入框下方的提示，'' 不显示 */
  keyHint: string
}

export const LLM_PRESETS: readonly LlmPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    models: [
      { id: 'deepseek-flash', note: '默认 · 便宜 · 快' },
      { id: 'deepseek-v4-pro', note: '更强 · 更贵' }
    ],
    modelHint: '',
    keyHint: '在 platform.deepseek.com 的「API Keys」页创建'
  },
  {
    id: 'doubao',
    label: '豆包（火山方舟）',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    model: '',
    models: [],
    modelHint: '方舟需填推理接入点 ID（ep- 开头）或在「开通管理」开通后的 Model ID',
    keyHint: '在方舟控制台「API Key 管理」创建；与其他服务不通用'
  },
  {
    id: 'glm',
    label: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-5.3-flash',
    models: [
      { id: 'glm-5.3-flash', note: '轻量 · 翻译推荐' },
      { id: 'glm-4.7-flash', note: '上一代轻量' },
      { id: 'glm-5.3', note: '旗舰 · 强制思考 · 翻译慢且贵' }
    ],
    modelHint: '',
    keyHint: '在 open.bigmodel.cn 的「API Keys」创建'
  },
  {
    id: 'kimi',
    label: 'Kimi（月之暗面）',
    baseUrl: 'https://api.moonshot.cn/v1',
    model: 'kimi-k2.6',
    models: [
      { id: 'kimi-k2.6', note: '均衡 · 翻译推荐' },
      { id: 'kimi-k3', note: '最新旗舰' },
      { id: 'kimi-k3.1-pro', note: '最强 · 更贵' }
    ],
    modelHint: '',
    keyHint: '在 platform.moonshot.cn 的「API Key 管理」创建'
  },
  {
    id: 'ollama',
    label: 'Ollama（本机）',
    baseUrl: 'http://localhost:11434/v1',
    model: '',
    models: [],
    modelHint: '点「拉取列表」会读取本机 `ollama list`，也可手填，如 qwen3:8b',
    keyHint: '本机模型不校验 key，随便填一个即可'
  },
  { id: 'custom', label: '自定义', baseUrl: '', model: '', models: [], modelHint: '', keyHint: '' }
]

/** 下拉里「手动输入…」那一项的值；不会与任何真实模型名冲突 */
export const MANUAL_MODEL = '__manual__'

export function presetIdOf(baseUrl: string): PresetId {
  const norm = baseUrl.trim().replace(/\/+$/, '')
  return LLM_PRESETS.find((p) => p.id !== 'custom' && p.baseUrl === norm)?.id ?? 'custom'
}

/** 接口主机名（小写）= key 的槽位；非法地址返回 '' */
export function hostOf(baseUrl: string): string {
  try {
    return new URL(baseUrl.trim()).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** 预设静态候选 ∪ 拉取结果（去重，静态在前） */
export function modelOptions(preset: LlmPreset | undefined, fetched: readonly string[]): LlmModel[] {
  const stat = preset?.models ?? []
  const seen = new Set(stat.map((m) => m.id))
  const extra = fetched.map((id) => id.trim()).filter((id) => id && !seen.has(id) && seen.add(id))
  return [...stat, ...extra.map((id) => ({ id, note: '' }))]
}

/**
 * 切换预设：地址一定换；模型名若是"某个预设的默认值"或为空就跟着换，
 * 用户自己填的（微调名、接入点 ID）保留。自定义预设不改任何字段。
 */
export function applyPreset(
  cur: { baseUrl: string; model: string },
  id: PresetId
): { baseUrl: string; model: string } {
  const next = LLM_PRESETS.find((p) => p.id === id)
  if (!next || next.id === 'custom') return cur
  const m = cur.model.trim()
  const isPresetModel = m === '' || LLM_PRESETS.some((p) => p.model !== '' && p.model === m)
  return { baseUrl: next.baseUrl, model: isPresetModel ? next.model : cur.model }
}
```

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/shared/settingsForm.test.ts`
Expected: PASS（原 8 + 新 4）

- [ ] **Step 5: 改契约 `src/shared/types.ts`**

把 `SettingsView` 整段替换：

```ts
/** 设置页可见的配置：密钥只给掩码，按接口主机名分组（keyMasks['api.deepseek.com'] = 'sk-****1234'） */
export interface SettingsView {
  llm: Omit<LlmSettings, 'apiKey'>
  reader: ReaderSettings
  settingsPath: string
  /** 本机是否能用系统级加密；false 时密钥只能明文存 */
  secureStorage: boolean
  keyMasks: Record<string, string>
}
/** 设置页保存：只传改了的字段；apiKey 空串或省略 = 不修改（写入 hostOf(llm.baseUrl) 对应的槽位） */
export interface SettingsPatch {
  llm?: Partial<Omit<LlmSettings, 'apiKey'>>
  apiKey?: string
  reader?: Partial<ReaderSettings>
}
/** 拉取模型列表：apiKey 留空则用该域名已保存的 */
export interface ListModelsForm {
  baseUrl: string
  apiKey?: string
}
```

- [ ] **Step 6: 改 `src/shared/ipc-contract.ts`**

`IPC` 常量里 `SETTINGS_TEST` 之后加一行：

```ts
  SETTINGS_LIST_MODELS: 'settings:listModels',
```

`AppApi.settings` 的 `test` 之后加：

```ts
    listModels: (form: ListModelsForm) => Promise<Result<string[]>>
```

文件顶部的类型 import 补上 `ListModelsForm`。

- [ ] **Step 7: 改 `src/renderer/src/api/index.ts`**（类型 import 补 `ListModelsForm`）

```ts
  listModels: (form: ListModelsForm): Promise<string[]> =>
    unwrap(window.api.settings.listModels(form))
```

- [ ] **Step 8: 改 `src/preload/index.ts`**

```ts
    test: (form) => ipcRenderer.invoke(IPC.SETTINGS_TEST, form),
    listModels: (form) => ipcRenderer.invoke(IPC.SETTINGS_LIST_MODELS, form)
```

- [ ] **Step 9: 写决策 `.pm-wiki/decisions/bet3-1-keyring.md`**

```markdown
# bet③.1：key 按接口域名分槽（keyring），模型列表静态 ∪ 拉取

日期：2026-11-28

## 背景
bet③ 只有一个 key 槽位，切换服务会把上一家的 key 覆盖；模型名手填，新用户不知道填什么。

## 决定
- `settings.json` 的 `llm.apiKeyEnc` → `keyring: { <主机名>: <密文> }`。槽位按 `hostOf(baseUrl)`，不按预设：自定义服务天然分开，预设换地址不用迁数据。
- 明文回退写 `plain:<key>` 前缀，密文不带前缀；启动 `migrateKeyring` 把旧的 `apiKeyEnc` / 明文挪进 `keyring[host(llm.baseUrl)]`，幂等。
- 渲染层拿 `keyMasks: Record<host, mask>`，面板按表单里的 baseUrl 查；`Settings.llm.apiKey` 仍是主进程内存里"当前配置那把"，翻译链路不动。
- 模型候选 = 预设静态列表 ∪ 该主机拉取过的列表，末项「手动输入…」兜底；拉取走 OpenAI 兼容 `GET /models`，失败不影响手填。

## 备选与否决理由
- 按预设 id 分槽：与预设耦合，自定义服务没法分；预设换域名要迁移。
- 只做静态下拉：模型半年一换代，列表必然过时。
- 只做动态拉取：方舟等不支持 `/models` 的服务会卡死，且离线不可用。

## 后果
- 删除 key 的入口暂不做（YAGNI）。
- GLM / Kimi 的默认模型未经真实 key 验证；强制思考的模型可能把 max_tokens 耗在思考上导致译文为空，Task 5 验收时用真实 key 验证。
```

- [ ] **Step 10: `npm run typecheck`** —— 此时主进程 `ipc/settings.ts` 会报 `hasApiKey` / `keyMasks` 相关错误，属预期（Task 2 修）。只要求 shared / renderer / preload 无错。

Run: `npm run typecheck 2>&1 | Select-String "error TS"`
Expected: 只剩 `src/main/ipc/settings.ts` 的报错

- [ ] **Step 11: 提交**

```powershell
git add -A; git commit -m "feat(shared): keyring 契约、GLM/Kimi 预设、模型候选合并与 listModels 通道"
```

---

### Task 2: 主进程（modelList 服务、settingsFile keyring、IPC 接线）

**Files:**
- Create: `src/main/services/modelList.ts` + `.test.ts`
- Modify: `src/main/services/llmClient.ts`（导出 `serverDetail`）、`src/main/services/settingsFile.ts`、`src/main/index.ts`、`src/main/ipc/settings.ts`
- Test: `src/main/services/settingsFile.test.ts`

- [ ] **Step 1: 失败测试** —— 新建 `src/main/services/modelList.test.ts`

```ts
import { describe, it, expect } from 'vitest'
import { listModels } from './modelList'
import type { FetchLike } from './llmClient'

const json = (status: number, body: unknown): FetchLike =>
  async () => new Response(JSON.stringify(body), { status })

describe('listModels', () => {
  it('GET {baseUrl}/models 带 Bearer，取 data[].id 排序返回', async () => {
    const calls: Array<[string, RequestInit]> = []
    const f: FetchLike = async (url, init) => {
      calls.push([url, init])
      return new Response(
        JSON.stringify({ data: [{ id: 'b-model' }, { id: 'a-model' }, { id: 'a-model' }] }),
        { status: 200 }
      )
    }
    const r = await listModels('https://x.com/v1/', 'sk-1', f)
    expect(r).toEqual(['a-model', 'b-model'])
    expect(calls[0]?.[0]).toBe('https://x.com/v1/models')
    expect((calls[0]?.[1].headers as Record<string, string>).Authorization).toBe('Bearer sk-1')
  })
  it('没有 key → CONFIG', async () => {
    await expect(listModels('https://x.com', '  ', json(200, {}))).rejects.toMatchObject({
      code: 'CONFIG'
    })
  })
  it('401 / 404 → CONFIG 并带服务器原因；格式不对 → BAD_OUTPUT', async () => {
    await expect(
      listModels('https://x.com', 'sk', json(401, { error: { message: 'bad key' } }))
    ).rejects.toMatchObject({ code: 'CONFIG', message: expect.stringContaining('bad key') })
    await expect(
      listModels('https://x.com', 'sk', json(404, { error: { message: 'Not Found' } }))
    ).rejects.toMatchObject({ code: 'CONFIG' })
    await expect(listModels('https://x.com', 'sk', json(200, { data: 'nope' }))).rejects.toMatchObject({
      code: 'BAD_OUTPUT'
    })
  })
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/main/services/modelList.test.ts`
Expected: FAIL，`Cannot find module './modelList'`

- [ ] **Step 3: 新建 `src/main/services/modelList.ts`**

```ts
import { appError } from '@shared/errors'
import { serverDetail, type FetchLike } from './llmClient'

/** OpenAI 兼容的 `GET {baseUrl}/models`：返回排序去重后的模型 id 列表 */
export async function listModels(
  baseUrl: string,
  apiKey: string,
  fetchImpl: FetchLike = fetch,
  timeoutMs = 10000
): Promise<string[]> {
  const key = apiKey.trim()
  if (!key) throw appError('CONFIG', '没有可用的 API Key：先填写或保存该服务的 key')
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  let res: Response
  try {
    res = await fetchImpl(`${baseUrl.trim().replace(/\/+$/, '')}/models`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
      signal: ctrl.signal
    })
  } catch (e) {
    throw appError('NETWORK', `拉取模型列表失败：${e instanceof Error ? e.message : String(e)}`)
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) {
    const detail = await serverDetail(res)
    throw appError(
      'CONFIG',
      `拉取模型列表失败（HTTP ${res.status}）${detail ? `（${detail}）` : ''}；该服务可能不支持 /models，请手动输入`,
      res.status
    )
  }
  const data = ((await res.json()) as { data?: unknown })?.data
  if (!Array.isArray(data)) throw appError('BAD_OUTPUT', '模型列表格式无法识别，请手动输入')
  return [...new Set(data.map((m) => (m as { id?: unknown })?.id).filter((id): id is string => typeof id === 'string' && !!id))].sort()
}
```

在 `llmClient.ts` 把 `async function serverDetail` 改为 `export async function serverDetail`。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/main/services/modelList.test.ts`
Expected: PASS 3/3

- [ ] **Step 5: 失败测试** —— `settingsFile.test.ts`：把 `describe('settingsFile · bet③')` 整段替换为

```ts
const readRawJson = () => JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))

describe('settingsFile · 密钥钥匙串', () => {
  it('reader 缺省补默认', () => {
    ensureSettingsFile(dir)
    expect(loadSettings(dir).reader).toEqual(DEFAULT_READER)
  })
  it('保存 key：加密写进 keyring[主机名]；llm 下不再有 key 字段；留空不改', () => {
    ensureSettingsFile(dir)
    const s1 = saveSettings(
      dir,
      { apiKey: 'sk-new-123456', reader: { fontSize: 20, theme: 'dark' } },
      secrets
    )
    expect(s1.llm.apiKey).toBe('sk-new-123456')
    expect(s1.reader).toMatchObject({ fontSize: 20, theme: 'dark', palette: 'paper' })
    const raw = readRawJson()
    expect(raw.llm.apiKey).toBeUndefined()
    expect(raw.llm.apiKeyEnc).toBeUndefined()
    expect(raw.keyring['api.deepseek.com']).not.toContain('sk-new')
    expect(saveSettings(dir, { apiKey: '  ' }, secrets).llm.apiKey).toBe('sk-new-123456')
  })
  it('两家服务各存一把：按 baseUrl 主机名分槽，切回去 key 还在', () => {
    ensureSettingsFile(dir)
    saveSettings(dir, { apiKey: 'sk-deepseek-01' }, secrets)
    saveSettings(
      dir,
      { llm: { baseUrl: 'https://api.moonshot.cn/v1', model: 'kimi-k2.6' }, apiKey: 'sk-kimi-02' },
      secrets
    )
    expect(loadSettings(dir, secrets).llm.apiKey).toBe('sk-kimi-02')
    const back = saveSettings(dir, { llm: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' } }, secrets)
    expect(back.llm.apiKey).toBe('sk-deepseek-01')
    expect(Object.keys(readRawJson().keyring).sort()).toEqual(['api.deepseek.com', 'api.moonshot.cn'])
  })
  it('带 key 保存到新地址时，key 写进新地址的槽位', () => {
    ensureSettingsFile(dir)
    const s = saveSettings(
      dir,
      { llm: { baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-5.3-flash' }, apiKey: 'sk-glm-9' },
      secrets
    )
    expect(s.llm.apiKey).toBe('sk-glm-9')
    expect(Object.keys(readRawJson().keyring)).toEqual(['open.bigmodel.cn'])
  })
  it('加密不可用时明文保存（plain: 前缀），之后可用了仍能读出', () => {
    ensureSettingsFile(dir)
    saveSettings(dir, { apiKey: 'sk-fallback-123' })
    expect(readRawJson().keyring['api.deepseek.com']).toBe('plain:sk-fallback-123')
    expect(loadSettings(dir).llm.apiKey).toBe('sk-fallback-123')
    expect(loadSettings(dir, secrets).llm.apiKey).toBe('sk-fallback-123')
  })
  it('启动迁移：bet③ 的 apiKeyEnc → keyring；幂等', () => {
    ensureSettingsFile(dir)
    writeFileSync(
      join(dir, 'settings.json'),
      JSON.stringify({ llm: { baseUrl: 'https://api.deepseek.com', apiKeyEnc: secrets.encrypt('sk-legacy-1') } })
    )
    migrateKeyring(dir, secrets)
    migrateKeyring(dir, secrets)
    const raw = readRawJson()
    expect(raw.llm.apiKeyEnc).toBeUndefined()
    expect(raw.keyring['api.deepseek.com']).toBe(secrets.encrypt('sk-legacy-1'))
    expect(loadSettings(dir, secrets).llm.apiKey).toBe('sk-legacy-1')
  })
  it('启动迁移：bet② 的明文 apiKey → 加密进 keyring', () => {
    ensureSettingsFile(dir)
    writeFileSync(
      join(dir, 'settings.json'),
      JSON.stringify({ llm: { baseUrl: 'https://api.deepseek.com', apiKey: 'sk-plain-0001' } })
    )
    migrateKeyring(dir, secrets)
    expect(readRawJson().llm.apiKey).toBeUndefined()
    expect(loadSettings(dir, secrets).llm.apiKey).toBe('sk-plain-0001')
  })
  it('keyMasks：只给掩码，按主机名', () => {
    ensureSettingsFile(dir)
    saveSettings(dir, { apiKey: 'sk-abcdef1234' }, secrets)
    expect(keyMasks(dir, secrets)).toEqual({ 'api.deepseek.com': 'sk-****1234' })
    expect(keyFor(dir, secrets, 'https://api.deepseek.com')).toBe('sk-abcdef1234')
    expect(keyFor(dir, secrets, 'https://other.com/v1')).toBe('')
  })
  it('不合法的保存 → CONFIG，文件不动', () => {
    ensureSettingsFile(dir)
    const before = readFileSync(join(dir, 'settings.json'), 'utf8')
    expect(() => saveSettings(dir, { llm: { baseUrl: 'nope' } })).toThrowError(
      expect.objectContaining({ code: 'CONFIG' })
    )
    expect(readFileSync(join(dir, 'settings.json'), 'utf8')).toBe(before)
  })
})
```

import 行改为：

```ts
import {
  keyFor,
  keyMasks,
  lastDirOf,
  loadSettings,
  rememberLastDir,
  ensureSettingsFile,
  saveSettings,
  migrateKeyring
} from './settingsFile'
```

`secretStore` 的接口是 `encrypt / decrypt`（已核对），测试里直接用。

- [ ] **Step 6: 跑测试确认失败**

Run: `npx vitest run src/main/services/settingsFile.test.ts`
Expected: FAIL，`migrateKeyring is not a function` 等

- [ ] **Step 7: 重写 `src/main/services/settingsFile.ts` 的密钥部分**（文件头 import 补 `hostOf`、`maskKey`；`migrateApiKey` / `readApiKey` / `loadSettings` / `saveSettings` 替换）

```ts
const PLAIN_PREFIX = 'plain:'

const keyringOf = (raw: Raw): Record<string, unknown> =>
  (raw.keyring as Record<string, unknown>) ?? {}

/** 一条密文 → 明文；解不开返回 ''（按未配置处理） */
function decryptEntry(v: unknown, secrets?: SecretStore): string {
  if (typeof v !== 'string' || !v) return ''
  if (v.startsWith(PLAIN_PREFIX)) return v.slice(PLAIN_PREFIX.length)
  if (!secrets?.available) return ''
  try {
    return secrets.decrypt(v)
  } catch {
    return ''
  }
}

function encryptEntry(key: string, secrets?: SecretStore): string {
  return secrets?.available ? secrets.encrypt(key) : PLAIN_PREFIX + key
}

/** 所有槽位的明文 key：主机名 → key */
export function readKeyring(userDataPath: string, secrets?: SecretStore): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [host, v] of Object.entries(keyringOf(readRaw(userDataPath)))) {
    const k = decryptEntry(v, secrets)
    if (k) out[host] = k
  }
  return out
}

/** 给设置页：主机名 → 掩码 */
export function keyMasks(userDataPath: string, secrets?: SecretStore): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [host, k] of Object.entries(readKeyring(userDataPath, secrets))) out[host] = maskKey(k)
  return out
}

/** 某个服务已保存的 key（测试连接 / 拉取列表时表单留空用） */
export function keyFor(userDataPath: string, secrets: SecretStore | undefined, baseUrl: string): string {
  const host = hostOf(baseUrl)
  return host ? (readKeyring(userDataPath, secrets)[host] ?? '') : ''
}

/**
 * 启动时把旧字段挪进 keyring（幂等）：
 * - bet③ 的 `llm.apiKeyEnc`（密文）→ 原样挪；
 * - bet② 的明文 `llm.apiKey` → 能加密就加密，否则 plain: 前缀。
 * 槽位 = llm.baseUrl 的主机名。
 */
export function migrateKeyring(userDataPath: string, secrets: SecretStore): void {
  const raw = readRaw(userDataPath)
  const llm = llmOf(raw)
  const enc = llm.apiKeyEnc
  const plain = llm.apiKey
  if (typeof enc !== 'string' && typeof plain !== 'string') return
  const host = hostOf(String(llm.baseUrl ?? DEFAULT_SETTINGS.llm.baseUrl))
  if (!host) return
  const keyring = { ...keyringOf(raw) }
  if (typeof enc === 'string' && enc && !(host in keyring)) keyring[host] = enc
  if (typeof plain === 'string' && plain) {
    keyring[host] = secrets.available ? secrets.encrypt(plain) : PLAIN_PREFIX + plain
  }
  const nextLlm = { ...llm }
  delete nextLlm.apiKey
  delete nextLlm.apiKeyEnc
  writeRaw(userDataPath, { ...raw, llm: nextLlm, keyring })
}

/** 读 settings.json，缺字段用默认值补齐；损坏返回默认值。apiKey = keyring 里当前 baseUrl 那把 */
export function loadSettings(userDataPath: string, secrets?: SecretStore): Settings {
  const raw = readRaw(userDataPath)
  const merged: LlmSettings = { ...DEFAULT_SETTINGS.llm, ...(llmOf(raw) as Partial<LlmSettings>) }
  let llm: LlmPublic
  try {
    llm = sanitizeLlm(publicOf(merged), DEFAULT_SETTINGS.llm)
  } catch {
    llm = { ...DEFAULT_SETTINGS.llm }
  }
  return {
    llm: { ...llm, apiKey: keyFor(userDataPath, secrets, llm.baseUrl) },
    reader: sanitizeReader((raw.reader as Partial<ReaderSettings>) ?? {}, DEFAULT_READER),
    ...(typeof raw.lastDir === 'string' && raw.lastDir ? { lastDir: raw.lastDir } : {})
  }
}

/** 应用补丁并写回；不合法抛 CONFIG 且不动文件；apiKey 写进（新）baseUrl 主机名的槽位；返回写入后的完整配置 */
export function saveSettings(
  userDataPath: string,
  patch: SettingsPatch,
  secrets?: SecretStore
): Settings {
  const raw = readRaw(userDataPath)
  const current = loadSettings(userDataPath, secrets)
  const currentPublic = publicOf(current.llm)
  const llm = sanitizeLlm({ ...currentPublic, ...(patch.llm ?? {}) }, currentPublic)
  const reader = sanitizeReader({ ...current.reader, ...(patch.reader ?? {}) }, current.reader)
  const nextLlm: Record<string, unknown> = { ...llmOf(raw), ...llm }
  delete nextLlm.apiKey
  delete nextLlm.apiKeyEnc
  const keyring = { ...keyringOf(raw) }
  const key = patch.apiKey?.trim()
  const host = hostOf(llm.baseUrl)
  if (key && host) keyring[host] = encryptEntry(key, secrets)
  writeRaw(userDataPath, { ...raw, llm: nextLlm, reader, keyring })
  return loadSettings(userDataPath, secrets)
}
```

注意：上面迁移分支里，若 `llm.apiKeyEnc` 与明文同时存在，明文优先写（它更新）；若该槽位已有值且没有明文，不覆盖。`ensureSettingsFile` 不变。

- [ ] **Step 8: 跑测试确认通过**

Run: `npx vitest run src/main/services/settingsFile.test.ts`
Expected: PASS（4 + 9）

- [ ] **Step 9: 改 `src/main/ipc/settings.ts`**

import 改为：

```ts
import { keyFor, keyMasks, loadSettings, saveSettings, settingsPath } from '../services/settingsFile'
import { testConnection } from '../services/connectionTest'
import { listModels } from '../services/modelList'
```

`toView` 与两个 handler 改为：

```ts
const toView = (deps: SettingsDeps): SettingsView => {
  const { apiKey: _apiKey, ...llm } = loadSettings(deps.userDataPath, deps.secrets).llm
  return {
    llm,
    reader: loadSettings(deps.userDataPath, deps.secrets).reader,
    settingsPath: settingsPath(deps.userDataPath),
    secureStorage: deps.secrets.available,
    keyMasks: keyMasks(deps.userDataPath, deps.secrets)
  }
}
```

```ts
  ipcMain.handle(IPC.SETTINGS_TEST, (_e, form: ConnectionTestForm) =>
    wrap(() => {
      const apiKey = form.apiKey?.trim() || keyFor(deps.userDataPath, deps.secrets, form.baseUrl)
      return testConnection({ ...form, apiKey })
    })
  )
  ipcMain.handle(IPC.SETTINGS_LIST_MODELS, (_e, form: ListModelsForm) =>
    wrap(() =>
      listModels(form.baseUrl, form.apiKey?.trim() || keyFor(deps.userDataPath, deps.secrets, form.baseUrl))
    )
  )
```

`_apiKey` 会被 eslint `no-unused-vars` 拦（bet③ 踩过）——用 `publicOf` 风格改为：

```ts
const s = loadSettings(deps.userDataPath, deps.secrets)
const { baseUrl, model, temperature, timeoutMs, concurrency } = s.llm
return { llm: { baseUrl, model, temperature, timeoutMs, concurrency }, reader: s.reader, settingsPath: settingsPath(deps.userDataPath), secureStorage: deps.secrets.available, keyMasks: keyMasks(deps.userDataPath, deps.secrets) }
```

类型 import 补 `ListModelsForm`，`maskKey` import 删除。

- [ ] **Step 10: 改 `src/main/index.ts`**

`migrateApiKey` → `migrateKeyring`（import 与第 61 行调用两处）。

- [ ] **Step 11: `npm run qa`**

Run: `npm run qa`
Expected: typecheck 只剩渲染层 `hasApiKey` 相关报错（Task 3 修）；`npm test` 全绿（modelList 3 + settingsFile 13 + 其余）

- [ ] **Step 12: 提交**

```powershell
git add -A; git commit -m "feat(main): keyring 存取与迁移、/models 拉取服务、IPC 接线"
```

---

### Task 3: 渲染层 store（keyMasks、按域名的模型列表）

**Files:**
- Modify: `src/renderer/src/stores/useSettingsStore.ts`
- Test: `src/renderer/src/stores/useSettingsStore.test.ts`

- [ ] **Step 1: 失败测试** —— store 测试的 `view` fixture 改为

```ts
const view = {
  llm: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash', temperature: 0.3, timeoutMs: 30000, concurrency: 4 },
  reader: { fontSize: 17, lineSpacing: 'normal' as const, theme: 'system' as const, palette: 'paper' as const },
  settingsPath: 'x',
  secureStorage: true,
  keyMasks: { 'api.deepseek.com': 'sk-****1234' } as Record<string, string>
}
```

`vi.mock` 的 `settingsApi` 加 `listModels: vi.fn()`。追加两个用例：

```ts
  it('keyMask 按表单里的地址查；configured 看当前配置的主机', async () => {
    const s = useSettingsStore()
    await s.load()
    expect(s.keyMask('https://api.deepseek.com')).toBe('sk-****1234')
    expect(s.keyMask('https://api.moonshot.cn/v1')).toBe('')
    expect(s.configured).toBe(true)
  })
  it('listModels 按主机缓存；失败把原因放进 modelsMessage', async () => {
    const s = useSettingsStore()
    await s.load()
    vi.mocked(settingsApi.listModels).mockResolvedValueOnce(['kimi-k2.6', 'kimi-k3'])
    await s.listModels({ baseUrl: 'https://api.moonshot.cn/v1' })
    expect(settingsApi.listModels).toHaveBeenCalledWith({ baseUrl: 'https://api.moonshot.cn/v1', apiKey: '' })
    expect(s.modelsFor('https://api.moonshot.cn/v1')).toEqual(['kimi-k2.6', 'kimi-k3'])
    expect(s.modelsState).toBe('done')
    vi.mocked(settingsApi.listModels).mockRejectedValueOnce({ code: 'CONFIG', message: 'no /models', retryable: false })
    await s.listModels({ baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', apiKey: 'k' })
    expect(s.modelsState).toBe('error')
    expect(s.modelsMessage).toContain('no /models')
    expect(s.modelsFor('https://ark.cn-beijing.volces.com/api/v3')).toEqual([])
  })
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/renderer/src/stores/useSettingsStore.test.ts`
Expected: FAIL，`s.keyMask is not a function`

- [ ] **Step 3: 改 `useSettingsStore.ts`**

import 补 `hostOf`（from `@shared/settingsForm`）与 `ListModelsForm`。`configured` 改为：

```ts
  const configured = computed(() => {
    const v = view.value
    return !!v && !!v.keyMasks[hostOf(v.llm.baseUrl)]
  })
```

在 `test()` 之后加：

```ts
  /** 主机名 → 拉取过的模型列表（只存内存，重开程序清空） */
  const modelsByHost = ref<Record<string, string[]>>({})
  const modelsState = ref<'idle' | 'loading' | 'done' | 'error'>('idle')
  const modelsMessage = ref('')

  const keyMask = (baseUrl: string): string => view.value?.keyMasks[hostOf(baseUrl)] ?? ''
  const modelsFor = (baseUrl: string): string[] => modelsByHost.value[hostOf(baseUrl)] ?? []

  async function listModels(form: ListModelsForm): Promise<void> {
    modelsState.value = 'loading'
    modelsMessage.value = ''
    try {
      const list = await settingsApi.listModels({ baseUrl: form.baseUrl, apiKey: form.apiKey?.trim() ?? '' })
      modelsByHost.value = { ...modelsByHost.value, [hostOf(form.baseUrl)]: list }
      modelsState.value = 'done'
      modelsMessage.value = list.length ? `已拉取 ${list.length} 个模型` : '服务返回了空列表，请手动输入'
    } catch (e) {
      modelsState.value = 'error'
      modelsMessage.value = (e as AppError).message
    }
  }
```

`return { ... }` 补 `modelsState, modelsMessage, keyMask, modelsFor, listModels`。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/renderer/src/stores/useSettingsStore.test.ts`
Expected: PASS 8/8

- [ ] **Step 5: `npm run typecheck`** —— 只剩 `SettingsPanel.vue` / 其测试的 `hasApiKey` 报错（Task 4 修）

- [ ] **Step 6: 提交**

```powershell
git add -A; git commit -m "feat(renderer): 设置 store 支持按域名查 key 掩码与模型列表"
```

---

### Task 4: 设置面板（key 提示按域名、模型下拉 + 拉取 + 手动输入）

**Files:**
- Modify: `src/renderer/src/features/settings/SettingsPanel.vue`
- Test: `src/renderer/src/features/settings/SettingsPanel.test.ts`

- [ ] **Step 1: 失败测试** —— 面板测试：`view` fixture 同 Task 3（删 `hasApiKey / apiKeyMasked`，加 `keyMasks`）；`vi.mock` 的 settingsApi 加 `listModels: vi.fn()`。第一个用例断言 `'sk-****1234'` 保留。追加：

```ts
  it('模型下拉：静态候选 + 手动输入；选「手动输入」露出文本框；选中即改表单', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    const sel = w.find('[data-testid="model-select"]')
    expect(sel.findAll('option').map((o) => o.attributes('value'))).toEqual([
      'deepseek-flash', 'deepseek-v4-pro', '__manual__'
    ])
    expect(w.find('[data-testid="model"]').exists()).toBe(false) // 当前值在列表里，不露文本框
    await sel.setValue('deepseek-v4-pro')
    expect(w.find('[data-testid="model"]').exists()).toBe(false)
    await sel.setValue('__manual__')
    const input = w.find('[data-testid="model"]')
    expect(input.exists()).toBe(true)
    expect((input.element as HTMLInputElement).value).toBe('deepseek-v4-pro')
    await input.setValue('my-ep-123')
    await w.find('[data-testid="save"]').trigger('click')
    await flushPromises()
    expect(vi.mocked(settingsApi.save).mock.calls[0]?.[0].llm?.model).toBe('my-ep-123')
    w.unmount()
  })
  it('当前模型不在候选里（如方舟接入点）→ 下拉显示手动输入，文本框预填', async () => {
    vi.mocked(settingsApi.get).mockResolvedValueOnce({
      ...view,
      llm: { ...view.llm, baseUrl: 'https://ark.cn-beijing.volces.com/api/v3', model: 'ep-abc' }
    })
    const s = useSettingsStore()
    s.open = true
    await s.load()
    const w = mount(SettingsPanel, { attachTo: document.body })
    expect((w.find('[data-testid="model-select"]').element as HTMLSelectElement).value).toBe('__manual__')
    expect((w.find('[data-testid="model"]').element as HTMLInputElement).value).toBe('ep-abc')
    expect(w.text()).toContain('接入点')
    w.unmount()
  })
  it('拉取列表：用表单 key（空则传空，主进程回退）并合并进下拉', async () => {
    vi.mocked(settingsApi.listModels).mockResolvedValueOnce(['deepseek-x1'])
    const w = mount(SettingsPanel, { attachTo: document.body })
    await w.find('[data-testid="fetch-models"]').trigger('click')
    await flushPromises()
    expect(settingsApi.listModels).toHaveBeenCalledWith({ baseUrl: 'https://api.deepseek.com', apiKey: '' })
    expect(w.find('[data-testid="model-select"]').findAll('option').map((o) => o.attributes('value'))).toEqual([
      'deepseek-flash', 'deepseek-v4-pro', 'deepseek-x1', '__manual__'
    ])
    expect(w.text()).toContain('已拉取 1 个')
    w.unmount()
  })
  it('key 提示按表单里的地址显示对应服务的掩码', async () => {
    const w = mount(SettingsPanel, { attachTo: document.body })
    expect(w.text()).toContain('sk-****1234')
    await w.find('select').setValue('kimi') // 预设下拉是页面里第一个 select
    expect(w.text()).not.toContain('sk-****1234')
    expect(w.text()).toContain('留空则不修改') // 没有 key 时的 placeholder 文案不进 text()，这里断言提示语
    w.unmount()
  })
```

第四个用例的 `expect(w.text()).toContain('留空则不修改')` 会失败（placeholder 不进 `text()`），改为断言 `w.find('[data-testid="apikey"]').attributes('placeholder')` 为 `'粘贴你的 key'`。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/renderer/src/features/settings/SettingsPanel.test.ts`
Expected: FAIL，`model-select` 不存在

- [ ] **Step 3: 改 `SettingsPanel.vue`** `<script setup>`

import 补 `MANUAL_MODEL, hostOf, modelOptions`。在 `preset` 之后加：

```ts
const savedKeyMask = computed(() => settings.keyMask(form.baseUrl))
const modelList = computed(() => modelOptions(preset.value, settings.modelsFor(form.baseUrl)))
/** 下拉当前值：表单模型在候选里就是它，否则显示「手动输入」 */
const modelSelect = computed({
  get: () => (modelList.value.some((m) => m.id === form.model.trim()) ? form.model.trim() : MANUAL_MODEL),
  set: (id: string) => {
    if (id !== MANUAL_MODEL) form.model = id
  }
})
const manualMode = computed(() => modelSelect.value === MANUAL_MODEL)
async function fetchModels(): Promise<void> {
  await settings.listModels({ baseUrl: form.baseUrl, apiKey: form.apiKey })
}
```

- [ ] **Step 4: 改模板** —— 「模型名」输入框那段替换为：

```html
          <div class="sp-field">
            <span>模型名</span>
            <div class="sp-model">
              <select v-model="modelSelect" data-testid="model-select">
                <option v-for="m in modelList" :key="m.id" :value="m.id">{{ m.id }}{{ m.note ? ` · ${m.note}` : '' }}</option>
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
              <button type="button" class="sp-btn" data-testid="fetch-models" :disabled="settings.modelsState === 'loading'" @click="fetchModels">
                {{ settings.modelsState === 'loading' ? '拉取中…' : '拉取列表' }}
              </button>
            </div>
          </div>
          <p v-if="settings.modelsMessage || preset?.modelHint" class="sp-hint sp-under" :class="{ 'sp-test': settings.modelsState === 'error' }">
            {{ settings.modelsMessage || preset.modelHint }}
          </p>
```

API Key 输入框与下方提示改为：

```html
              :placeholder="savedKeyMask ? '留空则不修改' : '粘贴这家服务的 key'"
            />
          </label>
          <p v-if="preset?.keyHint || savedKeyMask" class="sp-hint sp-under">
            <template v-if="savedKeyMask">这家服务已保存：{{ savedKeyMask }}。</template>
            {{ preset?.keyHint }}
          </p>
```

样式追加：

```css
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
```

- [ ] **Step 5: 跑测试确认通过**

Run: `npx vitest run src/renderer/src/features/settings/SettingsPanel.test.ts`
Expected: PASS（原 6 + 新 4）

- [ ] **Step 6: `npm run qa` 全绿，提交**

```powershell
npm run qa; git add -A; git commit -m "feat(renderer): 模型下拉（候选 ∪ 拉取 ∪ 手动）、key 提示按服务"
```

---

### Task 5: 文档同步 + 真实验证

**Files:**
- Modify: `docs/prototype/bet1-ugly-version/spec.md`、`README.md`、`.pm-wiki/log.md`

- [ ] **Step 1: spec.md**

- §2 `SettingsView` 改为含 `keyMasks: Record<string,string>`，删 `hasApiKey / apiKeyMasked`；加 `ListModelsForm`。
- §3 表加一行 `settings:listModels ③.1 | ListModelsForm | string[] | GET {baseUrl}/models，key 留空用该主机已存的`；`IPC` 常量与 `AppApi` 同步。
- §5.1 签名改为 `loadSettings / saveSettings / migrateKeyring / keyMasks / keyFor / readKeyring`，落盘形状改 `keyring`，写明明文 `plain:` 前缀。
- 新增 `### 5.8 modelList.ts（③.1）`：`listModels(baseUrl, apiKey, fetchImpl?, timeoutMs = 10000): Promise<string[]>`。
- §6.3 store 加 `modelsByHost / modelsState / modelsMessage / keyMask / modelsFor / listModels`；§6.2 `SettingsPanel` 行补"模型下拉 = 预设候选 ∪ 拉取 ∪ 手动输入"。
- `LLM_PRESETS` 五家（DeepSeek / 豆包 / 智谱 GLM / Kimi / Ollama）+ 自定义，在 §1 目录树 `settingsForm.ts` 说明里点一下。

- [ ] **Step 2: README.md**

- 「配置模型」表格加 GLM、Kimi 两行（地址、模型名示例、key 申请入口），豆包行保留。
- 说明模型名是下拉：候选来自内置 + 「拉取列表」，没有的选手动输入。
- `settings.json` 示例改 `keyring`，说明"每家服务各存一把，按接口域名分，自动迁移"。
- 已知限制加：GLM / Kimi 的默认模型是否适合翻译（思考模型可能译文为空）以实际测试为准。

- [ ] **Step 3: log.md 追加 bet③.1 记录**（设计决定、与计划偏差、qa 结果）。

- [ ] **Step 4: 真实链路验证（临时测试，跑完删除）** `src/main/services/tmp-real.test.ts`

```ts
import { readFileSync } from 'node:fs'
import { it, expect } from 'vitest'
import { listModels } from './modelList'

it('real listModels deepseek', async () => {
  const line = readFileSync('D:/豆包工作/个人项目/personal program/bilingual-reader/spikes/.env', 'utf8')
    .split(/\r?\n/).find((l) => l.startsWith('DEEPSEEK_API_KEY='))!
  const list = await listModels('https://api.deepseek.com', line.slice('DEEPSEEK_API_KEY='.length).trim())
  console.log('MODELS|' + list.join(','))
  expect(list).toContain('deepseek-flash')
}, 30000)
```

Run: `npx vitest run src/main/services/tmp-real.test.ts 2>&1 | Select-String "MODELS\||Tests "`，然后 `Remove-Item src\main\services\tmp-real.test.ts`。
Expected: 输出含 `deepseek-flash,deepseek-v4-pro`，Tests 1 passed。

- [ ] **Step 5: 提交**

```powershell
git add -A; git commit -m "docs: bet③.1 契约同步、README、日志"
```

---

### Task 6: 用户手工验收（主进程改动需重开程序）

1. 重开程序后 `settings.json`：`llm` 下不再有 `apiKeyEnc`，出现 `keyring: { "api.deepseek.com": "…" }`；设置页 DeepSeek 预设下显示"这家服务已保存：sk-\*\*\*\*xxxx"。
2. 切到「豆包」：模型名下拉只有「手动输入…」，文本框空；key 提示不再是 DeepSeek 的掩码。填方舟 key + 接入点 ID → 测试连接绿 → 保存。
3. 切回「DeepSeek」：模型名自动回到 `deepseek-flash`，提示"这家服务已保存：sk-\*\*\*\*xxxx"（**不用重填**）→ 测试连接绿。
4. 切到「智谱 GLM」：下拉有 glm-5.3-flash / glm-4.7-flash / glm-5.3；点「拉取列表」→ 提示"已拉取 n 个模型"，下拉变多。
5. 切到「Kimi」：同上。
6. 在 DeepSeek 下选手动输入，填一个乱七八糟的名字保存 → 翻译横幅提示模型不存在；改回 `deepseek-flash` 保存 → 恢复。
7. （有 GLM / Kimi key 的话）各保存一次并用 `glm-5.3-flash` / `kimi-k2.6` 翻译一章前 8 段：译文非空、有注释。若为空，记录在 log 并把该模型 note 改为"不适合翻译"。

---

## 自审

- **覆盖**：按服务存 key（Task 1 契约 + Task 2 存取 / 迁移 / IPC + Task 3 store + Task 4 面板）；模型下拉（Task 1 `modelOptions` + Task 3 `listModels` + Task 4 UI）；新增 GLM / Kimi（Task 1 预设）；`/models` 拉取（Task 2 `modelList` + Task 4 按钮）；迁移幂等（Task 2 测试）；真实链路（Task 5 Step 4）。
- **占位符扫描**：无 TBD / TODO；每个代码步骤都有完整代码。
- **类型一致**：`SettingsView.keyMasks`（T1）→ `toView`（T2）→ `keyMask()`（T3）→ `savedKeyMask`（T4）；`ListModelsForm`（T1）→ `settingsApi.listModels`（T1）→ `listModels()`（T3）→ `fetchModels()`（T4）；`hostOf`（T1）→ `keyFor / migrateKeyring / saveSettings`（T2）→ store（T3）→ 面板（T4）；`modelOptions(preset, fetched)` 签名 T1 定义、T4 使用一致。
- **已知风险**：① GLM / Kimi 模型名以 2026-11 官方文档为准，实现时若 Task 5 验证发现译文为空，调整默认模型而不是改请求参数；② 方舟是否支持 `/models` 未验证，不支持时靠手填。
