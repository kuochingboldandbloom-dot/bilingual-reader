import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_READER } from '@shared/types'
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
import { createSecretStore } from './secretStore'

const secrets = createSecretStore({
  isEncryptionAvailable: () => true,
  encryptString: (s) => new TextEncoder().encode('enc:' + s),
  decryptString: (b) => new TextDecoder().decode(b).replace(/^enc:/, '')
})

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'br-settings-'))
})
const readRawJson = (): Record<string, unknown> =>
  JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')) as Record<string, unknown>

describe('settingsFile', () => {
  it('文件不存在时写入默认模板并返回路径', () => {
    const p = ensureSettingsFile(dir)
    expect(p.endsWith('settings.json')).toBe(true)
    const onDisk = readRawJson()
    expect((onDisk.llm as { model: string }).model).toBe('deepseek-flash')
    expect(loadSettings(dir).llm.baseUrl).toBe('https://api.deepseek.com')
  })

  it('缺字段时用默认值补齐，不改用户填的值', () => {
    ensureSettingsFile(dir)
    writeFileSync(
      join(dir, 'settings.json'),
      JSON.stringify({
        llm: { model: 'my-model' },
        keyring: { 'api.deepseek.com': 'plain:sk-test' }
      })
    )
    const s = loadSettings(dir).llm
    expect(s.apiKey).toBe('sk-test')
    expect(s.model).toBe('my-model')
    expect(s.baseUrl).toBe('https://api.deepseek.com')
    expect(s.timeoutMs).toBe(30000)
  })

  it('文件损坏时回退默认值', () => {
    writeFileSync(join(dir, 'settings.json'), '{not json')
    expect(loadSettings(dir).llm.model).toBe('deepseek-flash')
  })

  it('rememberLastDir 只改 lastDir，保留 keyring', () => {
    ensureSettingsFile(dir)
    saveSettings(dir, { apiKey: 'sk-keep' })
    rememberLastDir(dir, join(dir, 'books', 'a.txt'))
    const s = loadSettings(dir)
    expect(s.llm.apiKey).toBe('sk-keep')
    expect(s.lastDir).toBe(join(dir, 'books'))
    expect(lastDirOf(s)).toBeUndefined() // 目录不存在时不作为对话框起始路径
    rememberLastDir(dir, join(dir, 'a.txt'))
    expect(lastDirOf(loadSettings(dir))).toBe(dir)
  })
})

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
    const llm = readRawJson().llm as Record<string, unknown>
    expect(llm.apiKey).toBeUndefined()
    expect(llm.apiKeyEnc).toBeUndefined()
    expect((readRawJson().keyring as Record<string, string>)['api.deepseek.com']).not.toContain(
      'sk-new'
    )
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
    const back = saveSettings(
      dir,
      { llm: { baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' } },
      secrets
    )
    expect(back.llm.apiKey).toBe('sk-deepseek-01')
    expect(Object.keys(readRawJson().keyring as object).sort()).toEqual([
      'api.deepseek.com',
      'api.moonshot.cn'
    ])
  })
  it('带 key 保存到新地址时，key 写进新地址的槽位', () => {
    ensureSettingsFile(dir)
    const s = saveSettings(
      dir,
      {
        llm: { baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-5.3-flash' },
        apiKey: 'sk-glm-9'
      },
      secrets
    )
    expect(s.llm.apiKey).toBe('sk-glm-9')
    expect(Object.keys(readRawJson().keyring as object)).toEqual(['open.bigmodel.cn'])
  })
  it('加密不可用时明文保存（plain: 前缀），之后可用了仍能读出', () => {
    ensureSettingsFile(dir)
    saveSettings(dir, { apiKey: 'sk-fallback-123' })
    expect((readRawJson().keyring as Record<string, string>)['api.deepseek.com']).toBe(
      'plain:sk-fallback-123'
    )
    expect(loadSettings(dir).llm.apiKey).toBe('sk-fallback-123')
    expect(loadSettings(dir, secrets).llm.apiKey).toBe('sk-fallback-123')
  })
  it('启动迁移：bet③ 的 apiKeyEnc → keyring；幂等', () => {
    ensureSettingsFile(dir)
    writeFileSync(
      join(dir, 'settings.json'),
      JSON.stringify({
        llm: { baseUrl: 'https://api.deepseek.com', apiKeyEnc: secrets.encrypt('sk-legacy-1') }
      })
    )
    migrateKeyring(dir, secrets)
    migrateKeyring(dir, secrets)
    const raw = readRawJson()
    expect((raw.llm as Record<string, unknown>).apiKeyEnc).toBeUndefined()
    expect((raw.keyring as Record<string, string>)['api.deepseek.com']).toBe(
      secrets.encrypt('sk-legacy-1')
    )
    expect(loadSettings(dir, secrets).llm.apiKey).toBe('sk-legacy-1')
  })
  it('启动迁移：bet② 的明文 apiKey → 加密进 keyring', () => {
    ensureSettingsFile(dir)
    writeFileSync(
      join(dir, 'settings.json'),
      JSON.stringify({ llm: { baseUrl: 'https://api.deepseek.com', apiKey: 'sk-plain-0001' } })
    )
    migrateKeyring(dir, secrets)
    expect((readRawJson().llm as Record<string, unknown>).apiKey).toBeUndefined()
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
