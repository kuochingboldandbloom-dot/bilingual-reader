// 临时探针：验证 Electron safeStorage 在本机是否可用（跑完即删）
const { app, safeStorage } = require('electron')
app.whenReady().then(() => {
  const out = { platform: process.platform, electron: process.versions.electron }
  try {
    out.available = safeStorage.isEncryptionAvailable()
    out.backend =
      process.platform === 'win32'
        ? safeStorage.getSelectedStorageBackend?.()
        : safeStorage.getDefaultEngine?.()
    const secret = 'sk-probe-' + Date.now()
    const buf = safeStorage.encryptString(secret)
    out.cipherBytes = buf.length
    out.base64 = buf.toString('base64')
    out.roundTrip = safeStorage.decryptString(buf) === secret
  } catch (e) {
    out.error = String(e && e.message ? e.message : e)
  }
  console.log('PROBE ' + JSON.stringify(out))
  app.quit()
})
