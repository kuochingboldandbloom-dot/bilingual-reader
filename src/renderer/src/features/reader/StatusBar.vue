<script setup lang="ts">
defineProps<{
  done: number
  total: number
  cached: number
  model: string
  busy: boolean
  configured: boolean
  settingsPath: string
}>()
const emit = defineEmits<{ openSettings: [] }>()
</script>

<template>
  <footer class="status">
    <span v-if="!configured">
      尚未配置模型
      <button
        type="button"
        class="status-link"
        title="在资源管理器中显示 settings.json"
        @click="emit('openSettings')"
      >
        去设置（{{ settingsPath }}）
      </button>
    </span>
    <span v-else-if="total === 0">本章无内容</span>
    <span v-else-if="done >= total"
      >本章翻译完成{{ cached ? ` · 缓存 ${cached} 段` : '' }} · {{ model }}</span
    >
    <span v-else
      >已译 {{ done }} / {{ total }} 段{{ cached ? ` · 缓存 ${cached}` : '' }} · {{ model
      }}{{ busy ? '' : ' · 已暂停' }}</span
    >
  </footer>
</template>

<style scoped>
.status {
  display: flex;
  align-items: center;
  height: var(--statusbar-h);
  padding: 0 var(--space-5);
  border-top: 1px solid var(--rule);
  background: var(--surface);
  color: var(--text-3);
  font-size: 12px;
}
.status-link {
  color: var(--accent);
}
</style>
