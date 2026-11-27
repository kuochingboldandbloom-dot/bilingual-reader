<script setup lang="ts">
import { onMounted } from 'vue'
import { useReaderStore } from '@renderer/stores/useReaderStore'
import ReaderView from '@renderer/features/reader/ReaderView.vue'
import OpenBookScreen from '@renderer/features/reader/OpenBookScreen.vue'

const store = useReaderStore()
onMounted(() => store.loadSettings())
</script>

<template>
  <ReaderView v-if="store.book" />
  <OpenBookScreen v-else />
</template>
