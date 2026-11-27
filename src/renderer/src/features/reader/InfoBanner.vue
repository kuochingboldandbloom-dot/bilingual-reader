<script setup lang="ts">
defineProps<{ message: string; actionLabel?: string; kind?: 'error' | 'info' }>()
const emit = defineEmits<{ action: [] }>()
</script>

<template>
  <div class="banner" :data-kind="kind ?? 'error'" role="status">
    <span class="banner-text">{{ message }}</span>
    <button v-if="actionLabel" type="button" class="banner-action" @click="emit('action')">
      {{ actionLabel }}
    </button>
  </div>
</template>

<style scoped>
.banner {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-5);
  border-bottom: 1px solid var(--rule-strong);
  background: var(--surface);
  font-size: 13px;
}
.banner[data-kind='error'] .banner-text {
  color: var(--err);
}
.banner[data-kind='info'] .banner-text {
  color: var(--text-2);
}
.banner-text {
  flex: 1 1 auto;
  min-width: 0;
}
.banner-action {
  flex: 0 0 auto;
  padding: 2px var(--space-3);
  border: 1px solid var(--accent);
  border-radius: var(--radius-sm);
  color: var(--accent);
}
</style>
