<template>
  <div class="ocean-node-overlay">
    <button
      v-for="label in labels"
      :key="label.id"
      type="button"
      class="ocean-node-label"
      :class="{ 'ocean-node-label--selected': label.selected }"
      data-test="ocean-overlay-label"
      :aria-label="`${label.displayName} ${label.masteredCount}/${label.topicCount}`"
      :style="{
        left: `${label.screenX}px`,
        top: `${label.screenY}px`,
        width: '120px',
      }"
      @click="emit('select', label.id)"
    >
      <span class="ocean-node-label__icon" aria-hidden="true">{{ label.icon }}</span>
      <span class="ocean-node-label__name">{{ label.displayName }}</span>
      <span class="ocean-node-label__count">{{ label.masteredCount }}/{{ label.topicCount }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import type { OceanOverlayLabel } from './types'

defineOptions({ name: 'OceanNodeOverlay' })

defineProps<{ labels: OceanOverlayLabel[] }>()

const emit = defineEmits<{
  select: [id: string]
}>()
</script>

<style scoped>
.ocean-node-overlay {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.ocean-node-label {
  box-sizing: border-box;
  position: absolute;
  display: flex;
  align-items: center;
  gap: 4px;
  width: 120px;
  min-width: 44px;
  min-height: 44px;
  padding: 6px 10px;
  border: 1px solid var(--ocean-label-outline, var(--color-ink, #16324a));
  border-radius: 999px;
  background: var(--color-surface-card, #fffaf0);
  color: var(--color-ink, #0a0a0a);
  font: inherit;
  font-size: 12px;
  line-height: 1.15;
  overflow: hidden;
  cursor: pointer;
  pointer-events: auto;
  transform: translate(-50%, -100%);
}

.ocean-node-label--selected {
  border-color: var(--color-primary);
}

.ocean-node-label__icon {
  flex: none;
}

.ocean-node-label__name {
  min-width: 0;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
  white-space: normal;
  font-size: 11px;
}

.ocean-node-label__count {
  flex: none;
  color: var(--color-body, #3d3d3d);
  font-variant-numeric: tabular-nums;
}
</style>
