import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { lastDirOf, loadSettings, rememberLastDir, ensureSettingsFile } from './settingsFile'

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
