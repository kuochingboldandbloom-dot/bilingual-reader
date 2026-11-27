export type BookFormat = 'txt' | 'md' | 'epub'
export type ParaState = 'idle' | 'loading' | 'ready' | 'error'

export interface Note {
  term: string
  note: string
}

export interface Translation {
  translation: string
  notes: Note[]
  model: string
  promptVersion: number
}

export interface Paragraph {
  index: number
  text: string
}

export interface ChapterMeta {
  index: number
  title: string
  paragraphCount: number
}

/** 下发给渲染进程的书的元信息，不含正文 */
export interface BookMeta {
  id: string
  title: string
  format: BookFormat
  chapterCount: number
  chapters: ChapterMeta[]
}

/** 只存在于主进程内存 */
export interface Book extends BookMeta {
  filePath: string
  chapterBodies: Paragraph[][]
}

export interface Chapter {
  index: number
  title: string
  paragraphs: Paragraph[]
}

export interface LlmSettings {
  baseUrl: string
  model: string
  apiKey: string
  temperature: number
  timeoutMs: number
  concurrency: number
}

export interface Settings {
  llm: LlmSettings
  /** 上次打开书籍的目录，供文件对话框作为起始路径 */
  lastDir?: string
}

export const DEFAULT_SETTINGS: Settings = {
  llm: {
    baseUrl: 'https://api.deepseek.com',
    model: 'deepseek-flash',
    apiKey: '',
    temperature: 0.3,
    timeoutMs: 30000,
    concurrency: 4
  }
}

/** 给渲染进程看的配置状态：永远不含 apiKey */
export interface SettingsStatus {
  configured: boolean
  model: string
  /** 队列并发数（1–8），渲染进程据此开 worker */
  concurrency: number
  settingsPath: string
}

export type ErrorCode =
  | 'FILE_NOT_FOUND'
  | 'FILE_EMPTY'
  | 'FILE_UNREADABLE'
  | 'CONFIG'
  | 'NETWORK'
  | 'RATE_LIMIT'
  | 'SERVER'
  | 'BAD_OUTPUT'

export interface AppError {
  code: ErrorCode
  message: string
  retryable: boolean
  status?: number
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: AppError }
