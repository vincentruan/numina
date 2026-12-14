import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch, type Ref } from 'vue'

export interface LiquidTabListOptions {
  /** The selected tab, derived from the route by the calling component. */
  activeName: Ref<string | null | undefined>
  /** The tabs currently rendered; the lens hides when the selection is not among them. */
  visibleNames: Ref<readonly string[]>
}

export interface LiquidTabListState {
  shellRef: Ref<HTMLElement | null>
  lensStyle: Ref<Record<string, string>>
  isLensVisible: Ref<boolean>
  isLensSettled: Ref<boolean>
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
  let resizeObserver: ResizeObserver | null = null
  let rafId: number | null = null
  let lastObserverRoot: HTMLElement | null = null
  let windowListenersAttached = false

  function cancelFrame() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId)
      rafId = null
    }
  }

  function hideLens() {
    isLensVisible.value = false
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
    // from width 0.
    requestAnimationFrame(() => {
      if (isLensVisible.value) isLensSettled.value = true
    })
  }

  function updateLens() {
    const shell = shellRef.value
    const selected = options.activeName.value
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
    windowListenersAttached = true
  }

  function detachWindowListeners() {
    if (!windowListenersAttached) return
    window.removeEventListener('resize', onViewportChange)
    window.removeEventListener('orientationchange', onViewportChange)
    windowListenersAttached = false
  }

  function cleanup() {
    cancelFrame()
    resizeObserver?.disconnect()
    resizeObserver = null
    lastObserverRoot = null
    detachWindowListeners()
  }

  function activate() {
    attachObserver()
    attachWindowListeners()
    // Re-activation can change layout without resizing the observed nodes
    // (e.g. a cached page re-inserted), so always measure once more.
    scheduleLens()
  }

  watch(shellRef, () => {
    lastObserverRoot = null
    attachObserver()
    scheduleLens()
  })
  watch([options.activeName, options.visibleNames], scheduleLens, { deep: true })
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
    setItemRef,
  }
}
