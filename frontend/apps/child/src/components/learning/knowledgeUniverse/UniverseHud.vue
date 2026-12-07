<template>
  <div class="universe-hud" data-test="universe-hud">
    <div class="universe-hud__bar">
      <button
        type="button"
        class="universe-hud__back"
        data-test="universe-back"
        :aria-label="t('learning.universe.universeBack')"
        @click="emit('back')"
      >
        ‹
      </button>
      <strong class="universe-hud__title" data-test="universe-title">{{ title }}</strong>
      <span class="universe-hud__progress" data-test="universe-progress">{{ progress }}</span>
      <button
        type="button"
        class="universe-hud__reset"
        data-test="universe-reset"
        :aria-label="t('learning.universe.universeReset')"
        @click="emit('reset')"
      >
        ↺
      </button>
    </div>
    <p v-if="!actionTopicId" class="universe-hud__hint" data-test="universe-hint">
      {{ actionLabel }}
    </p>
    <button
      v-else
      type="button"
      class="universe-hud__action"
      data-test="universe-action"
      @click="emit('action')"
    >
      {{ actionLabel }}
    </button>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'UniverseHud' })
import { useI18n } from 'vue-i18n'

defineProps<{
  title: string
  progress: string
  actionLabel: string
  actionTopicId?: string
}>()

const emit = defineEmits<{
  back: []
  reset: []
  action: []
}>()
const { t } = useI18n()
</script>

<style scoped>
.universe-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.universe-hud__bar {
  position: absolute;
  top: max(8px, env(safe-area-inset-top));
  left: 10px;
  right: 10px;
  display: grid;
  grid-template-columns: 44px 1fr auto 44px;
  align-items: center;
  gap: 6px;
}
.universe-hud__title {
  overflow: hidden;
  color: #f7f2ff;
  font-size: 15px;
  text-align: center;
  text-overflow: ellipsis;
  text-shadow: 0 2px 8px rgb(10 12 30 / 70%);
  white-space: nowrap;
}
.universe-hud__progress {
  padding: 4px 8px;
  border-radius: 12px;
  background: rgb(32 41 77 / 72%);
  color: #dfe5ff;
  font-size: 11px;
}
.universe-hud__back,
.universe-hud__reset {
  width: 44px;
  height: 44px;
  border: 1px solid rgb(255 255 255 / 45%);
  border-radius: 14px;
  background: rgb(32 41 77 / 72%);
  color: #f7f2ff;
  font-size: 24px;
  pointer-events: auto;
}
.universe-hud__action {
  position: absolute;
  bottom: calc(64px + env(safe-area-inset-bottom));
  left: 50%;
  min-width: 128px;
  min-height: 44px;
  padding: 8px 16px;
  border: 0;
  border-radius: 22px;
  background: linear-gradient(135deg, #6dd8c8, #79b7d6);
  box-shadow: 0 8px 20px rgb(20 40 80 / 35%);
  color: #102541;
  font-weight: 700;
  pointer-events: auto;
  transform: translateX(-50%);
}
.universe-hud__hint {
  position: absolute;
  bottom: calc(20px + env(safe-area-inset-bottom));
  left: 50%;
  max-width: calc(100% - 32px);
  margin: 0;
  padding: 6px 12px;
  border-radius: 16px;
  background: rgb(32 41 77 / 72%);
  color: #dfe5ff;
  font-size: 12px;
  text-align: center;
  transform: translateX(-50%);
}
</style>
