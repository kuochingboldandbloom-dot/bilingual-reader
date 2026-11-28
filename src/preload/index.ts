import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { IPC, type AppApi } from '../shared/ipc-contract'

/** 渲染进程唯一入口：只转发约定好的通道，apiKey 永不经过这里 */
const api: AppApi = {
  book: {
    import: () => ipcRenderer.invoke(IPC.DIALOG_IMPORT_BOOK),
    getChapter: (req) => ipcRenderer.invoke(IPC.BOOK_GET_CHAPTER, req)
  },
  translate: {
    paragraph: (req) => ipcRenderer.invoke(IPC.TRANSLATE_PARAGRAPH, req)
  },
  settings: {
    status: () => ipcRenderer.invoke(IPC.SETTINGS_STATUS),
    get: () => ipcRenderer.invoke(IPC.SETTINGS_GET),
    save: (patch) => ipcRenderer.invoke(IPC.SETTINGS_SAVE, patch),
    test: (form) => ipcRenderer.invoke(IPC.SETTINGS_TEST, form),
    listModels: (form) => ipcRenderer.invoke(IPC.SETTINGS_LIST_MODELS, form)
  },
  cache: {
    stats: () => ipcRenderer.invoke(IPC.CACHE_STATS),
    clear: () => ipcRenderer.invoke(IPC.CACHE_CLEAR)
  },
  shelf: {
    list: () => ipcRenderer.invoke(IPC.SHELF_LIST),
    info: () => ipcRenderer.invoke(IPC.SHELF_INFO),
    open: (req) => ipcRenderer.invoke(IPC.SHELF_OPEN, req),
    relocate: (req) => ipcRenderer.invoke(IPC.SHELF_RELOCATE, req),
    remove: (req) => ipcRenderer.invoke(IPC.SHELF_REMOVE, req),
    saveProgress: (req) => ipcRenderer.invoke(IPC.SHELF_SAVE_PROGRESS, req)
  },
  shell: {
    openUserData: () => ipcRenderer.invoke(IPC.SHELL_OPEN_USERDATA),
    openLibrary: () => ipcRenderer.invoke(IPC.SHELL_OPEN_LIBRARY)
  }
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
