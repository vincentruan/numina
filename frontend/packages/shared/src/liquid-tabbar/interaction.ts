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
  let suppressClickUntil = 0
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
      suppressClickUntil = Date.now() + 400
      setPhase('settle')
      clearSettleTimer()
      const reduced = options.isReducedMotion?.() ?? false
      if (reduced || settleMs <= 0) {
        options.onSelect(chosen.name)
        setPhase('idle')
      } else {
        options.onSelect(chosen.name)
        settleTimer = setTimeout(() => {
          settleTimer = null
          if (phase === 'settle') setPhase('idle')
        }, settleMs)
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
    if (suppressClickUntil === 0 || Date.now() > suppressClickUntil) return
    const hit = findItemIndex(event.target)
    if (!hit) return
    event.preventDefault()
    event.stopPropagation()
    suppressClickUntil = 0
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Enter' && event.key !== ' ') return
    if (event.defaultPrevented) return
    const hit = findItemIndex(event.target)
    if (!hit) return
    // Vant 4.10.2 tab items are click-only; activate the same single-navigation
    // path the drag uses, and stop the browser's default Space scroll.
    event.preventDefault()
    event.stopPropagation()
    options.onSelect(hit.name)
    suppressClickUntil = Date.now() + 400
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
  }

  function detach() {
    detached = true
    clearSettleTimer()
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
    start = null
    previewName = null
    suppressClickUntil = 0
    phase = 'idle'
  }

  return {
    attach,
    detach,
    reset,
    phase: () => phase,
  }
}
