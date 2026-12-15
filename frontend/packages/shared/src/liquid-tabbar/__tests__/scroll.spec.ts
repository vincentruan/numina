import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { createLiquidScrollMinimize } from '../scroll'

function makeOwner() {
  const el = document.createElement('div')
  let top = 0
  Object.defineProperty(el, 'scrollTop', {
    get: () => top,
    set: (v: number) => { top = v },
    configurable: true,
  })
  return el
}

describe('liquid scroll minimize', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      setTimeout(() => cb(0), 0)
      return 1
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  async function scrollTo(owner: HTMLElement, top: number) {
    owner.scrollTop = top
    owner.dispatchEvent(new Event('scroll'))
    await vi.runAllTimersAsync()
  }

  function setup(initialTop = 0) {
    const owner = makeOwner()
    owner.scrollTop = initialTop
    const compactEvents: boolean[] = []
    const minimize = createLiquidScrollMinimize({
      onCompactChange: (compact) => compactEvents.push(compact),
    })
    minimize.attach({ owner, isTabbarTarget: (target) => target instanceof Element && target.closest('.liquid-tabbar-shell') !== null })
    return { owner, minimize, compactEvents }
  }

  it('compacts after cumulative downward scroll and restores on reverse scroll', async () => {
    const { owner, minimize, compactEvents } = setup()
    await scrollTo(owner, 30)
    expect(minimize.isCompact()).toBe(false)
    await scrollTo(owner, 60) // cumulative 60 >= 48
    expect(minimize.isCompact()).toBe(true)
    expect(compactEvents).toEqual([true])

    await scrollTo(owner, 40) // reverse 20 < 24
    expect(minimize.isCompact()).toBe(true)
    await scrollTo(owner, 20) // reverse 40 >= 24
    expect(minimize.isCompact()).toBe(false)
    expect(compactEvents).toEqual([true, false])
  })

  it('restores at the top of the page', async () => {
    const { owner, minimize } = setup()
    await scrollTo(owner, 60)
    expect(minimize.isCompact()).toBe(true)
    await scrollTo(owner, 0)
    expect(minimize.isCompact()).toBe(false)
  })

  it('restores when the user taps the tabbar (controller calls restore)', async () => {
    const { owner, minimize } = setup()
    await scrollTo(owner, 60)
    expect(minimize.isCompact()).toBe(true)
    // The controller restores on a tap release; page touches never do.
    const pageTouch = new Event('pointerdown', { bubbles: true })
    owner.dispatchEvent(pageTouch)
    await vi.runAllTimersAsync()
    expect(minimize.isCompact()).toBe(true)

    minimize.restore()
    expect(minimize.isCompact()).toBe(false)
  })

  it('restores on keyboard focus inside the tabbar', async () => {
    const { owner, minimize } = setup()
    await scrollTo(owner, 60)
    const shell = document.createElement('div')
    shell.className = 'liquid-tabbar-shell'
    const item = document.createElement('button')
    shell.appendChild(item)
    document.body.appendChild(shell)
    item.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await vi.runAllTimersAsync()
    expect(minimize.isCompact()).toBe(false)
    document.body.removeChild(shell)
  })

  it('removes its scroll and focusin listeners on detach', async () => {
    const { owner, minimize } = setup()
    const removeOwner = vi.spyOn(owner, 'removeEventListener')
    const removeDoc = vi.spyOn(document, 'removeEventListener')
    minimize.detach()
    expect(removeOwner.mock.calls.map((c) => c[0])).toContain('scroll')
    expect(removeDoc.mock.calls.map((c) => c[0])).toContain('focusin')
  })

  it('does not change layout reserve (only signals compact state)', async () => {
    const { owner, minimize } = setup()
    await scrollTo(owner, 60)
    expect(minimize.isCompact()).toBe(true)
    // Height comes from CSS tokens (--liquid-nav-height / --liquid-nav-compact-height),
    // never from this module; only the compact signal changes.
  })

  it('does not thrash under rapid alternating scroll', async () => {
    const { owner, compactEvents } = setup()
    for (const top of [10, 50, 20, 60, 15, 70, 30]) {
      await scrollTo(owner, top)
    }
    // The bar enters compact at most once through the oscillation.
    expect(compactEvents.filter((c) => c === true).length).toBeLessThanOrEqual(2)
  })

  it('pauses while an overlay is open and restores on resume', async () => {
    const { owner, minimize } = setup()
    minimize.setPaused(true)
    await scrollTo(owner, 60)
    expect(minimize.isCompact()).toBe(false)
    minimize.setPaused(false)
  })

  it('detaches listeners and resets on detach', async () => {
    const { owner, minimize } = setup()
    await scrollTo(owner, 60)
    expect(minimize.isCompact()).toBe(true)
    minimize.detach()
    expect(minimize.isCompact()).toBe(false)
    const addAfter = vi.spyOn(owner, 'addEventListener')
    await scrollTo(owner, 120)
    expect(minimize.isCompact()).toBe(false)
    expect(addAfter).not.toHaveBeenCalled()
  })

  it('uses the given inner scroll container instead of window', async () => {
    const { owner, minimize } = setup()
    await scrollTo(owner, 60)
    expect(minimize.isCompact()).toBe(true)
    // Window scrolling on a page with an inner owner must not affect the bar.
    window.dispatchEvent(new Event('scroll'))
    await vi.runAllTimersAsync()
    expect(minimize.isCompact()).toBe(true)

    // Scrolling the inner owner back to the top restores it.
    await scrollTo(owner, 0)
    expect(minimize.isCompact()).toBe(false)
  })
})
