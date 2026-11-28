import { app, shell, dialog, BrowserWindow, nativeTheme, safeStorage } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { createBookService } from './services/bookService'
import {
  ensureSettingsFile,
  lastDirOf,
  loadSettings,
  migrateKeyring,
  rememberLastDir
} from './services/settingsFile'
import { createSecretStore } from './services/secretStore'
import { createTranslationCache } from './services/translationCache'
import { registerBookHandlers } from './ipc/book'
import { registerSettingsHandlers } from './ipc/settings'
import { registerTranslateHandlers } from './ipc/translate'

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f6f1e7',
    ...(process.platform === 'linux' ? { icon } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.bilingual-reader')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  const userData = app.getPath('userData')
  const secrets = createSecretStore(safeStorage)
  ensureSettingsFile(userData)
  migrateKeyring(userData, secrets)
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

  const books = createBookService({
    pickFile: async () => {
      const win = BrowserWindow.getAllWindows()[0]
      if (!win) return undefined
      const picked = await dialog.showOpenDialog(win, {
        title: '打开书籍',
        defaultPath: lastDirOf(loadSettings(userData, secrets)),
        properties: ['openFile'],
        filters: [{ name: '书籍', extensions: ['txt', 'md', 'epub'] }]
      })
      const file = picked.canceled ? undefined : picked.filePaths[0]
      if (file) rememberLastDir(userData, file)
      return file
    }
  })
  registerBookHandlers(books)
  registerTranslateHandlers(() => loadSettings(userData, secrets).llm, cache)
  app.on('will-quit', () => cache.flush())

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
