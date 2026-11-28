<script setup lang="ts">
defineProps<{
  bookTitle: string
  chapterTitle: string
  chapterIndex: number
  chapterCount: number
  canPrev: boolean
  canNext: boolean
  tocOpen: boolean
  fontSize: number
  dark: boolean
}>()
const emit = defineEmits<{
  prev: []
  next: []
  open: []
  backToShelf: []
  toggleToc: []
  zoomIn: []
  zoomOut: []
  toggleTheme: []
  openSettings: []
}>()
</script>

<template>
  <header class="toolbar">
    <button type="button" class="tb-btn" title="回到书架" @click="emit('backToShelf')">书架</button>
    <button type="button" class="tb-btn" title="导入一本书到书库" @click="emit('open')">
      导入书籍
    </button>
    <div class="tb-book" :title="bookTitle">{{ bookTitle }}</div>
    <div class="tb-view">
      <button type="button" class="tb-icon" title="减小字号" @click="emit('zoomOut')">A−</button>
      <span class="tb-font">{{ fontSize }}</span>
      <button type="button" class="tb-icon" title="增大字号" @click="emit('zoomIn')">A+</button>
      <button
        type="button"
        class="tb-icon"
        :title="dark ? '切换为浅色' : '切换为深色'"
        @click="emit('toggleTheme')"
      >
        {{ dark ? '☀' : '☾' }}
      </button>
      <button type="button" class="tb-btn" title="设置" @click="emit('openSettings')">设置</button>
    </div>
    <div class="tb-chapter">
      <button
        type="button"
        class="tb-btn"
        :class="{ on: tocOpen }"
        title="目录"
        @click="emit('toggleToc')"
      >
        目录
      </button>
      <button
        type="button"
        class="tb-nav"
        :disabled="!canPrev"
        title="上一章（←）"
        @click="emit('prev')"
      >
        ‹
      </button>
      <span class="tb-chapter-title"
        >{{ chapterIndex + 1 }} / {{ chapterCount }} · {{ chapterTitle }}</span
      >
      <button
        type="button"
        class="tb-nav"
        :disabled="!canNext"
        title="下一章（→）"
        @click="emit('next')"
      >
        ›
      </button>
    </div>
  </header>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  height: var(--toolbar-h);
  padding: 0 var(--space-5);
  border-bottom: 1px solid var(--rule);
  background: var(--surface);
  -webkit-app-region: drag;
  user-select: none;
}
.toolbar button {
  -webkit-app-region: no-drag;
}
.tb-btn {
  height: 32px;
  padding: 0 var(--space-4);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  font-size: 13px;
  color: var(--text-2);
}
.tb-btn:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.tb-btn.on {
  background: var(--accent-soft);
  border-color: var(--accent);
  color: var(--accent);
}
.tb-book {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.tb-view {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-left: auto;
}
.tb-font {
  min-width: 22px;
  text-align: center;
  font-size: 12px;
  color: var(--text-3);
}
.tb-icon {
  min-width: 32px;
  height: 32px;
  padding: 0 var(--space-2);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  color: var(--text-2);
  font-size: 13px;
  line-height: 1;
}
.tb-icon:hover {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}
.tb-chapter {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--text-2);
}
.tb-nav {
  width: 36px;
  height: 36px;
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  color: var(--accent);
  font-size: 26px;
  line-height: 1;
}
.tb-nav:hover:not(:disabled) {
  border-color: var(--accent);
  background: var(--accent-soft);
}
</style>
