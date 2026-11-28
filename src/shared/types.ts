export type BookFormat = 'txt' | 'md' | 'epub'
/** body = 正文章；front = EPUB 首章之前的版权页 / 献词合成的那一章。TXT/MD 不填 = body */
export type ChapterKind = 'body' | 'front'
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
  kind?: ChapterKind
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
  kind?: ChapterKind
}

export interface LlmSettings {
  baseUrl: string
  model: string
  apiKey: string
  temperature: number
  timeoutMs: number
  concurrency: number
}

export type ThemeMode = 'light' | 'dark' | 'system'
export type PaletteId = 'paper' | 'indigo' | 'pine'
export type LineSpacing = 'compact' | 'normal' | 'loose'

export interface ReaderSettings {
  /** 正文字号 px，14–22 */
  fontSize: number
  lineSpacing: LineSpacing
  theme: ThemeMode
  palette: PaletteId
}
export const DEFAULT_READER: ReaderSettings = {
  fontSize: 17,
  lineSpacing: 'normal',
  theme: 'system',
  palette: 'paper'
}

export interface Settings {
  llm: LlmSettings
  reader: ReaderSettings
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
  },
  reader: DEFAULT_READER
}

/** 给渲染进程看的配置状态：永远不含 apiKey */
export interface SettingsStatus {
  configured: boolean
  model: string
  /** 队列并发数（1–8），渲染进程据此开 worker */
  concurrency: number
  settingsPath: string
}

/** 设置页可见的配置：密钥只给掩码，按接口主机名分组（keyMasks['api.deepseek.com'] = 'sk-****1234'） */
export interface SettingsView {
  llm: Omit<LlmSettings, 'apiKey'>
  reader: ReaderSettings
  settingsPath: string
  /** 本机是否能用系统级加密；false 时密钥只能明文存 */
  secureStorage: boolean
  keyMasks: Record<string, string>
}
/** 设置页保存：只传改了的字段；apiKey 空串或省略 = 不修改（写入 hostOf(llm.baseUrl) 对应的槽位） */
export interface SettingsPatch {
  llm?: Partial<Omit<LlmSettings, 'apiKey'>>
  apiKey?: string
  reader?: Partial<ReaderSettings>
}
/** 拉取模型列表：apiKey 留空则用该域名已保存的 */
export interface ListModelsForm {
  baseUrl: string
  apiKey?: string
}
/** 测试连接用的表单；apiKey 留空则用已保存的 */
export interface ConnectionTestForm {
  baseUrl: string
  apiKey?: string
  model: string
  temperature: number
  timeoutMs: number
}
export interface ConnectionTestResult {
  model: string
  ms: number
}
export interface CacheStats {
  count: number
  bytes: number
}

export interface ReadingProgress {
  chapterIndex: number
  paragraphIndex: number
  /** 存进度时的章名，给书架显示 */
  chapterTitle: string
}
/** shelf.json 里落盘的一条记录 */
export interface ShelfRecord {
  id: string
  filePath: string
  title: string
  format: BookFormat
  chapterCount: number
  addedAt: number
  lastOpenedAt: number
  progress: ReadingProgress | null
}
/** 给渲染层的书架条目：不含 filePath */
export interface ShelfEntry extends Omit<ShelfRecord, 'filePath'> {
  /** 主进程 list 时现算，不落盘 */
  exists: boolean
}
/** dialog:importBook 的出参；added=false 表示这本书本来就在书架，progress 是它上次读到的位置 */
export interface BookOpenResult {
  meta: BookMeta
  added: boolean
  progress: ReadingProgress | null
}
/** shelf:info 的出参 */
export interface ShelfInfo {
  libraryDir: string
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
