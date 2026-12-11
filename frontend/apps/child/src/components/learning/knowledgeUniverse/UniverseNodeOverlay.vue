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
      <span class="universe-node__pill">
        <span class="universe-node__glyph universe-node__glyph--subject" :style="{ background: node.accent }" aria-hidden="true">{{ node.glyph }}</span>
        <span class="universe-node__label">{{ node.label }}</span>
      </span>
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
  accent?: string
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
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: auto;
  min-width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  background: transparent;
  pointer-events: auto;
  transform: translate(-50%, -50%);
}
.universe-node__pill {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  padding: 0 8px;
  border: 1.5px solid rgb(255 255 255 / 88%);
  border-radius: 18px;
  background: rgb(255 250 238 / 94%);
  box-shadow: 0 3px 10px rgb(12 16 42 / 24%);
  color: #262b46;
  font-weight: 700;
  font-size: 13px;
}
.universe-node__glyph {
  font-size: 13px;
  line-height: 1;
}
.universe-node__glyph--subject {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 7px;
  color: #1b2140;
  font-size: 11px;
  font-weight: 800;
}
.universe-node__label {
  max-width: 96px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.universe-node--mastered .universe-node__pill {
  border-color: #f4c855;
  background: linear-gradient(135deg, #fff8e1, #ffeeb8);
}
.universe-node--learning .universe-node__pill {
  border-color: #9ff6eb;
  background: linear-gradient(135deg, #52e0d4, #3bbbe0);
  box-shadow: 0 4px 16px rgb(68 214 214 / 45%);
  color: #ffffff;
}
.universe-node--available .universe-node__pill {
  border-color: #b4d2fa;
}
.universe-node--review .universe-node__pill {
  border-color: #f0b164;
}
.universe-node--locked .universe-node__pill {
  background: rgb(232 230 242 / 86%);
  color: #555b76;
}
</style>
