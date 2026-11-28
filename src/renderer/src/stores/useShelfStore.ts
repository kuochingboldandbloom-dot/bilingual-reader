import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { AppError, ShelfEntry } from '@shared/types'
import { shelfApi } from '@renderer/api'
import { useReaderStore } from './useReaderStore'

/** 书架：列表来自主进程 shelf.json；打开 / 重新找到失败只在本页横幅提示 */
export const useShelfStore = defineStore('shelf', () => {
  const books = ref<ShelfEntry[]>([])
  const libraryDir = ref('')
  const notice = ref<AppError | null>(null)

  async function load(): Promise<void> {
    const [list, info] = await Promise.all([shelfApi.list(), shelfApi.info()])
    books.value = list
    libraryDir.value = info.libraryDir
  }

  /** 文件在就打开；不在就走重新找到 */
  async function open(id: string): Promise<void> {
    const entry = books.value.find((b) => b.id === id)
    if (!entry) return
    notice.value = null
    if (!entry.exists) {
      await relocate(id)
      return
    }
    try {
      await useReaderStore().openFromShelf(entry)
    } catch (e) {
      notice.value = e as AppError
    }
  }

  async function relocate(id: string): Promise<void> {
    notice.value = null
    try {
      const entry = await shelfApi.relocate(id)
      if (!entry) return
      books.value = await shelfApi.list()
      await useReaderStore().openFromShelf(entry)
    } catch (e) {
      notice.value = e as AppError
    }
  }

  async function remove(id: string): Promise<void> {
    notice.value = null
    books.value = await shelfApi.remove(id)
  }

  return { books, libraryDir, notice, load, open, relocate, remove }
})
