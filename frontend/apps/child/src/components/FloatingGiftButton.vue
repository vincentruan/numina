<template>
  <button
    v-if="visible"
    ref="buttonRef"
    type="button"
    class="floating-gift"
    :style="{ transform: `translate3d(${position.x}px, ${position.y}px, 0)` }"
    :aria-label="t('ledger.giftFabLabel')"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="cancelGesture"
    @click="onClick"
    @contextmenu.prevent
  >
    🎁
  </button>
</template>

<script setup lang="ts">
import { onActivated, onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'

const emit = defineEmits<{
  activate: []
}>()

const { t } = useI18n()

const LONG_PRESS_MS = 500
const MOVE_THRESHOLD_PX = 8

const buttonRef = ref<HTMLButtonElement | null>(null)
const visible = ref(true)
const position = ref({ x: 0, y: 0 })

let pointerId: number | null = null
let startX = 0
let startY = 0
let originX = 0
let originY = 0
let moved = false
let longPressTimer: ReturnType<typeof setTimeout> | null = null
let suppressClick = false
let bounds: { left: number; top: number; right: number; bottom: number } | null = null

function clearLongPress() {
  if (longPressTimer !== null) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
}

function onPointerDown(event: PointerEvent) {
  if (!event.isPrimary) return
  pointerId = event.pointerId
  startX = event.clientX
  startY = event.clientY
  originX = position.value.x
  originY = position.value.y
  moved = false
  suppressClick = false

  const rect = buttonRef.value?.getBoundingClientRect()
  if (rect) {
    bounds = {
      left: -rect.left + position.value.x + 16,
      top: -rect.top + position.value.y + 16,
      right: window.innerWidth - rect.right + position.value.x - 16,
      bottom: window.innerHeight - rect.bottom + position.value.y - 16,
    }
  }

  clearLongPress()
  longPressTimer = setTimeout(() => {
    longPressTimer = null
    if (moved) return
    visible.value = false
    suppressClick = true
  }, LONG_PRESS_MS)

  buttonRef.value?.setPointerCapture?.(event.pointerId)
}

function clamp(value: number, min: number, max: number): number {
  if (min > max) return (min + max) / 2
  return Math.min(max, Math.max(min, value))
}

function onPointerMove(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  const dx = event.clientX - startX
  const dy = event.clientY - startY
  if (!moved && Math.hypot(dx, dy) <= MOVE_THRESHOLD_PX) return
  moved = true
  clearLongPress()
  const area = bounds ?? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
  position.value = {
    x: clamp(originX + dx, area.left, area.right),
    y: clamp(originY + dy, area.top, area.bottom),
  }
}

function finishPointer(event: PointerEvent) {
  if (event.pointerId !== pointerId) return
  clearLongPress()
  pointerId = null
  bounds = null
  if (buttonRef.value?.hasPointerCapture?.(event.pointerId)) {
    buttonRef.value.releasePointerCapture(event.pointerId)
  }
}

function onPointerUp(event: PointerEvent) {
  finishPointer(event)
}

function cancelGesture() {
  clearLongPress()
  pointerId = null
  bounds = null
}

function onClick() {
  if (suppressClick) {
    suppressClick = false
    return
  }
  if (moved) return
  emit('activate')
}

// The child app KeepAlives tab pages: re-entering this page is a fresh
// "visit", so restore the gift even if it was long-pressed away last time.
onActivated(() => {
  visible.value = true
  position.value = { x: 0, y: 0 }
  cancelGesture()
})

onBeforeUnmount(cancelGesture)
</script>

<style scoped>
.floating-gift {
  position: fixed;
  right: 20px;
  bottom: calc(var(--liquid-nav-occupied, 80px) + 20px);
  z-index: 1500;
  width: 48px;
  height: 48px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-pill);
  background: var(--color-surface-card);
  box-shadow: 0 4px 16px rgba(10, 26, 26, 0.18);
  font-size: 24px;
  line-height: 1;
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.floating-gift:active {
  cursor: grabbing;
  filter: brightness(0.97);
}
</style>
