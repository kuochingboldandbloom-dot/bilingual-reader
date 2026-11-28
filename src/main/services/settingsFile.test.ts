import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_READER } from '@shared/types'
import {
  lastDirOf,
  loadSettings,
  rememberLastDir,
  ensureSettingsFile,
  saveSettings,
  migrateApiKey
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

describe('settingsFile', () => {
  it('文件不存在时写入默认模板并返回路径', () => {
    const p = ensureSettingsFile(dir)
    expect(p.endsWith('settings.json')).toBe(true)
    const onDisk = JSON.parse(readFileSync(p, 'utf8'))
    expect(onDisk.llm.model).toBe('deepseek-flash')
    expect(onDisk.llm.apiKey).toBe('')
    expect(loadSettings(dir).llm.baseUrl).toBe('https://api.deepseek.com')
  })

  it('缺字段时用默认值补齐，不改用户填的值', () => {
    ensureSettingsFile(dir)
    writeFileSync(
      join(dir, 'settings.json'),
      JSON.stringify({ llm: { apiKey: 'sk-test', model: 'my-model' } })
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

  it('rememberLastDir 只改 lastDir，保留 apiKey', () => {
    ensureSettingsFile(dir)
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ llm: { apiKey: 'sk-keep' } }))
    rememberLastDir(dir, join(dir, 'books', 'a.txt'))
    const s = loadSettings(dir)
    expect(s.llm.apiKey).toBe('sk-keep')
    expect(s.lastDir).toBe(join(dir, 'books'))
    expect(lastDirOf(s)).toBeUndefined() // 目录不存在时不作为对话框起始路径
    rememberLastDir(dir, join(dir, 'a.txt'))
    expect(lastDirOf(loadSettings(dir))).toBe(dir)
  })
})

describe('settingsFile · bet③', () => {
  it('reader 缺省补默认', () => {
    ensureSettingsFile(dir)
    expect(loadSettings(dir).reader).toEqual(DEFAULT_READER)
  })
  it('保存：加密写入 apiKeyEnc 并删除明文；留空 key 不改', () => {
    ensureSettingsFile(dir)
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ llm: { apiKey: 'sk-plain-0001' } }))
    const s1 = saveSettings(
      dir,
      { apiKey: 'sk-new-123456', reader: { fontSize: 20, theme: 'dark' } },
      secrets
    )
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
    expect(loadSettings(dir).llm.apiKey).toBe('sk-fallback-123')
  })
  it('启动迁移：明文 → 密文', () => {
    ensureSettingsFile(dir)
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ llm: { apiKey: 'sk-migrate-123' } }))
    migrateApiKey(dir, secrets)
    const raw = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
    expect(raw.llm.apiKey).toBeUndefined()
    expect(loadSettings(dir, secrets).llm.apiKey).toBe('sk-migrate-123')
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
