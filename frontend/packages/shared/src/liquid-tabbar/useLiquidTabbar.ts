import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch, type Ref } from 'vue'
import { createLiquidPointerInteraction, type LiquidPointerInteraction, type LiquidTabbarPhase } from './interaction'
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
   * Optional overlay predicate. When supplied, the tabbar watches for open
   * Vant overlays/popups (teleported to body) and pauses scroll-minimize and
   * drag while one is visible. Defaults to off so existing tests stay inert.
   */
  watchOverlays?: boolean
}

export interface LiquidTabListState {
  shellRef: Ref<HTMLElement | null>
  lensStyle: Ref<Record<string, string>>
  isLensVisible: Ref<boolean>
  isLensSettled: Ref<boolean>
  phase: Ref<LiquidTabbarPhase>
  isPressed: Ref<boolean>
  isCompact: Ref<boolean>
  setOverlayOpen: (open: boolean) => void
  setItemRef: (name: string, element: unknown) => void
}

interface Bounds { left: number; width: number }

function getBounds(container: HTMLElement, item: HTMLElement): Bounds | null {
  const containerRect = container.getBoundingClientRect()
  const itemRect = item.getBoundingClientRect()
  if (!containerRect.width || !itemRect.width || !itemRect.height) return null
  return {
    left: itemRect.left - containerRect.left,
    width: itemRect.width,
  }
}

export function useLiquidTabbar(options: LiquidTabListOptions): LiquidTabListState {
  const shellRef = ref<HTMLElement | null>(null)
  const itemRefs = ref<Record<string, HTMLElement>>({})
  const lensStyle = ref<Record<string, string>>({})
  const isLensVisible = ref(false)
  // True once a real position has been measured; the lens only animates after this.
  const isLensSettled = ref(false)
  const phase = ref<LiquidTabbarPhase>('idle')
  const isPressed = ref(false)
  const isCompact = ref(false)
  let previewName: string | null = null
  let interaction: LiquidPointerInteraction | null = null
  let scrollMinimize: LiquidScrollMinimize | null = null
  let overlayOpen = 0
  let resizeObserver: ResizeObserver | null = null
  let rafId: number | null = null
  let lastObserverRoot: HTMLElement | null = null
  let windowListenersAttached = false
  let overlayObserver: MutationObserver | null = null

  function countOpenOverlays(): number {
    if (typeof document === 'undefined') return 0
    return document.body.querySelectorAll('.van-overlay:not([style*="display: none"]), .van-popup:not([style*="display: none"])').length
  }

  function syncOverlays() {
    // setOverlayOpen is a counter; keep it in step with the live DOM count.
    const open = countOpenOverlays() > 0
    if (open && overlayOpen === 0) setOverlayOpen(true)
    else if (!open && overlayOpen > 0) setOverlayOpen(false)
  }

  function attachOverlayObserver() {
    if (!options.watchOverlays || overlayObserver) return
    if (typeof MutationObserver === 'undefined') return
    overlayObserver = new MutationObserver(syncOverlays)
    overlayObserver.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] })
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

  function hideLens() {
    isLensVisible.value = false
    isLensSettled.value = false
    lensStyle.value = { transform: 'translateX(0)', width: '0px' }
  }

  function placeLens(bounds: Bounds, padding: number) {
    lensStyle.value = {
      transform: `translateX(${Math.max(0, bounds.left - padding)}px)`,
      width: `${bounds.width}px`,
    }
    isLensVisible.value = true
    if (isLensSettled.value) return
    // The first placement jumps straight into place. Animation switches on
    // one frame later, so the browser never sees this placement as a transition
    // from width 0. The frame is tracked so cleanup can cancel it.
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
    const nav = shell.querySelector<HTMLElement>('.van-tabbar') ?? shell
    const bounds = getBounds(nav, item)
    if (!bounds) {
      hideLens()
      return
    }
    const padding = Number.parseFloat(getComputedStyle(shell).paddingLeft) || 0
    placeLens(bounds, padding)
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

  function visibleItems(): Array<{ name: string; element: HTMLElement }> {
    const items: Array<{ name: string; element: HTMLElement }> = []
    for (const name of options.visibleNames.value) {
      const element = itemRefs.value[name]
      if (element) items.push({ name, element })
    }
    return items
  }

  function ensureInteraction(): LiquidPointerInteraction {
    if (interaction) return interaction
    interaction = createLiquidPointerInteraction({
      getActiveName: () => options.activeName.value,
      getItems: visibleItems,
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
        // A tap release (no drag) restores the bar; a drag keeps geometry
        // stable until pointer-up.
        if (previous === 'pressed' && next === 'idle') {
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
    scrollMinimize.setPaused(overlayOpen > 0)
    scrollMinimize.attach({ owner, isTabbarTarget })
  }

  function detachScrollMinimize() {
    scrollMinimize?.detach()
    scrollMinimize = null
    isCompact.value = false
  }

  /** Called by the tabbar when a modal/popup/overlay opens or closes. */
  function setOverlayOpen(open: boolean) {
    overlayOpen = Math.max(0, overlayOpen + (open ? 1 : -1))
    if (overlayOpen > 0) interaction?.reset()
    scrollMinimize?.setPaused(overlayOpen > 0)
  }

  /** Keyboard focus on a tab restores the compact bar immediately. */
  function onFocusIn(event: FocusEvent) {
    if (!isTabbarTarget(event.target)) return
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
    overlayOpen = 0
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
    phase,
    isPressed,
    isCompact,
    setOverlayOpen,
    setItemRef,
  }
}
