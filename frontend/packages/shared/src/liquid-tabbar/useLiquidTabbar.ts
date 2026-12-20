import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch, type Ref } from 'vue'
import {
  createLiquidPointerInteraction,
  type LiquidPointerInteraction,
  type LiquidTabItem,
  type LiquidTabbarPhase,
} from './interaction'
import { createLiquidScrollMinimize, type LiquidScrollMinimize } from './scroll'

export interface LiquidTabListOptions {
  /** The selected tab, derived from the route by the calling component. */
  activeName: Ref<string | null | undefined>
  /** The tabs currently rendered; the lens hides when the selection is not among them. */
  visibleNames: Ref<readonly string[]>
  /** Called by drag/keyboard selection with the chosen tab name. */
  onSelect?: (name: string) => void
  /** Optional test seam; defaults to window.matchMedia('(prefers-reduced-motion: reduce)'). */
  isReducedMotion?: () => boolean
  /**
   * Scroll-minimize allowlist predicate. Called when the bar attaches; return
   * true only for pages whose real scroll owner has been verified.
   */
  allowScrollMinimize?: () => boolean
  /** Optional test seam: the scroll owner to observe (defaults to window). */
  getScrollOwner?: () => HTMLElement | Window
  /**
   * Route identity used to cancel an in-flight drag on any route change, even
   * one that maps to the same tab name (e.g. /finance -> /assets/1).
   */
  routeKey?: Ref<string | null | undefined>
  /**
   * When true, watches body child mutations for open Vant overlays/popups
   * (teleported to body) and blocks drag/focus handling and scroll-minimize
   * while one is visible. Off by default so unit tests stay inert.
   */
  watchOverlays?: boolean
}

export interface LiquidTabListState {
  shellRef: Ref<HTMLElement | null>
  lensStyle: Ref<Record<string, string>>
  isLensVisible: Ref<boolean>
  isLensSettled: Ref<boolean>
  isLensRound: Ref<boolean>
  phase: Ref<LiquidTabbarPhase>
  isPressed: Ref<boolean>
  isCompact: Ref<boolean>
  setItemRef: (name: string, element: unknown) => void
}

interface Bounds { left: number; width: number }

export interface LiquidLensShape {
  /** Lens width override for the selected tab. */
  width: number
  /** Horizontal inset from the item's own left edge. */
  offsetX: number
  /** Optional absolute lens height; ordinary tabs keep the shared CSS box. */
  height?: number
  /** Optional absolute top override; ordinary tabs keep the shared CSS box. */
  top?: string
  /** Marks the selected lens as circular; only the hero AI tab uses this. */
  round?: boolean
}

export interface LiquidLensOptions {
  /** Overrides the measured item width for a selected tab (e.g. the hero AI entry). */
  getLensShape?: (name: string, item: HTMLElement, shell: HTMLElement) => LiquidLensShape | null
}

function getBounds(container: HTMLElement, item: HTMLElement): Bounds | null {
  const containerRect = container.getBoundingClientRect()
  const itemRect = item.getBoundingClientRect()
  if (!containerRect.width || !itemRect.width || !itemRect.height) return null
  // An absolutely positioned lens is laid out from the shell's padding edge
  // (inside its border), so the transform must use that as its origin. Items
  // start inside the padding, giving the first item a reliable 5px offset.
  const borderLeft = Number.parseFloat(getComputedStyle(container).borderLeftWidth) || 0
  const paddingBoxLeft = containerRect.left + borderLeft
  return {
    left: itemRect.left - paddingBoxLeft,
    width: itemRect.width,
  }
}

export function useLiquidTabbar(options: LiquidTabListOptions & LiquidLensOptions): LiquidTabListState {
  const shellRef = ref<HTMLElement | null>(null)
  const itemRefs = ref<Record<string, HTMLElement>>({})
  const lensStyle = ref<Record<string, string>>({})
  const isLensVisible = ref(false)
  // True once a real position has been measured; the lens only animates after this.
  const isLensSettled = ref(false)
  const isLensRound = ref(false)
  const phase = ref<LiquidTabbarPhase>('idle')
  const isPressed = ref(false)
  const isCompact = ref(false)
  let previewName: string | null = null
  let interaction: LiquidPointerInteraction | null = null
  let scrollMinimize: LiquidScrollMinimize | null = null
  let overlayOpen = false
  let resizeObserver: ResizeObserver | null = null
  let rafId: number | null = null
  let lastObserverRoot: HTMLElement | null = null
  let windowListenersAttached = false
  let overlayObserver: MutationObserver | null = null

  // Vant teleports overlays and popups to body. `display: none` marks a
  // closed one (van-popup mounts hidden); any other visible body-level match
  // means a modal owns input.
  function isOverlayOpen(node: Element): boolean {
    if (!node.matches('.van-overlay, .van-popup')) return false
    return getComputedStyle(node).display !== 'none'
  }

  function syncOverlays() {
    const open = Array.from(document.body.children).some(isOverlayOpen)
    if (open === overlayOpen) return
    overlayOpen = open
    if (open) {
      // Suppress drag/focus handling while a modal overlay owns input.
      interaction?.reset()
    }
    scrollMinimize?.setPaused(open)
  }

  function attachOverlayObserver() {
    if (!options.watchOverlays || overlayObserver) return
    if (typeof MutationObserver === 'undefined') return
    // Teleported overlays/popups are inserted and removed as body children, so
    // observing body childList (not attributes, not subtree) is enough and
    // page content updates (charts, 3D scenes) never reach this observer.
    overlayObserver = new MutationObserver(syncOverlays)
    overlayObserver.observe(document.body, { childList: true })
    syncOverlays()
  }

  function detachOverlayObserver() {
    overlayObserver?.disconnect()
    overlayObserver = null
  }

  let settleRafId: number | null = null

  function cancelFrame() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    if (settleRafId !== null) {
      cancelAnimationFrame(settleRafId)
      settleRafId = null
    }
  }

  function scheduleSettle() {
    if (settleRafId !== null) return
    settleRafId = requestAnimationFrame(() => {
      settleRafId = null
      if (isLensVisible.value) isLensSettled.value = true
    })
  }

  function resetLensStyle() {
    lensStyle.value = { transform: 'translateX(0)', width: '0px', height: '0px' }
  }

  function hideLens() {
    isLensVisible.value = false
    isLensSettled.value = false
    isLensRound.value = false
    resetLensStyle()
  }

  function placeLens(bounds: Bounds, shape: LiquidLensShape | null) {
    lensStyle.value = {
      transform: `translateX(${Math.max(0, bounds.left + (shape?.offsetX ?? 0))}px)`,
      width: shape ? `${shape.width}px` : `${bounds.width}px`,
      height: shape?.height === undefined ? '' : `${shape.height}px`,
      top: shape?.top ?? 'var(--liquid-nav-padding)',
    }
    isLensRound.value = shape?.round ?? false
    isLensVisible.value = true
    if (isLensSettled.value) return
    // The first placement jumps straight into place. Animation switches on
    // one frame later, so the browser never sees this as a transition from
    // width 0.
    scheduleSettle()
  }

  function updateLens() {
    const shell = shellRef.value
    const selected = previewName ?? options.activeName.value
    if (!shell || !selected || !options.visibleNames.value.includes(selected)) {
      hideLens()
      return
    }
    const item = itemRefs.value[selected]
    if (!item) {
      hideLens()
      return
    }
    // Measure against the shell's padding edge, the origin used by the
    // absolutely positioned lens. The nav lives inside that padding box.
    const bounds = getBounds(shell, item)
    if (!bounds) {
      hideLens()
      return
    }
    const shape = options.getLensShape?.(selected, item, shell) ?? null
    placeLens(bounds, shape)
  }

  function scheduleLens() {
    cancelFrame()
    rafId = requestAnimationFrame(() => {
      rafId = null
      updateLens()
    })
  }

  // A Vue template ref is an element, a component instance, or null.
  function toElement(value: unknown): HTMLElement | null {
    if (!value) return null
    if (value instanceof HTMLElement) return value
    const el = (value as { $el?: unknown }).$el
    return el instanceof HTMLElement ? el : null
  }

  // Vue calls template refs on every render. Only update when the element
  // actually changes, otherwise this watcher re-renders in a loop.
  function setItemRef(name: string, value: unknown) {
    const element = toElement(value)
    if (itemRefs.value[name] === element) return
    const next = { ...itemRefs.value }
    if (element) next[name] = element
    else delete next[name]
    itemRefs.value = next
  }

  function attachObserver() {
    if (typeof ResizeObserver === 'undefined') return
    if (!shellRef.value || shellRef.value === lastObserverRoot) return
    resizeObserver?.disconnect()
    lastObserverRoot = shellRef.value
    resizeObserver = new ResizeObserver(scheduleLens)
    resizeObserver.observe(shellRef.value)
    const nav = shellRef.value.querySelector<HTMLElement>('.van-tabbar')
    if (nav) resizeObserver.observe(nav)
    observeItems()
  }

  function observeItems() {
    const observer = resizeObserver
    if (!observer) return
    const nav = shellRef.value?.querySelector<HTMLElement>('.van-tabbar')
    if (nav) observer.observe(nav)
    for (const item of Object.values(itemRefs.value)) observer.observe(item)
  }

  function onViewportChange() {
    scheduleLens()
  }

  function attachWindowListeners() {
    if (windowListenersAttached) return
    window.addEventListener('resize', onViewportChange, { passive: true })
    window.addEventListener('orientationchange', onViewportChange, { passive: true })
    document.addEventListener('focusin', onFocusIn)
    windowListenersAttached = true
  }

  function detachWindowListeners() {
    if (!windowListenersAttached) return
    window.removeEventListener('resize', onViewportChange)
    window.removeEventListener('orientationchange', onViewportChange)
    document.removeEventListener('focusin', onFocusIn)
    windowListenersAttached = false
  }

  function prefersReducedMotion(): boolean {
    if (options.isReducedMotion) return options.isReducedMotion()
    return typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  }

  function visibleItems(): LiquidTabItem[] {
    const items: LiquidTabItem[] = []
    for (const name of options.visibleNames.value) {
      const element = itemRefs.value[name]
      if (element) items.push({ name, element })
    }
    return items
  }

  function findItem(target: EventTarget | null): LiquidTabItem | null {
    if (!(target instanceof Element)) return null
    const element = target.closest<HTMLElement>('.van-tabbar-item')
    if (!element) return null
    return visibleItems().find((item) => item.element === element) ?? null
  }

  function ensureInteraction(): LiquidPointerInteraction {
    if (interaction) return interaction
    interaction = createLiquidPointerInteraction({
      findItem,
      getItems: visibleItems,
      isInputBlocked: () => overlayOpen,
      onSelect: (name) => options.onSelect?.(name),
      onPreview: (name) => {
        if (previewName === name) return
        previewName = name
        scheduleLens()
      },
      onPhaseChange: (next) => {
        const previous = phase.value
        phase.value = next
        isPressed.value = next === 'pressed' || next === 'dragging'
        // Reaching the pressed phase means a touch landed on the tabbar:
        // restore immediately. The phase then keeps geometry stable for the
        // rest of the press/drag until pointer-up.
        if (next === 'pressed' && previous === 'idle') {
          scrollMinimize?.restore()
        }
      },
      isReducedMotion: prefersReducedMotion,
    })
    return interaction
  }

  function isTabbarTarget(target: EventTarget | null): boolean {
    return target instanceof Element
      && target.closest('.liquid-tabbar-shell') !== null
  }

  function attachScrollMinimize() {
    if (!options.allowScrollMinimize?.()) {
      detachScrollMinimize()
      return
    }
    const owner = options.getScrollOwner?.() ?? window
    if (!scrollMinimize) {
      scrollMinimize = createLiquidScrollMinimize({
        onCompactChange: (compact) => {
          isCompact.value = compact
        },
      })
    }
    scrollMinimize.setPaused(overlayOpen)
    scrollMinimize.attach({ owner })
  }

  function detachScrollMinimize() {
    scrollMinimize?.detach()
    scrollMinimize = null
    isCompact.value = false
  }

  /** Keyboard focus on a tab restores the compact bar immediately. */
  function onFocusIn(event: FocusEvent) {
    if (overlayOpen || !isTabbarTarget(event.target)) return
    // Pressed/dragging presses keep stable geometry until the gesture ends.
    if (phase.value === 'pressed' || phase.value === 'dragging') return
    scrollMinimize?.restore()
  }

  function cleanup() {
    cancelFrame()
    resizeObserver?.disconnect()
    resizeObserver = null
    lastObserverRoot = null
    detachWindowListeners()
    detachOverlayObserver()
    interaction?.detach()
    interaction = null
    previewName = null
    phase.value = 'idle'
    isPressed.value = false
    isLensSettled.value = false
    overlayOpen = false
    detachScrollMinimize()
  }

  function attachInteraction() {
    const shell = shellRef.value
    if (!shell) return
    const interactionImpl = ensureInteraction()
    interactionImpl.attach(shell)
  }

  function activate() {
    attachObserver()
    attachWindowListeners()
    attachInteraction()
    attachScrollMinimize()
    attachOverlayObserver()
    // Re-activation can change layout without resizing the observed nodes
    // (e.g. a cached page re-inserted), so always measure once more.
    scheduleLens()
  }

  watch(shellRef, () => {
    lastObserverRoot = null
    attachObserver()
    attachInteraction()
    scheduleLens()
  })
  watch(options.activeName, () => {
    // An external route change during a drag cancels the drag.
    interaction?.reset()
    attachScrollMinimize()
    scheduleLens()
  })
  if (options.routeKey) {
    // Any route change cancels a drag even when the tab name stays the same.
    watch(options.routeKey, () => {
      interaction?.reset()
      scheduleLens()
    })
  }
  watch(options.visibleNames, scheduleLens, { deep: true })
  watch(itemRefs, () => {
    observeItems()
    scheduleLens()
  })

  onMounted(activate)
  onActivated(activate)
  onDeactivated(cleanup)
  onBeforeUnmount(cleanup)

  return {
    shellRef,
    lensStyle,
    isLensVisible,
    isLensSettled,
    isLensRound,
    phase,
    isPressed,
    isCompact,
    setItemRef,
  }
}
