<template>
  <div class="castle-tower-overlay">
    <button
      v-for="label in labels"
      :key="label.id"
      type="button"
      class="castle-tower-label"
      :class="[
        `castle-tower-label--${detailLevel}`,
        { 'castle-tower-label--selected': label.selected },
      ]"
      data-test="castle-tower-label"
      :aria-label="
        $t('learning.castle.towerA11y', {
          subject: `${label.name} ${label.levelLabel}`,
          mastered: label.mastered,
          total: label.total,
        })
      "
      :aria-pressed="label.selected"
      :style="{
        left: `${label.screenX}px`,
        top: `${label.screenY}px`,
        width: `${TOWER_LABEL_WIDTH}px`,
        '--plaque-accent': label.accent,
      }"
      @click="emit('select', label.id)"
    >
      <span class="castle-tower-label__icon" aria-hidden="true">{{ label.icon }}</span>
      <span class="castle-tower-label__main">
        <strong class="castle-tower-label__name">{{ label.name }}</strong>
        <span class="castle-tower-label__meta">{{ label.levelLabel }}</span>
      </span>
    </button>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'CastleTowerOverlay' })

import { computed } from 'vue'
import { TOWER_LABEL_WIDTH } from './towerLabelProjection'

/** One projected, bottom-anchored tower pill. */
export interface CastleTowerLabel {
  id: string
  screenX: number
  screenY: number
  name: string
  icon: string
  accent: string
  levelLabel: string
  mastered: number
  total: number
  selected: boolean
}

const props = defineProps<{ labels: CastleTowerLabel[]; zoomLevel?: number }>()
const detailLevel = computed(() => {
  if (props.zoomLevel == null) return 'detail'
  const zoom = props.zoomLevel
  return zoom > 2.1 ? 'detail' : zoom > 1.25 ? 'progress' : 'compact'
})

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
  max-width: 96px;
  padding: 3px 7px;
  border: 1px solid rgb(255 255 255 / 62%);
  border-radius: 999px;
  background: rgb(255 253 246 / 86%);
  box-shadow: 0 3px 12px rgb(30 55 40 / 18%);
  color: #3b4e43;
  font: inherit;
  font-size: 10px;
  line-height: 1.05;
  opacity: 0.96;
  overflow: hidden;
  cursor: pointer;
  pointer-events: auto;
  transform: translate(-50%, -100%);
  backdrop-filter: blur(6px);
  transition: background 0.15s ease, box-shadow 0.15s ease;
}

.castle-tower-label--selected {
  background: rgb(255 255 255 / 96%);
  box-shadow: 0 4px 16px rgb(30 55 40 / 24%), 0 0 0 2px rgb(91 145 104 / 28%);
}

.castle-tower-label__icon {
  flex: none;
  font-size: 12px;
}

.castle-tower-label__main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  line-height: 1.05;
}

.castle-tower-label__name {
  min-width: 0;
  display: block;
  overflow: hidden;
  font-size: 11px;
  font-weight: 800;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.castle-tower-label__meta {
  font-size: 9px;
  font-weight: 700;
  color: #6e8173;
}

@media (prefers-reduced-motion: reduce) {
  .castle-tower-label {
    transition: none;
  }
}
</style>
