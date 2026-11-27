<script setup lang="ts">
withDefaults(defineProps<{ lines?: number }>(), { lines: 2 })
</script>

<template>
  <div class="sk" aria-hidden="true">
    <div v-for="i in lines" :key="i" class="sk-line" :class="{ short: i === lines && lines > 1 }" />
  </div>
</template>

<style scoped>
.sk {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.sk-line {
  height: 1em;
  border-radius: var(--radius-sm);
  background: var(--surface-2);
  animation: shimmer 1.4s linear infinite;
}
.sk-line.short {
  width: 62%;
}
@keyframes shimmer {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 1;
  }
}
</style>
