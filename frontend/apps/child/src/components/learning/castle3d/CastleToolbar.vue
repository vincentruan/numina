<template>
  <div
    class="castle-toolbar"
    data-test="castle3d-toolbar"
  >
    <button
      type="button"
      class="castle-toolbar__btn castle-toolbar__btn--zoom"
      data-test="castle3d-zoom-in"
      :aria-label="$t('learning.castle3d.zoomIn')"
      :title="$t('learning.castle3d.zoomIn')"
      @click="emit('zoomIn')"
    >
      <span aria-hidden="true">＋</span>
    </button>
    <div class="castle-toolbar__zoom" data-test="castle3d-zoom-level">
      {{ Math.round(zoom * 100) }}%
    </div>
    <button
      type="button"
      class="castle-toolbar__btn castle-toolbar__btn--zoom"
      data-test="castle3d-zoom-out"
      :aria-label="$t('learning.castle3d.zoomOut')"
      :title="$t('learning.castle3d.zoomOut')"
      @click="emit('zoomOut')"
    >
      <span aria-hidden="true">－</span>
    </button>
    <button
      type="button"
      class="castle-toolbar__btn"
      data-test="castle3d-panorama"
      :aria-label="$t('learning.castle3d.panorama')"
      :title="$t('learning.castle3d.panorama')"
      @click="emit('panorama')"
    >
      <span aria-hidden="true">🗺️</span>
    </button>
    <button
      type="button"
      class="castle-toolbar__btn"
      data-test="castle3d-reset"
      :aria-label="$t('learning.castle3d.resetView')"
      :title="$t('learning.castle3d.resetView')"
      @click="emit('reset')"
    >
      <span aria-hidden="true">🧭</span>
    </button>
    <button
      type="button"
      class="castle-toolbar__btn"
      data-test="castle3d-autofit"
      :aria-label="$t('learning.castle3d.autoFit')"
      :title="$t('learning.castle3d.autoFit')"
      @click="emit('autoFit')"
    >
      <span aria-hidden="true">✨</span>
    </button>
    <button
      v-if="fullscreenSupported"
      type="button"
      class="castle-toolbar__btn"
      data-test="castle3d-fullscreen"
      :aria-label="fullscreenLabel"
      :title="fullscreenLabel"
      @click="emit('fullscreen')"
    >
      <span aria-hidden="true">⛶</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

defineOptions({ name: 'CastleToolbar' })

const props = defineProps<{
  /** Relative zoom (1 = auto-fit framing). */
  zoom: number
  fullscreenSupported?: boolean
  isFullscreen?: boolean
}>()

const emit = defineEmits<{
  zoomIn: []
  zoomOut: []
  panorama: []
  reset: []
  autoFit: []
  fullscreen: []
}>()

const { t } = useI18n()
const fullscreenLabel = computed(() =>
  props.isFullscreen ? t('learning.castle3d.exitFullscreen') : t('learning.castle3d.fullscreen'),
)
</script>

<style scoped>
.castle-toolbar {
  position: absolute;
  top: 50%;
  right: 10px;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 10px 7px;
  border: 2px solid #c99b4a;
  border-radius: 16px;
  background: linear-gradient(180deg, rgb(255 249 230 / 92%), rgb(240 220 178 / 90%));
  box-shadow:
    0 3px 0 #9b682d,
    0 8px 18px rgb(74 48 16 / 20%);
  transform: translateY(-50%);
}

.castle-toolbar__btn {
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 1.5px solid #b8873a;
  border-radius: 12px;
  background: linear-gradient(180deg, #fff6dd, #f4dca6);
  color: #5b3b1c;
  font-size: 18px;
  line-height: 1;
  box-shadow:
    0 2px 0 #9b682d,
    inset 0 1px 0 #fff8e4;
  cursor: pointer;
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}

.castle-toolbar__btn:active {
  transform: translateY(1px);
  box-shadow: 0 1px 0 #9b682d;
}

.castle-toolbar__btn--zoom {
  font-weight: 900;
  font-size: 20px;
}

.castle-toolbar__zoom {
  min-width: 44px;
  padding: 2px 0;
  border-radius: 8px;
  background: rgb(91 59 28 / 12%);
  color: #5b3b1c;
  font-size: 10px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  text-align: center;
}

@media (max-width: 700px) {
  .castle-toolbar {
    top: calc(8px + env(safe-area-inset-top, 0px));
    right: 8px;
    bottom: auto;
    flex-direction: row;
    gap: 4px;
    padding: 5px 6px;
    transform: none;
  }
  .castle-toolbar__btn {
    width: 40px;
    height: 40px;
  }
  .castle-toolbar__zoom {
    min-width: 38px;
    font-size: 9px;
  }
}
</style>
