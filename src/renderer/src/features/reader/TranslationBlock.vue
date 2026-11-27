<script setup lang="ts">
import type { ParaState, Translation } from '@shared/types'
import SkeletonLines from '@renderer/components/SkeletonLines.vue'

defineProps<{
  translation?: Translation
  state: ParaState
  errorMessage?: string
  placeholder?: string
}>()

const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="tb" :data-state="state">
    <SkeletonLines v-if="state === 'loading'" :lines="2" />
    <div v-else-if="state === 'error'" class="tb-error" role="alert">
      <span>翻译失败{{ errorMessage ? `（${errorMessage}）` : '' }}</span>
      <button type="button" class="tb-retry" @click="emit('retry')">重试</button>
    </div>
    <template v-else-if="state === 'ready' && translation">
      <p class="tb-text">{{ translation.translation }}</p>
      <ul v-if="translation.notes.length" class="tb-notes">
        <li v-for="(n, i) in translation.notes" :key="i">
          <span class="tb-term">〔{{ i + 1 }}〕{{ n.term }}</span>
          <span class="tb-note">{{ n.note }}</span>
        </li>
      </ul>
    </template>
    <span v-else-if="state === 'idle' && placeholder" class="tb-idle">{{ placeholder }}</span>
  </div>
</template>

<style scoped>
.tb-text {
  margin: 0;
  font-family: var(--font-en);
  font-size: var(--font-size-body);
  line-height: var(--line-height-body);
  color: var(--text-2);
}
.tb-notes {
  margin: var(--space-3) 0 0;
  padding: var(--space-3) 0 0;
  list-style: none;
  border-top: 1px dashed var(--rule-strong);
  font-size: 13px;
  color: var(--text-3);
}
.tb-notes li {
  margin-bottom: var(--space-2);
  overflow-wrap: anywhere;
}
.tb-term {
  display: block;
  color: var(--accent);
}
.tb-note {
  display: block;
  margin-top: 2px;
  padding-left: 1.5em;
  text-indent: -1.5em;
  color: var(--text-2);
}
.tb-error {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  color: var(--err);
}
.tb-retry {
  padding: 2px var(--space-2);
  border: 1px solid var(--rule-strong);
  border-radius: var(--radius-sm);
  color: var(--text-2);
}
.tb-retry:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.tb-idle {
  color: var(--text-3);
}
</style>
