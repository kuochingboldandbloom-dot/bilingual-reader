import { describe, it, expect } from 'vitest'
import { createSecretStore, type SafeStorageLike } from './secretStore'

const fake = (available = true): SafeStorageLike => ({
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
