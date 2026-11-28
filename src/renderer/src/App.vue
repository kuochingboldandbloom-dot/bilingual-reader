<script setup lang="ts">
import { onMounted } from 'vue'
import { useReaderStore } from '@renderer/stores/useReaderStore'
import { useSettingsStore } from '@renderer/stores/useSettingsStore'
import ReaderView from '@renderer/features/reader/ReaderView.vue'
import OpenBookScreen from '@renderer/features/reader/OpenBookScreen.vue'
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
  <OpenBookScreen v-else />
  <SettingsPanel v-if="settings.open" @close="settings.open = false" />
</template>
