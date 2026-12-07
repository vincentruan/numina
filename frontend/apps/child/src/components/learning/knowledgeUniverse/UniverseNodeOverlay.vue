<template>
  <div class="universe-nodes" data-test="universe-nodes">
    <button
      v-for="node in nodes"
      :key="node.id"
      type="button"
      class="universe-node"
      :class="`universe-node--${node.status}`"
      data-test="universe-node"
      :aria-label="`${node.label} ${node.status}`"
      :style="{ left: `${node.screenX}px`, top: `${node.screenY}px` }"
      @click="emit('select', node.id)"
      @keydown.enter="emit('select', node.id)"
      @keydown.space.prevent="emit('select', node.id)"
    >
      <span class="universe-node__glyph" aria-hidden="true">{{ node.glyph }}</span>
      <span class="universe-node__label">{{ node.label }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'UniverseNodeOverlay' })
import type { UniverseStatus } from './universeData'

export interface UniverseNodeLabel {
  id: string
  label: string
  status: UniverseStatus
  glyph: string
  screenX: number
  screenY: number
}

defineProps<{ nodes: UniverseNodeLabel[] }>()
const emit = defineEmits<{ select: [id: string] }>()
</script>

<style scoped>
.universe-nodes {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}
.universe-node {
  position: absolute;
  display: flex;
  min-width: 44px;
  min-height: 44px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 3px 6px;
  border: 1px solid rgb(255 255 255 / 45%);
  border-radius: 16px;
  background: rgb(32 41 77 / 76%);
  box-shadow: 0 4px 14px rgb(8 12 32 / 35%);
  color: #f7f2ff;
  font-size: 11px;
  pointer-events: auto;
  transform: translate(-50%, -50%);
}
.universe-node__glyph {
  font-size: 16px;
  line-height: 1.1;
}
.universe-node__label {
  max-width: 78px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.universe-node--mastered { border-color: #f2cb63; }
.universe-node--learning { border-color: #6fd6c8; }
.universe-node--available { border-color: #8bb8f0; }
.universe-node--review { border-color: #e5a85c; }
.universe-node--locked { opacity: 0.6; }
</style>
