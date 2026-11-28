<script setup lang="ts">
import { onMounted } from 'vue'
import { useReaderStore } from '@renderer/stores/useReaderStore'
import { useSettingsStore } from '@renderer/stores/useSettingsStore'
import ReaderView from '@renderer/features/reader/ReaderView.vue'
import Bookshelf from '@renderer/features/shelf/Bookshelf.vue'
import SettingsPanel from '@renderer/features/settings/SettingsPanel.vue'

const store = useReaderStore()
const settings = useSettingsStore()
onMounted(() => {
  void store.loadSettings()
  void settings.load()
})
</script>

<template>
  <ReaderView v-if="store.book" />
  <Bookshelf v-else />
  <SettingsPanel v-if="settings.open" @close="settings.open = false" />
</template>
