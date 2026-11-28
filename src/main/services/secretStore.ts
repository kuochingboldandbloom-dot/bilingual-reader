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
