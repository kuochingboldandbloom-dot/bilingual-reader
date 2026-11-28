<script setup lang="ts">
import type { ChapterMeta } from '@shared/types'

defineProps<{
  chapters: ChapterMeta[]
  current: number
}>()

const emit = defineEmits<{ select: [index: number]; close: [] }>()
</script>

<template>
  <nav class="toc" aria-label="目录">
    <div class="toc-head">
      <span>目录</span>
      <button type="button" class="toc-close" title="关闭（Esc）" @click="emit('close')">×</button>
    </div>
    <ol class="toc-list">
      <li v-for="c in chapters" :key="c.index">
        <button
          type="button"
          class="toc-item"
          :class="{ active: c.index === current, front: c.kind === 'front' }"
          @click="emit('select', c.index)"
        >
          <span class="toc-no">{{ c.kind === 'front' ? '' : c.index + 1 }}</span>
          <span class="toc-title">{{ c.title }}</span>
          <span class="toc-count">{{ c.paragraphCount }} 段</span>
        </button>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.toc {
  position: absolute;
  top: var(--toolbar-h);
  left: 0;
  bottom: var(--statusbar-h);
  width: 300px;
  display: flex;
  flex-direction: column;
  background: var(--surface);
  border-right: 1px solid var(--rule-strong);
  box-shadow: var(--shadow);
  z-index: 10;
}
.toc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-2) var(--space-3) var(--space-2) var(--space-4);
  border-bottom: 1px solid var(--rule);
  font-weight: 600;
  color: var(--text-2);
}
.toc-close {
  width: 28px;
  height: 28px;
  border-radius: var(--radius-sm);
  font-size: 20px;
  line-height: 1;
  color: var(--text-3);
}
.toc-close:hover {
  background: var(--surface-2);
  color: var(--text);
}
.toc-list {
  flex: 1 1 auto;
  min-height: 0;
  margin: 0;
  padding: var(--space-2) 0;
  list-style: none;
  overflow-y: auto;
}
.toc-item {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  width: 100%;
  padding: var(--space-2) var(--space-4);
  text-align: left;
  color: var(--text-2);
  font-size: 14px;
}
.toc-item:hover {
  background: var(--surface-2);
}
.toc-item.active {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}
.toc-no {
  flex: 0 0 2.2em;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
}
.toc-item.active .toc-no {
  color: var(--accent);
}
/* EPUB 前言（版权页、献词等）：不编号，弱化显示 */
.toc-item.front .toc-title {
  color: var(--text-3);
  font-style: italic;
}
.toc-item.front.active {
  background: var(--accent-soft);
}
.toc-item.front.active .toc-title {
  color: var(--accent);
}
.toc-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.toc-count {
  flex: 0 0 auto;
  font-size: 12px;
  color: var(--text-3);
}
</style>
