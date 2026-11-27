import { ElectronAPI } from '@electron-toolkit/preload'
import type { AppApi } from '../shared/ipc-contract'

declare global {
  interface Window {
    electron: ElectronAPI
    api: AppApi
  }
}

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string
declare const MAIN_WINDOW_VITE_NAME: string
