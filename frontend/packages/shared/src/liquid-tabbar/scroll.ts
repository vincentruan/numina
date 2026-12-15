/**
 * Scroll-minimize state machine for the floating tabbar.
 *
 * Only runs on pages the caller explicitly allowlists. Uses the real scroll
 * owner (document or an inner scroller), passive listeners, rAF coalescing,
 * and hysteresis so it never thrashes:
 * - cumulative downward scroll (~48px) enters compact
 * - cumulative reverse scroll (~24px) or reaching the top restores
 * - route change or overlay/popup open resets; deactivation detaches
 * (Tabbar-targeted touch and keyboard focus restore via the controller.)
 *
 * Layout reserve is never changed here; only the capsule's visual height does.
 */

export interface LiquidScrollMinimizeOptions {
  /** Cumulative downward distance that enters compact. */
  compactAfterPx?: number
  /** Cumulative upward distance that restores. */
  restoreAfterPx?: number
  /** Distance from the top within which the bar always restores. */
  topThresholdPx?: number
  /** Called whenever the compact state changes. */
  onCompactChange: (compact: boolean) => void
}

const DEFAULT_COMPACT_AFTER_PX = 48
const DEFAULT_RESTORE_AFTER_PX = 24
const DEFAULT_TOP_THRESHOLD_PX = 24

export type LiquidTabbarScrollOwner = Window | HTMLElement

export interface AttachTarget {
  /** The verified scroll owner to observe (document or an inner scroller). */
  owner: LiquidTabbarScrollOwner
}

export interface LiquidScrollMinimize {
  /** Start observing a verified scroll owner; no-op when called again for the same owner. */
  attach: (target: AttachTarget) => void
  /** Stop observing and reset compact state. */
  detach: () => void
  /** Pause while an overlay/popup is open; restoring on resume. */
  setPaused: (paused: boolean) => void
  /** Restore to expanded (e.g. after a tap on the tabbar). */
  restore: () => void
  isCompact: () => boolean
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
  const compactAfterPx = options.compactAfterPx ?? DEFAULT_COMPACT_AFTER_PX
  const restoreAfterPx = options.restoreAfterPx ?? DEFAULT_RESTORE_AFTER_PX
  const topThresholdPx = options.topThresholdPx ?? DEFAULT_TOP_THRESHOLD_PX

  let target: AttachTarget | null = null
  let unlisten: (() => void) | null = null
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
  }

  function detach() {
    cancelFrame()
    unlisten?.()
    unlisten = null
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
    restore,
    isCompact: () => compact,
  }
}
