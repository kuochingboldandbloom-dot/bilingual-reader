<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useReaderStore } from '@renderer/stores/useReaderStore'
import { useSettingsStore } from '@renderer/stores/useSettingsStore'
import { topVisible } from '@shared/core/readingPosition'
import Toolbar from './Toolbar.vue'
import StatusBar from './StatusBar.vue'
import InfoBanner from './InfoBanner.vue'
import ParagraphPair from './ParagraphPair.vue'
import ChapterList from './ChapterList.vue'
import type { AppError } from '@shared/types'

const store = useReaderStore()
const settings = useSettingsStore()
const tocOpen = ref(false)

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') tocOpen.value = false
  if (e.key === 'ArrowLeft') store.prev()
  if (e.key === 'ArrowRight') store.next()
}
onMounted(() => window.addEventListener('keydown', onKey))
onUnmounted(() => window.removeEventListener('keydown', onKey))

// 当前段落：滚动时取"顶部第一个还没完全滚出视口的段"，交给 store 记进度
const content = ref<HTMLElement | null>(null)
let raf = 0
function onScroll(): void {
  if (raf) return
  raf = requestAnimationFrame(() => {
    raf = 0
    const el = content.value
    if (!el) return
    const top = el.getBoundingClientRect().top
    const pairs = el.querySelectorAll<HTMLElement>('[data-para]')
    const edges = Array.from(pairs, (p) => p.getBoundingClientRect().bottom - top)
    store.setCurrentParagraph(Number(pairs[topVisible(edges)]?.dataset.para ?? 0))
  })
}
// 恢复位置 / 切章：章节渲染出来后把目标段滚到视口顶部
watch(
  () => store.scrollTarget,
  async (target) => {
    if (!target) return
    await nextTick()
    content.value
      ?.querySelector(`[data-para="${target.para}"]`)
      ?.scrollIntoView({ block: 'start' })
    store.clearScrollTarget()
  }
)
onMounted(() => content.value?.addEventListener('scroll', onScroll))
onUnmounted(() => {
  content.value?.removeEventListener('scroll', onScroll)
  cancelAnimationFrame(raf)
})

// 换书后目录收起；当前章节变化时把目录滚到对应项
watch(
  () => store.book?.id,
  () => {
    tocOpen.value = false
  }
)
watch(
  () => store.chapterIndex,
  async () => {
    await new Promise((r) => setTimeout(r, 0))
    document.querySelector('.toc-item.active')?.scrollIntoView({ block: 'nearest' })
  }
)

const CONFIG_ACTION = '请在设置里检查接口地址、模型名与 API Key'
function describe(e: AppError | null): string {
  if (!e) return ''
  return e.code === 'CONFIG' ? `${e.message}。${CONFIG_ACTION}` : e.message
}
</script>

<template>
  <div class="reader">
    <Toolbar
      :book-title="store.book?.title ?? ''"
      :chapter-title="store.chapter?.title ?? ''"
      :chapter-index="store.chapterIndex"
      :chapter-count="store.book?.chapterCount ?? 0"
      :can-prev="store.canPrev"
      :can-next="store.canNext"
      :toc-open="tocOpen"
      :font-size="settings.reader?.fontSize ?? 17"
      :dark="settings.isDark"
      @prev="store.prev()"
      @next="store.next()"
      @open="store.importBook()"
      @back-to-shelf="store.backToShelf()"
      @toggle-toc="tocOpen = !tocOpen"
      @zoom-in="settings.zoom(1)"
      @zoom-out="settings.zoom(-1)"
      @toggle-theme="settings.toggleTheme()"
      @open-settings="settings.open = true"
    />
    <ChapterList
      v-if="tocOpen && store.book"
      :chapters="store.book.chapters"
      :current="store.chapterIndex"
      @select="
        (i) => {
          tocOpen = false
          store.goTo(i)
        }
      "
      @close="tocOpen = false"
    />
    <InfoBanner
      v-if="store.banner"
      :message="describe(store.banner)"
      action-label="打开设置"
      @action="settings.open = true"
    />
    <InfoBanner v-else-if="store.notice" :message="describe(store.notice)" kind="info" />
    <InfoBanner v-else-if="store.hint" :message="store.hint" kind="info" />
    <main ref="content" class="content">
      <!-- 限宽居中放在这一层，不让滚动容器自己限宽：鼠标在两侧空白处滚滚轮也要能滚 -->
      <div class="column">
        <ParagraphPair
          v-for="p in store.chapter?.paragraphs ?? []"
          :key="p.index"
          :data-para="p.index"
          :original="p.text"
          :translation="store.visible[p.index]"
          :state="store.states[p.index] ?? 'idle'"
          :error-message="store.errors[p.index]?.message"
          :placeholder="store.settings && !store.settings.configured ? '尚未配置模型' : ''"
          @retry="store.retry(p.index)"
        />
      </div>
    </main>
    <StatusBar
      :done="store.done"
      :total="store.total"
      :cached="store.cachedCount"
      :model="store.settings?.model ?? ''"
      :busy="store.queueBusy"
      :configured="store.settings?.configured ?? false"
      @open-settings="settings.open = true"
    />
  </div>
</template>

<style scoped>
.reader {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
}
.content {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
}
.column {
  max-width: 1180px;
  width: 100%;
  margin: 0 auto;
}
</style>
