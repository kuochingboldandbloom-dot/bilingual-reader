<script setup lang="ts">
import { useReaderStore } from '@renderer/stores/useReaderStore'
import { useSettingsStore } from '@renderer/stores/useSettingsStore'
import InfoBanner from './InfoBanner.vue'

const store = useReaderStore()
const settings = useSettingsStore()
</script>

<template>
  <div class="open">
    <h1>双语对照阅读器</h1>
    <p>打开一本 .txt / .md / .epub 书籍：左侧英文原文，右侧中文译文与语境注释。</p>
    <button type="button" class="open-btn" @click="store.importBook()">打开书籍</button>
    <InfoBanner v-if="store.notice" :message="store.notice.message" />
    <p v-if="store.settings && !store.settings.configured" class="hint">
      尚未配置模型：请先
      <button type="button" class="hint-link" @click="settings.open = true">打开设置</button>
      填入接口地址、模型名与 API Key。
    </p>
  </div>
</template>

<style scoped>
.open {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  height: 100%;
  padding: 0 var(--space-6);
  text-align: center;
  color: var(--text-2);
}
.open h1 {
  margin: 0;
  font-family: var(--font-en);
  font-size: 28px;
  color: var(--text);
}
.open-btn {
  padding: var(--space-2) var(--space-5);
  border: 1px solid var(--accent);
  border-radius: var(--radius-md);
  color: var(--accent);
  font-size: 14px;
}
.open-btn:hover {
  background: var(--accent-soft);
}
.hint {
  font-size: 12px;
  color: var(--text-3);
}
.hint-link {
  color: var(--accent);
}
</style>
