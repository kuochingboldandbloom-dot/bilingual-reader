import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import { IPC, type AppApi } from '../shared/ipc-contract'

/** 渲染进程唯一入口：只转发约定好的通道，apiKey 永不经过这里 */
const api: AppApi = {
  book: {
    open: () => ipcRenderer.invoke(IPC.DIALOG_OPEN_BOOK),
    getChapter: (req) => ipcRenderer.invoke(IPC.BOOK_GET_CHAPTER, req)
  },
  translate: {
    paragraph: (req) => ipcRenderer.invoke(IPC.TRANSLATE_PARAGRAPH, req)
  },
  settings: {
    status: () => ipcRenderer.invoke(IPC.SETTINGS_STATUS),
    showFile: () => ipcRenderer.invoke(IPC.SETTINGS_SHOW_FILE)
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
