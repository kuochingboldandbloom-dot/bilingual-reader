<script setup lang="ts">
import type { ParaState, Translation } from '@shared/types'
import TranslationBlock from './TranslationBlock.vue'

defineProps<{
  original: string
  translation?: Translation
  state: ParaState
  errorMessage?: string
  placeholder?: string
}>()

const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="pair" :data-state="state">
    <div class="original" lang="en">{{ original }}</div>
    <div class="translated" lang="zh-CN">
      <TranslationBlock
        :translation="translation"
        :state="state"
        :error-message="errorMessage"
        :placeholder="placeholder"
        @retry="emit('retry')"
      />
    </div>
  </div>
</template>

<style scoped>
.pair {
  display: flex;
  align-items: stretch;
  padding: var(--space-4) var(--space-5);
  border-bottom: 1px solid var(--rule);
}
/* 不做 :hover 高亮：鼠标扫过时整段两栏一起变色，干扰阅读（决策见 .pm-wiki/decisions/reader-hover-scroll.md） */
.original,
.translated {
  flex: 1 1 50%;
  min-width: 0;
}
.original {
  padding-right: var(--space-5);
  font-family: var(--font-en);
  font-size: var(--font-size-body);
  line-height: var(--line-height-body);
  color: var(--text);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.translated {
  padding-left: var(--space-5);
  border-left: 1px solid var(--rule);
}
</style>
