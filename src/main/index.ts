import { app, shell, dialog, BrowserWindow, nativeTheme, safeStorage } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import icon from '../../resources/icon.png?asset'
import { createBookService } from './services/bookService'
import { createLibrary } from './services/library'
import { createShelfService } from './services/shelfService'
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
import { registerShelfHandlers } from './ipc/shelf'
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
    // 安装版的窗口图标取自 exe；这一行管的是开发模式下窗口左上角与任务栏（macOS 会忽略）
    icon,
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

// 只允许开一个：装好以后连点两次桌面图标，不该开两个程序同时写 shelf.json 和 settings.json。
// 开发版和安装版数据目录相同，所以互相也挡得住。
if (!app.requestSingleInstanceLock()) {
  // 没拿到锁 = 已经有一个在跑。这个实例什么都不初始化，直接退出
  app.quit()
} else {
  app.on('second-instance', () => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
  })

  app.whenReady().then(() => {
    electronApp.setAppUserModelId('com.bilingual-reader')

    app.on('browser-window-created', (_, window) => {
      optimizer.watchWindowShortcuts(window)
    })

    // 数据目录 = %APPDATA%\bilingual-reader。安装版的产品名是「双语对照阅读器」，
    // 但 Electron 取的是包名（app.asar 里 package.json 的 name），所以开发版和安装版
    // 共用同一个目录——2026-11-29 打包实测，见 .pm-wiki/log.md bet⑤ Task 1。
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

    const pickBookFile = async (): Promise<string | undefined> => {
      const win = BrowserWindow.getAllWindows()[0]
      if (!win) return undefined
      const picked = await dialog.showOpenDialog(win, {
        title: '导入书籍',
        defaultPath: lastDirOf(loadSettings(userData, secrets)),
        properties: ['openFile'],
        filters: [{ name: '书籍', extensions: ['txt', 'md', 'epub'] }]
      })
      const file = picked.canceled ? undefined : picked.filePaths[0]
      if (file) rememberLastDir(userData, file)
      return file
    }
    const books = createBookService({})
    const library = createLibrary({ documentsDir: app.getPath('documents') })
    const shelf = createShelfService({ shelfPath: join(userData, 'shelf.json') })
    registerBookHandlers(books)
    registerShelfHandlers({ books, library, shelf, pickFile: pickBookFile })
    registerTranslateHandlers(() => loadSettings(userData, secrets).llm, cache)
    app.on('will-quit', () => cache.flush())

    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
