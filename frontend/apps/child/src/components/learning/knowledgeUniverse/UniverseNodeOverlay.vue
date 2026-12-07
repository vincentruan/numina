<template>
  <div class="universe-nodes" data-test="universe-nodes">
    <button
      v-for="node in nodes"
      :key="node.id"
      type="button"
      class="universe-node"
      :class="`universe-node--${node.status}`"
      data-test="universe-node"
      :data-target-id="node.targetId"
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
  targetId?: string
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
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 56px;
  min-width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid rgb(255 255 255 / 45%);
  gap: 0;
  border-radius: 16px;
  background: rgb(32 41 77 / 76%);
  box-shadow: 0 4px 14px rgb(8 12 32 / 35%);
  color: #f7f2ff;
  font-size: 10px;
  overflow: hidden;
  pointer-events: auto;
  transform: translate(-50%, -50%);
}
.universe-node__glyph {
  font-size: 16px;
  line-height: 1.1;
}
.universe-node__label {
  max-width: 56px;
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
