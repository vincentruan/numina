/**
 * Scroll-minimize state machine for the floating tabbar.
 *
 * Only runs on pages the caller explicitly allowlists. Uses the real scroll
 * owner (document or an inner scroller), passive listeners, rAF coalescing,
 * and hysteresis so it never thrashes:
 * - cumulative downward scroll (~48px) enters compact
 * - cumulative reverse scroll (~24px), reaching the top, a tabbar-targeted
 *   touch, or keyboard focus restores
 * - route change, overlay/popup open, or deactivation resets
 *
 * Layout reserve is never changed here; only the capsule's visual height does.
 */

export interface LiquidScrollMinimizeOptions {
  /** Pixel height when expanded and compact. */
  expandedHeightPx?: number
  compactHeightPx?: number
  /** Cumulative downward distance that enters compact. */
  compactAfterPx?: number
  /** Cumulative upward distance that restores. */
  restoreAfterPx?: number
  /** Distance from the top within which the bar always restores. */
  topThresholdPx?: number
  /** Called whenever the compact state changes. */
  onCompactChange: (compact: boolean) => void
}

const DEFAULT_EXPANDED_PX = 64
const DEFAULT_COMPACT_PX = 54
const DEFAULT_COMPACT_AFTER_PX = 48
const DEFAULT_RESTORE_AFTER_PX = 24
const DEFAULT_TOP_THRESHOLD_PX = 24

export type LiquidTabbarScrollOwner = Window | HTMLElement

interface AttachTarget {
  owner: LiquidTabbarScrollOwner
  /** Called when the user touches the tabbar itself or focuses a tab inside it. */
  isTabbarTarget: (target: EventTarget | null) => boolean
}

export interface LiquidScrollMinimize {
  /** Start observing a verified scroll owner; no-op when called again for the same owner. */
  attach: (target: AttachTarget) => void
  /** Stop observing and reset compact state. */
  detach: () => void
  /** Pause while an overlay/popup is open; restoring on resume. */
  setPaused: (paused: boolean) => void
  reset: () => void
  /** Restore to expanded (e.g. after a tap on the tabbar). */
  restore: () => void
  isCompact: () => boolean
  /** For tests: the resolved compact height. */
  compactHeightPx: () => number
  expandedHeightPx: () => number
}

function getScrollTop(owner: LiquidTabbarScrollOwner): number {
  return owner instanceof HTMLElement ? owner.scrollTop : window.scrollY
}

function listen(owner: LiquidTabbarScrollOwner, handler: () => void): () => void {
  if (owner instanceof HTMLElement) {
    owner.addEventListener('scroll', handler, { passive: true })
    return () => owner.removeEventListener('scroll', handler)
  }
  window.addEventListener('scroll', handler, { passive: true })
  return () => window.removeEventListener('scroll', handler)
}

export function createLiquidScrollMinimize(
  options: LiquidScrollMinimizeOptions,
): LiquidScrollMinimize {
  const expandedHeightPx = options.expandedHeightPx ?? DEFAULT_EXPANDED_PX
  const compactHeightPx = options.compactHeightPx ?? DEFAULT_COMPACT_PX
  const compactAfterPx = options.compactAfterPx ?? DEFAULT_COMPACT_AFTER_PX
  const restoreAfterPx = options.restoreAfterPx ?? DEFAULT_RESTORE_AFTER_PX
  const topThresholdPx = options.topThresholdPx ?? DEFAULT_TOP_THRESHOLD_PX

  let target: AttachTarget | null = null
  let unlisten: (() => void) | null = null
  let removePressListeners: (() => void) | null = null
  let rafId: number | null = null
  let compact = false
  let paused = false
  let lastScrollTop = 0
  let direction = 0
  let accumulated = 0

  function cancelFrame() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
  }

  function setCompact(next: boolean) {
    if (compact === next) return
    compact = next
    options.onCompactChange(next)
  }

  function reset() {
    cancelFrame()
    direction = 0
    accumulated = 0
    lastScrollTop = target ? getScrollTop(target.owner) : 0
    setCompact(false)
  }

  function evaluate() {
    if (!target || paused) return
    const top = getScrollTop(target.owner)
    if (top <= topThresholdPx) {
      reset()
      return
    }
    const delta = top - lastScrollTop
    lastScrollTop = top
    if (delta === 0) return

    if (!compact) {
      // Accumulate only in one direction; reversing resets the counter.
      if (delta > 0) {
        accumulated = direction >= 0 ? accumulated + delta : delta
        direction = 1
      } else {
        accumulated = delta
        direction = -1
      }
      if (accumulated >= compactAfterPx) setCompact(true)
    } else {
      if (delta < 0) {
        accumulated = direction <= 0 ? accumulated + Math.abs(delta) : Math.abs(delta)
        direction = -1
      } else {
        accumulated = delta
        direction = 1
      }
      if (accumulated >= restoreAfterPx) setCompact(false)
    }
  }

  function onScroll() {
    if (rafId !== null) return
    rafId = requestAnimationFrame(() => {
      rafId = null
      evaluate()
    })
  }

  function restore() {
    reset()
  }

  function attach(next: AttachTarget) {
    detach()
    target = next
    lastScrollTop = getScrollTop(next.owner)
    unlisten = listen(next.owner, onScroll)

    // Keyboard focus on the tabbar restores immediately. Pointer taps are
    // restored by the controller on release (not on press), so a drag begun
    // while compact keeps stable geometry until pointer-up.
    const onFocus = (event: Event) => {
      if (target && target.isTabbarTarget(event.target)) restore()
    }
    document.addEventListener('focusin', onFocus, { passive: true })
    removePressListeners = () => {
      document.removeEventListener('focusin', onFocus)
    }
  }

  function detach() {
    cancelFrame()
    unlisten?.()
    unlisten = null
    removePressListeners?.()
    removePressListeners = null
    target = null
    direction = 0
    accumulated = 0
    setCompact(false)
  }

  function setPaused(next: boolean) {
    if (paused === next) return
    paused = next
    if (paused) reset()
  }

  return {
    attach,
    detach,
    setPaused,
    reset,
    restore,
    isCompact: () => compact,
    compactHeightPx: () => compactHeightPx,
    expandedHeightPx: () => expandedHeightPx,
  }
}
