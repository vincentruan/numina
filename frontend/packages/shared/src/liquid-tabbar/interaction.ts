/**
 * Shared pointer/keyboard interaction for the floating tabbar.
 *
 * States: idle -> pressed -> dragging -> settle -> idle.
 * - A tap under threshold is left to Vant's own change path.
 * - A horizontal-dominant drag beyond threshold captures the pointer, previews
 *   the lens visually, and commits at most one selection on pointer-up.
 * - Cancel, lost capture, destruction, or an external route change returns to
 *   idle without a navigation.
 */

export type LiquidTabbarPhase = 'idle' | 'pressed' | 'dragging' | 'settle'

export interface LiquidPointerInteractionOptions {
  /** Called when the shell receives a primary pointerdown on a tab item. */
  getActiveName: () => string | null | undefined
  /** Called when the user drags and releases over a visible tab. Must navigate at most once. */
  onSelect: (name: string) => void
  /** Called to preview the lens during a drag (index-independent: pass the name). */
  onPreview: (name: string | null) => void
  /** Called after a drag settles or is cancelled. */
  onPhaseChange?: (phase: LiquidTabbarPhase) => void
  /** True when the user prefers reduced motion; skips elastic/settle delays. */
  isReducedMotion?: () => boolean
  /** Pixels of horizontal-dominant movement required before a drag begins. */
  thresholdPx?: number
  /** Pixels from item center used to pick the nearest visible tab on release. */
  settleMs?: number
  /** Returns the currently visible tab items in DOM order. */
  getItems: () => Array<{ name: string; element: HTMLElement }>
}

const DEFAULT_THRESHOLD_PX = 8
const DEFAULT_SETTLE_MS = 360

export interface LiquidPointerInteraction {
  attach: (shell: HTMLElement) => void
  detach: () => void
  reset: () => void
  phase: () => LiquidTabbarPhase
}

interface PointerStart {
  pointerId: number
  x: number
  y: number
  itemIndex: number
}

export function createLiquidPointerInteraction(
  options: LiquidPointerInteractionOptions,
): LiquidPointerInteraction {
  let shell: HTMLElement | null = null
  let phase: LiquidTabbarPhase = 'idle'
  let start: PointerStart | null = null
  let previewName: string | null = null
  let detached = false
  // One-shot suppression: armed only by a completed drag and consumed by the
  // synthetic click that immediately follows that drag's pointerup. It is not
  // a wall-clock window: a legitimate tap elsewhere never gets swallowed.
  let suppressNextClick = false
  let suppressResetTimer: ReturnType<typeof setTimeout> | null = null
  let settleTimer: ReturnType<typeof setTimeout> | null = null

  const threshold = options.thresholdPx ?? DEFAULT_THRESHOLD_PX
  const settleMs = options.settleMs ?? DEFAULT_SETTLE_MS

  function setPhase(next: LiquidTabbarPhase) {
    phase = next
    options.onPhaseChange?.(next)
  }

  function clearSettleTimer() {
    if (settleTimer !== null) {
      clearTimeout(settleTimer)
      settleTimer = null
    }
  }

  function clearSuppressTimer() {
    if (suppressResetTimer !== null) {
      clearTimeout(suppressResetTimer)
      suppressResetTimer = null
    }
  }

  function armSuppressNextClick() {
    suppressNextClick = true
    clearSuppressTimer()
    // The synthetic click follows pointerup in the same task; if none arrives
    // by the next macrotask the gate must not outlive the gesture.
    suppressResetTimer = setTimeout(() => {
      suppressResetTimer = null
      suppressNextClick = false
    }, 0)
  }

  function resetVisual() {
    previewName = null
    options.onPreview(null)
  }

  function reset() {
    clearSettleTimer()
    start = null
    resetVisual()
    if (phase !== 'idle') setPhase('idle')
  }

  function itemIndexAt(clientX: number, clientY: number): number {
    const items = options.getItems()
    let best = -1
    let bestDistance = Number.POSITIVE_INFINITY
    for (let i = 0; i < items.length; i += 1) {
      const rect = items[i].element.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      const nearX = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0
      const nearY = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0
      // Vertical distance is weighted so a tap in the page does not drag the bar.
      const distance = nearX + nearY * 2
      if (distance < bestDistance) {
        bestDistance = distance
        best = i
      }
    }
    return best
  }

  function findItemIndex(target: EventTarget | null): { index: number; name: string; element: HTMLElement } | null {
    if (!(target instanceof Element)) return null
    const item = target.closest<HTMLElement>('.van-tabbar-item')
    if (!item) return null
    const items = options.getItems()
    const index = items.findIndex((entry) => entry.element === item)
    if (index < 0) return null
    return { index, name: items[index].name, element: item }
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary) return
    if (detached) return
    const hit = findItemIndex(event.target)
    if (!hit) return
    if (start !== null) return
    start = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, itemIndex: hit.index }
    setPhase('pressed')
  }

  function onPointerUpDocument(event: PointerEvent) {
    // A release anywhere ends the press: pointer capture is only requested
    // after the drag threshold, so a tap or a near-miss released outside the
    // shell never reaches the shell's own pointerup listener.
    if (!start || event.pointerId !== start.pointerId) return
    finish(event, true)
  }

  function onPointerCancelDocument(event: PointerEvent) {
    if (!start || event.pointerId !== start.pointerId) return
    finish(event, false)
  }

  function onPointerDownDocument(event: PointerEvent) {
    // A second primary pointerdown while a press is live (pointer id changed
    // without an up/cancel, e.g. a lost touchend) abandons the stale press so
    // the state machine cannot stay stuck in pressed.
    if (start && event.isPrimary && event.pointerId !== start.pointerId) {
      reset()
    }
  }

  function onPointerMove(event: PointerEvent) {
    if (!start || event.pointerId !== start.pointerId) return
    if (phase === 'pressed') {
      const dx = event.clientX - start.x
      const dy = event.clientY - start.y
      if (Math.abs(dx) > threshold && Math.abs(dx) > Math.abs(dy)) {
        // Only after confirming a horizontal drag do we take capture.
        try { shell?.setPointerCapture(event.pointerId) } catch { /* element may be gone */ }
        setPhase('dragging')
      } else if (Math.abs(dy) > threshold && Math.abs(dy) > Math.abs(dx)) {
        // Vertical gesture belongs to the page; abandon the press.
        reset()
        return
      } else {
        return
      }
    }
    if (phase === 'dragging') {
      const nearest = nearestItem(event.clientX, event.clientY)
      if (nearest && nearest.name !== previewName) {
        previewName = nearest.name
        options.onPreview(nearest.name)
      }
    }
  }

  function nearestItem(clientX: number, clientY: number): { name: string; element: HTMLElement } | null {
    const items = options.getItems()
    const index = itemIndexAt(clientX, clientY)
    return index >= 0 ? items[index] : null
  }

  function finish(event: PointerEvent, committed: boolean) {
    if (!start || event.pointerId !== start.pointerId) return
    const wasDragging = phase === 'dragging'
    const chosen = committed ? nearestItem(event.clientX, event.clientY) : null
    if (shell?.hasPointerCapture?.(event.pointerId)) {
      try { shell.releasePointerCapture(event.pointerId) } catch { /* already released */ }
    }
    start = null
    resetVisual()
    if (wasDragging && chosen) {
      // Only a completed drag produces a synthetic click to suppress.
      armSuppressNextClick()
      setPhase('settle')
      clearSettleTimer()
      const reduced = options.isReducedMotion?.() ?? false
      try {
        options.onSelect(chosen.name)
      } finally {
        // A throwing select callback must not leave the phase stuck in settle.
        if (reduced || settleMs <= 0) {
          setPhase('idle')
        } else {
          settleTimer = setTimeout(() => {
            settleTimer = null
            if (phase === 'settle') setPhase('idle')
          }, settleMs)
        }
      }
    } else {
      setPhase('idle')
    }
  }

  function onPointerUp(event: PointerEvent) {
    if (!start || event.pointerId !== start.pointerId) return
    finish(event, true)
  }

  function onPointerCancel(event: PointerEvent) {
    if (!start || event.pointerId !== start.pointerId) return
    finish(event, false)
  }

  function onLostPointerCapture(event: PointerEvent) {
    // A capture loss without a normal up is an abort.
    if (!start || event.pointerId !== start.pointerId) return
    if (phase === 'dragging') finish(event, false)
  }

  function onClickCapture(event: MouseEvent) {
    // Suppress the synthetic click after a completed drag so it cannot
    // trigger a second navigation through Vant's item click handler.
    // The gate is consumed by the first click after the drag, whatever item
    // it lands on, and is also cleared on the next macrotask so a drag that
    // produces no click cannot swallow a later legitimate tap.
    if (!suppressNextClick) return
    suppressNextClick = false
    clearSuppressTimer()
    if (!findItemIndex(event.target)) return
    event.preventDefault()
    event.stopPropagation()
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    if (event.defaultPrevented || event.repeat) return
    const hit = findItemIndex(event.target)
    if (!hit) return
    // Vant 4.10.2 tab items are click-only; activate the same single-navigation
    // path the drag uses, and stop the browser's default Space scroll.
    // preventDefault on keydown suppresses the browser's synthetic click, so
    // no click-suppression window is armed here.
    event.preventDefault()
    event.stopPropagation()
    options.onSelect(hit.name)
  }

  function attach(host: HTMLElement) {
    detach()
    detached = false
    shell = host
    shell.addEventListener('pointerdown', onPointerDown)
    shell.addEventListener('pointermove', onPointerMove)
    shell.addEventListener('pointerup', onPointerUp)
    shell.addEventListener('pointercancel', onPointerCancel)
    shell.addEventListener('lostpointercapture', onLostPointerCapture)
    shell.addEventListener('click', onClickCapture, true)
    shell.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerup', onPointerUpDocument)
    window.addEventListener('pointercancel', onPointerCancelDocument)
    window.addEventListener('pointerdown', onPointerDownDocument, true)
  }

  function detach() {
    detached = true
    clearSettleTimer()
    clearSuppressTimer()
    if (shell) {
      shell.removeEventListener('pointerdown', onPointerDown)
      shell.removeEventListener('pointermove', onPointerMove)
      shell.removeEventListener('pointerup', onPointerUp)
      shell.removeEventListener('pointercancel', onPointerCancel)
      shell.removeEventListener('lostpointercapture', onLostPointerCapture)
      shell.removeEventListener('click', onClickCapture, true)
      shell.removeEventListener('keydown', onKeyDown)
      shell = null
    }
    window.removeEventListener('pointerup', onPointerUpDocument)
    window.removeEventListener('pointercancel', onPointerCancelDocument)
    window.removeEventListener('pointerdown', onPointerDownDocument, true)
    start = null
    previewName = null
    suppressNextClick = false
    phase = 'idle'
  }

  return {
    attach,
    detach,
    reset,
    phase: () => phase,
  }
}
