<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import type { ShelfEntry } from '@shared/types'
import { shellApi } from '@renderer/api'
import { useReaderStore } from '@renderer/stores/useReaderStore'
import { useSettingsStore } from '@renderer/stores/useSettingsStore'
import { useShelfStore } from '@renderer/stores/useShelfStore'
import InfoBanner from '@renderer/features/reader/InfoBanner.vue'
import { relativeTime } from './relativeTime'

const shelf = useShelfStore()
const reader = useReaderStore()
const settings = useSettingsStore()

/** 正在等「确认移除」的那一本 */
const confirmingId = ref<string | null>(null)
let confirmTimer: ReturnType<typeof setTimeout> | undefined
const CONFIRM_MS = 5000

function onRow(entry: ShelfEntry): void {
  // 确认态下点行不算打开，免得手滑
  if (confirmingId.value === entry.id) return
  void shelf.open(entry.id)
}

function askRemove(id: string): void {
  if (confirmingId.value !== id) {
    confirmingId.value = id
    clearTimeout(confirmTimer)
    confirmTimer = setTimeout(() => {
      confirmingId.value = null
    }, CONFIRM_MS)
    return
  }
  clearTimeout(confirmTimer)
  confirmingId.value = null
  void shelf.remove(id)
}

// 书架页每次从阅读页回来都会重新挂载，时间只算一次就够
const now = Date.now()

onMounted(() => void shelf.load())
onBeforeUnmount(() => clearTimeout(confirmTimer))
</script>

<template>
  <div class="shelf">
    <header class="shelf-head">
      <h1>书架</h1>
      <button type="button" class="shelf-btn" data-testid="import" @click="reader.importBook()">
        导入书籍
      </button>
    </header>
    <InfoBanner v-if="shelf.notice" :message="shelf.notice.message" />
    <main class="shelf-body">
      <div v-if="!shelf.books.length" class="shelf-empty" data-testid="empty">
        <p class="empty-title">双语对照阅读器</p>
        <p>导入一本 .txt / .md / .epub 书籍：左侧英文原文，右侧中文译文与语境注释。</p>
        <p class="empty-hint">
          导入会把书复制到「文档\Bilingual Reader
          Library」，原文件不动；以后从书架打开，并回到上次读到的位置。
        </p>
        <button type="button" class="shelf-btn" @click="reader.importBook()">导入书籍</button>
        <p v-if="reader.settings && !reader.settings.configured" class="hint">
          尚未配置模型：请先
          <button type="button" class="hint-link" @click="settings.open = true">打开设置</button>
          填入接口地址、模型名与 API Key。
        </p>
      </div>
      <ul v-else class="shelf-list">
        <li v-for="b in shelf.books" :key="b.id">
          <div class="row" :class="{ missing: !b.exists, confirming: confirmingId === b.id }">
            <button type="button" class="row-main" data-testid="shelf-row" @click="onRow(b)">
              <span class="row-title">{{ b.title }}</span>
              <span class="row-sub">
                <template v-if="b.exists">
                  {{ b.format.toUpperCase() }} · {{ b.chapterCount }} 章<span v-if="b.progress">
                    · 读到 {{ b.progress.chapterTitle }}</span
                  >
                  · {{ relativeTime(b.lastOpenedAt, now) }}
                </template>
                <template v-else>文件不在书库里 · 重新找到它</template>
              </span>
            </button>
            <div class="row-side">
              <span v-if="confirmingId === b.id" class="row-note">
                只从书架移除，不删书库里的副本；阅读进度和译文缓存保留，再导入可接着读
              </span>
              <button
                type="button"
                class="shelf-btn"
                data-testid="shelf-remove"
                @click="askRemove(b.id)"
              >
                {{ confirmingId === b.id ? '确认移除？' : '移除' }}
              </button>
            </div>
          </div>
        </li>
      </ul>
    </main>
    <footer class="shelf-foot">
      <span data-testid="library-dir">书库：{{ shelf.libraryDir }}</span>
      <button
        type="button"
        class="foot-link"
        data-testid="open-library"
        @click="shellApi.openLibrary()"
      >
        打开书库文件夹
      </button>
    </footer>
  </div>
</template>

<style scoped>
.shelf {
  display: flex;
  flex-direction: column;
  height: 100%;
}
.shelf-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--toolbar-h);
  padding: 0 var(--space-5);
  border-bottom: 1px solid var(--rule);
  background: var(--surface);
}
.shelf-head h1 {
  margin: 0;
  font-size: 15px;
  color: var(--text);
}
.shelf-btn {
  height: 32px;
  padding: 0 var(--space-4);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--text-2);
}
.shelf-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.shelf-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  max-width: 860px;
  width: 100%;
  margin: 0 auto;
  padding: var(--space-5);
}
.shelf-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-4);
  padding-top: var(--space-6);
  text-align: center;
  color: var(--text-2);
}
.empty-title {
  margin: 0;
  font-family: var(--font-en);
  font-size: 28px;
  color: var(--text);
}
.empty-hint,
.hint {
  font-size: 12px;
  color: var(--text-3);
}
.hint-link {
  color: var(--accent);
}
.shelf-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.row {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-3);
  border-bottom: 1px solid var(--rule);
}
.row:hover {
  background: var(--surface);
}
.row-main {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-1);
  text-align: left;
}
.row-title {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: var(--font-en);
  font-size: 17px;
  color: var(--text);
}
.row-sub {
  font-size: 12px;
  color: var(--text-3);
}
.row.missing .row-title {
  color: var(--text-3);
}
.row-side {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.row-note {
  font-size: 12px;
  color: var(--text-3);
}
.row-side .shelf-btn {
  visibility: hidden;
}
.row:hover .shelf-btn,
.row-side .shelf-btn:focus-visible,
.row.confirming .shelf-btn {
  visibility: visible;
}
.shelf-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--statusbar-h);
  padding: 0 var(--space-5);
  border-top: 1px solid var(--rule);
  font-size: 12px;
  color: var(--text-3);
}
.foot-link {
  color: var(--accent);
  font-size: 12px;
}
</style>
