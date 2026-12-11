<template>
  <div class="universe-hud" :class="`universe-hud--${level}`" data-test="universe-hud">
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
    <div class="universe-hud__display-tools" data-test="universe-display-tools">
      <button type="button" class="universe-hud__display-tool" aria-label="display mode" @click.stop>+</button>
      <button type="button" class="universe-hud__display-tool" aria-label="reset display" @click.stop>◎</button>
      <button type="button" class="universe-hud__display-tool" aria-label="sparkle" @click.stop>✦</button>
    </div>

    <div v-if="level !== 'island'" class="universe-hud__toolstrip" data-test="universe-toolstrip">
      <button
        type="button"
        class="universe-hud__tool"
        data-test="universe-zoom-in"
        :aria-label="t('learning.universe.zoomIn')"
        @click="emit('zoom-in')"
      >
        +
      </button>
      <span class="universe-hud__zoom">100%</span>
      <button
        type="button"
        class="universe-hud__tool"
        data-test="universe-zoom-out"
        :aria-label="t('learning.universe.zoomOut')"
        @click="emit('zoom-out')"
      >
        −
      </button>
    </div>

    <div v-if="level === 'planet'" class="universe-hud__subbar" data-test="universe-subbar">
      <span class="universe-hud__crumb">🏠 › {{ breadcrumb || title }}</span>
      <div class="universe-hud__meter-wrap">
        <span class="universe-hud__meter-track">
          <span class="universe-hud__meter-fill" :style="{ width: `${Math.round((progressRatio ?? 0) * 100)}%` }" />
        </span>
        <span class="universe-hud__meter-text">{{ progress }}</span>
      </div>
    </div>

    <div v-else-if="level === 'island' && stageStatuses?.length" class="universe-hud__stepper" data-test="universe-stepper">
      <span class="universe-hud__stepper-label">◎ {{ t('learning.universe.universeProgressLabel') }}</span>
      <div class="universe-hud__steps">
        <span
          v-for="(status, idx) in stageStatuses"
          :key="idx"
          class="universe-hud__step"
          :class="`universe-hud__step--${status}`"
        >
          {{ status === 'mastered' ? '✓' : status === 'locked' ? '🔒' : '•' }}
        </span>
      </div>
      <button type="button" class="universe-hud__mini-reset" @click="emit('reset')">
        ↺ {{ t('learning.universe.universeResetShort') }}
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
      ▶ {{ actionLabel }}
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
  level?: 'universe' | 'planet' | 'island'
  breadcrumb?: string
  progressRatio?: number
  stageStatuses?: string[]
}>()

const emit = defineEmits<{
  back: []
  reset: []
  action: []
  'zoom-in': []
  'zoom-out': []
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
  font-size: 16px;
  font-weight: 700;
  text-align: center;
  text-overflow: ellipsis;
  text-shadow: 0 2px 8px rgb(10 12 30 / 75%);
  white-space: nowrap;
}
.universe-hud__progress {
  padding: 4px 10px;
  border: 1px solid rgb(255 255 255 / 22%);
  border-radius: 12px;
  background: rgb(28 34 68 / 76%);
  color: #e9eeff;
  font-size: 11px;
  font-weight: 600;
}
.universe-hud__back,
.universe-hud__reset {
  width: 44px;
  height: 44px;
  border: 1px solid rgb(255 255 255 / 42%);
  border-radius: 14px;
  background: rgb(28 34 68 / 74%);
  color: #f7f2ff;
  font-size: 24px;
  pointer-events: auto;
}
.universe-hud__display-tools {
  position: absolute;
  top: calc(max(8px, env(safe-area-inset-top)) + 6px);
  right: 56px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  pointer-events: auto;
}
.universe-hud__display-tool {
  width: 24px;
  height: 24px;
  border: 1px solid rgb(255 255 255 / 45%);
  border-radius: 8px;
  background: rgb(35 42 78 / 72%);
  color: #f7f2ff;
  font-size: 12px;
}
.universe-hud--planet .universe-hud__toolstrip {
  top: calc(max(8px, env(safe-area-inset-top)) + 96px);
}
.universe-hud__toolstrip {
  position: absolute;
  top: calc(max(8px, env(safe-area-inset-top)) + 52px);
  left: 50%;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border: 1px solid rgb(255 255 255 / 36%);
  border-radius: 16px;
  background: rgb(248 244 255 / 92%);
  box-shadow: 0 4px 14px rgb(12 16 40 / 22%);
  pointer-events: auto;
  transform: translateX(-50%);
}
.universe-hud--planet .universe-hud__display-tools {
  position: absolute;
  top: calc(max(8px, env(safe-area-inset-top)) + 6px);
  right: 56px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  pointer-events: auto;
}
.universe-hud__display-tool {
  width: 24px;
  height: 24px;
  border: 1px solid rgb(255 255 255 / 45%);
  border-radius: 8px;
  background: rgb(35 42 78 / 72%);
  color: #f7f2ff;
  font-size: 12px;
}
.universe-hud--planet .universe-hud__toolstrip {
  top: calc(max(8px, env(safe-area-inset-top)) + 96px);
}
.universe-hud__toolstrip {
  top: calc(max(8px, env(safe-area-inset-top)) + 96px);
}
.universe-hud__tool {
  width: 32px;
  height: 32px;
  border: 1px solid rgb(255 255 255 / 78%);
  border-radius: 10px;
  background: rgb(255 255 255 / 88%);
  color: #343958;
  font-size: 18px;
  font-weight: 700;
}
.universe-hud__zoom {
  min-width: 34px;
  color: #4b5272;
  font-size: 11px;
  font-weight: 700;
  text-align: center;
}
.universe-hud__subbar,
.universe-hud__stepper {
  position: absolute;
  top: calc(max(8px, env(safe-area-inset-top)) + 52px);
  left: 10px;
  right: 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 12px;
  border: 1px solid rgb(255 255 255 / 28%);
  border-radius: 16px;
  background: rgb(246 242 252 / 90%);
  box-shadow: 0 4px 14px rgb(12 16 40 / 22%);
  color: #2b2f4a;
  font-size: 12px;
  font-weight: 600;
}
.universe-hud__crumb {
  white-space: nowrap;
}
.universe-hud__meter-wrap {
  display: flex;
  align-items: center;
  gap: 6px;
}
.universe-hud__meter-track {
  width: 64px;
  height: 7px;
  overflow: hidden;
  border-radius: 999px;
  background: #d8d4ea;
}
.universe-hud__meter-fill {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, #4cd1b8, #5cb4e0);
}
.universe-hud__meter-text {
  color: #464c6b;
  font-size: 11px;
}
.universe-hud__stepper-label {
  white-space: nowrap;
}
.universe-hud__steps {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: space-around;
  max-width: 140px;
}
.universe-hud__steps::before {
  content: '';
  position: absolute;
  left: 12px;
  right: 12px;
  height: 3px;
  background: #d4d7e6;
  z-index: 0;
}
.universe-hud__step {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border: 2px solid #ffffff;
  border-radius: 50%;
  background: #b9bfd4;
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
}
.universe-hud__step--mastered {
  background: #f2b749;
}
.universe-hud__step--learning,
.universe-hud__step--review {
  background: #48c9d4;
  box-shadow: 0 0 0 3px rgb(72 201 212 / 28%);
}
.universe-hud__mini-reset {
  padding: 2px 6px;
  border: 0;
  background: transparent;
  color: #4b5272;
  font-size: 11px;
  font-weight: 600;
  pointer-events: auto;
}
.universe-hud__action {
  position: absolute;
  bottom: calc(64px + env(safe-area-inset-bottom));
  left: 50%;
  min-width: 146px;
  min-height: 44px;
  padding: 9px 22px;
  border: 2px solid rgb(255 255 255 / 65%);
  border-radius: 24px;
  background: linear-gradient(135deg, #4ae2d2, #38b8e0);
  box-shadow: 0 8px 22px rgb(34 176 204 / 45%);
  color: #ffffff;
  font-size: 15px;
  font-weight: 700;
  text-shadow: 0 1px 2px rgb(10 40 70 / 28%);
  pointer-events: auto;
  transform: translateX(-50%);
}
.universe-hud__hint {
  position: absolute;
  bottom: calc(14px + env(safe-area-inset-bottom));
  left: 50%;
  max-width: calc(100% - 32px);
  margin: 0;
  padding: 5px 12px;
  border-radius: 14px;
  background: rgb(28 34 68 / 65%);
  color: #dfe5ff;
  font-size: 11px;
  text-align: center;
  white-space: nowrap;
  transform: translateX(-50%);
}
</style>
