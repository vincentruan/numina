<template>
  <div class="castle-tower-overlay">
    <button
      v-for="label in labels"
      :key="label.id"
      type="button"
      class="castle-tower-label"
      :class="{ 'castle-tower-label--selected': label.selected }"
      data-test="castle-tower-label"
      :aria-label="
        $t('learning.castle.towerA11y', {
          subject: label.name,
          mastered: label.mastered,
          total: label.total,
        })
      "
      :aria-pressed="label.selected"
      :style="{
        left: `${label.screenX}px`,
        top: `${label.screenY}px`,
        width: `${TOWER_LABEL_WIDTH}px`,
      }"
      @click="emit('select', label.id)"
    >
      <span class="castle-tower-label__icon" aria-hidden="true">{{ label.icon }}</span>
      <span class="castle-tower-label__name">{{ label.name }}</span>
      <span class="castle-tower-label__count">{{ label.mastered }}/{{ label.total }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'CastleTowerOverlay' })

import { TOWER_LABEL_WIDTH } from './towerLabelProjection'

/** One projected, bottom-anchored tower pill. */
export interface CastleTowerLabel {
  id: string
  screenX: number
  screenY: number
  name: string
  icon: string
  mastered: number
  total: number
  selected: boolean
}

defineProps<{ labels: CastleTowerLabel[] }>()

const emit = defineEmits<{
  select: [subject: string]
}>()
</script>

<style scoped>
.castle-tower-overlay {
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
}

.castle-tower-label {
  box-sizing: border-box;
  position: absolute;
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 44px;
  min-height: 44px;
  max-width: 160px;
  padding: 6px 10px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-pill, 999px);
  background: var(--color-surface-card);
  color: var(--color-ink);
  font: inherit;
  font-size: 12px;
  line-height: 1.15;
  overflow: hidden;
  cursor: pointer;
  pointer-events: auto;
  transform: translate(-50%, -100%);
}

.castle-tower-label--selected {
  border-width: 2px;
  border-color: var(--color-primary);
}

.castle-tower-label__icon {
  flex: none;
}

.castle-tower-label__name {
  min-width: 0;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
  white-space: normal;
  font-size: 11px;
}

.castle-tower-label__count {
  flex: none;
  font-variant-numeric: tabular-nums;
}
</style>
