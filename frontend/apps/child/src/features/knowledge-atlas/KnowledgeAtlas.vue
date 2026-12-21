<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { mountKnowledgeAtlas } from './runtime.mjs'
import type { AtlasSnapshot, AtlasController } from './types'
import './atlas.css'

const props = defineProps<{ snapshot: AtlasSnapshot }>()
const emit = defineEmits<{
  title: [title: string]
  activate: [id: string]
  challenge: [id: string]
  retry: []
  zoom: [level: 0 | 1 | 2]
  interact: []
  topic: [id: string]
  ascend: []
}>()
const host = ref<HTMLElement | null>(null)
let atlas: AtlasController | undefined
onMounted(() => {
  if (!host.value) return
  atlas = mountKnowledgeAtlas(host.value, props.snapshot, {
    activate: id => {
      emit('activate', id)
      if (id.startsWith('topic:')) emit('topic', id)
    },
    challenge: id => emit('challenge', id),
    retry: () => emit('retry'),
    onZoom: level => emit('zoom', level),
    onInteract: () => emit('interact'),
    ascend: () => emit('ascend'),
  })
})
watch(() => props.snapshot, snapshot => atlas?.update(snapshot), { deep: true, flush: 'post' })
watch(() => props.snapshot.title, title => emit('title', title), { immediate: true })
onBeforeUnmount(() => { atlas?.destroy(); atlas = undefined })
</script>

<template>
  <!-- The existing Numina AppShell owns header, back and navigation. -->
  <div ref="host" class="knowledge-atlas-host" />
</template>

<style scoped>
.knowledge-atlas-host {
  flex:1 1 auto;min-width:0;min-height:0;width:100%;height:100%;position:relative;
}
</style>
