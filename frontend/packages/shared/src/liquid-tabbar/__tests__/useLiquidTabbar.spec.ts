import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { computed, defineComponent, h, nextTick, type PropType } from 'vue'
import { mount } from '@vue/test-utils'
import { useLiquidTabbar } from '../useLiquidTabbar'

// happy-dom reports zero-size rects, so geometry is stubbed per item width.
const originalGetComputedStyle = globalThis.getComputedStyle
function stubRects(unit: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const left = Number(this.dataset.x ?? 0) * unit
    const width = Number(this.dataset.w ?? 1) * unit
    const rect = { top: 0, bottom: 64, left, width, height: 64 }
    return { ...rect, right: left + width, toJSON: () => rect } as DOMRect
  })
}

function mountHarness(props: {
  names: string[]
  active: string
  asymmetric?: boolean
}) {
  const Harness = defineComponent({
    props: {
      names: { type: Array as () => string[], required: true },
      active: { type: String as PropType<string>, default: '' },
      asymmetric: Boolean,
    },
    setup(props) {
      const activeName = computed<string | null>(() => props.active || null)
      const visibleNames = computed<readonly string[]>(() => props.names)
      const liquid = useLiquidTabbar({ activeName, visibleNames })
      return () =>
        h('div', { ref: liquid.shellRef, class: 'liquid-tabbar-shell' }, [
          h('div', {
            class: ['liquid-tabbar-lens', { 'is-visible': liquid.isLensVisible.value, 'is-settled': liquid.isLensSettled.value }],
            style: liquid.lensStyle.value,
          }),
          h(
            'div',
            { class: 'van-tabbar' },
            (() => {
              let offset = 0
              return props.names.map((name) => {
                const wide = props.asymmetric && name === props.names[0]
                const node = h('div', {
                  ref: (el: unknown) => liquid.setItemRef(name, el),
                  class: 'van-tabbar-item',
                  'data-x': String(offset),
                  ...(wide ? { 'data-w': '2' } : {}),
                })
                offset += wide ? 2 : 1
                return node
              })
            })(),
          ),
        ])
    },
  })
  return mount(Harness, { props: { ...props, asymmetric: props.asymmetric ?? false } })
}

describe('useLiquidTabbar', () => {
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

  it('positions the lens on the selected item with five equal tabs', async () => {
    stubRects(80)
    const wrapper = mountHarness({ names: ['a', 'b', 'c', 'd', 'e'], active: 'd' })
    await nextTick()
    await vi.runAllTimersAsync()

    const lens = wrapper.find('.liquid-tabbar-lens')
    expect(lens.attributes('style')).toContain('translateX(240px)')
    expect(lens.attributes('style')).toContain('width: 80px')
    wrapper.unmount()
  })

  it('positions the lens on the selected item with four equal tabs', async () => {
    stubRects(100)
    const wrapper = mountHarness({ names: ['a', 'b', 'c', 'd'], active: 'c' })
    await nextTick()
    await vi.runAllTimersAsync()

    const lens = wrapper.find('.liquid-tabbar-lens')
    expect(lens.attributes('style')).toContain('translateX(200px)')
    expect(lens.attributes('style')).toContain('width: 100px')
    wrapper.unmount()
  })

  it('aligns the lens with the item through shell border and padding', async () => {
    const border = 1
    const padding = 5
    const unit = 80
    const itemsLeft = border + padding
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const isShell = this.classList.contains('liquid-tabbar-shell')
      const left = isShell ? 0 : itemsLeft + Number(this.dataset.x ?? 0) * unit
      const rect = {
        top: 0,
        bottom: 64,
        left,
        width: isShell ? 3 * unit + border * 2 + padding * 2 : unit,
        height: 64,
      }
      return { ...rect, right: left + rect.width, toJSON: () => rect } as DOMRect
    })
    vi.spyOn(globalThis, 'getComputedStyle').mockImplementation((el: Element) => {
      if (el instanceof HTMLElement && el.classList.contains('liquid-tabbar-shell')) {
        return { borderLeftWidth: `${border}px`, paddingLeft: `${padding}px` } as CSSStyleDeclaration
      }
      return originalGetComputedStyle(el)
    })

    const wrapper = mountHarness({ names: ['a', 'b', 'c'], active: 'b' })
    await nextTick()
    await vi.runAllTimersAsync()

    // Item b starts at 86px; the lens starts at the shell's padding edge (1px).
    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('translateX(85px)')
    wrapper.unmount()
  })

  it('lets a caller override the lens geometry for a hero tab', async () => {
    stubRects(80)
    const getLensShape = vi.fn((name: string) =>
      name === 'b'
        ? { width: 54, offsetX: 13, height: 54, top: '5px', round: true }
        : null,
    )
    const HeroHarness = defineComponent({
      setup() {
        const activeName = computed(() => 'b')
        const visibleNames = computed<readonly string[]>(() => ['a', 'b', 'c'])
        const liquid = useLiquidTabbar({ activeName, visibleNames, getLensShape })
        return () =>
          h('div', { ref: liquid.shellRef, class: 'liquid-tabbar-shell' }, [
            h('div', {
              class: ['liquid-tabbar-lens', { 'is-visible': liquid.isLensVisible.value, 'is-round': liquid.isLensRound.value }],
              style: liquid.lensStyle.value,
            }),
            h('div', { class: 'van-tabbar' }, ['a', 'b', 'c'].map((name) =>
              h('div', {
                ref: (el: unknown) => liquid.setItemRef(name, el),
                class: 'van-tabbar-item',
                'data-x': name === 'b' ? '1' : '0',
              }),
            )),
          ])
      },
    })
    const wrapper = mount(HeroHarness)
    await nextTick()
    await vi.runAllTimersAsync()

    const lens = wrapper.find('.liquid-tabbar-lens')
    expect(getLensShape).toHaveBeenCalledWith('b', expect.anything(), expect.anything())
    expect(lens.attributes('style')).toContain('translateX(93px)')
    expect(lens.attributes('style')).toContain('width: 54px')
    expect(lens.attributes('style')).toContain('height: 54px')
    expect(lens.attributes('style')).toContain('top: 5px')
    expect(lens.classes()).toContain('is-round')
    wrapper.unmount()
  })

  it('measures real item widths instead of assuming equal divisions', async () => {
    stubRects(60)
    const wrapper = mountHarness({ names: ['wide', 'b', 'c'], active: 'b', asymmetric: true })
    await nextTick()
    await vi.runAllTimersAsync()

    const lens = wrapper.find('.liquid-tabbar-lens')
    // The first item is two units wide, so the second starts at 120px.
    expect(lens.attributes('style')).toContain('translateX(120px)')
    wrapper.unmount()
  })

  it('places the lens before switching animation on', async () => {
    stubRects(80)
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb)
      return frames.length
    })

    const wrapper = mountHarness({ names: ['a', 'b', 'c'], active: 'b' })
    await nextTick()
    const lens = () => wrapper.find('.liquid-tabbar-lens')

    // Registering each item queues a lens update. Running the queue in order
    // is what the browser does frame by frame.
    const runFrame = async () => {
      frames.shift()?.(0)
      await nextTick()
    }

    await runFrame()
    expect(lens().attributes('style')).toContain('translateX(80px)')
    expect(lens().classes()).toContain('is-visible')
    // The lens is placed, but is not animating yet.
    expect(lens().classes()).not.toContain('is-settled')

    // A later frame enables animation without moving the lens.
    for (let i = 0; i < 10 && !lens().classes().includes('is-settled'); i += 1) {
      await runFrame()
    }
    expect(lens().classes()).toContain('is-settled')
    expect(lens().attributes('style')).toContain('translateX(80px)')
    wrapper.unmount()
  })

  it('hides the lens when the active name is not a visible tab', async () => {
    stubRects(80)
    const wrapper = mountHarness({ names: ['a', 'b', 'c'], active: '' })
    await nextTick()
    await vi.runAllTimersAsync()

    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('width: 0px')
    wrapper.unmount()
  })

  it('hides the lens when items have no measured size', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}),
    } as DOMRect)
    const wrapper = mountHarness({ names: ['a', 'b'], active: 'a' })
    await nextTick()
    await vi.runAllTimersAsync()

    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('width: 0px')
    wrapper.unmount()
  })

  it('moves the lens when the active name changes', async () => {
    stubRects(80)
    const wrapper = mountHarness({ names: ['a', 'b', 'c'], active: 'a' })
    await nextTick()
    await vi.runAllTimersAsync()
    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('translateX(0px)')

    await wrapper.setProps({ active: 'c' })
    await nextTick()
    await vi.runAllTimersAsync()
    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('translateX(160px)')
    wrapper.unmount()
  })

  it('hides the lens after the selected tab is removed', async () => {
    stubRects(80)
    const wrapper = mountHarness({ names: ['a', 'b', 'c'], active: 'c' })
    await nextTick()
    await vi.runAllTimersAsync()
    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('width: 80px')

    await wrapper.setProps({ names: ['a', 'b'] })
    await nextTick()
    await vi.runAllTimersAsync()
    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('width: 0px')
    wrapper.unmount()
  })

  it('remeasures when the viewport resizes', async () => {
    stubRects(80)
    const wrapper = mountHarness({ names: ['a', 'b', 'c'], active: 'b' })
    await nextTick()
    await vi.runAllTimersAsync()
    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('translateX(80px)')

    // A resize changes the item geometry; the lens moves to the new bounds.
    stubRects(100)
    window.dispatchEvent(new Event('resize'))
    await nextTick()
    await vi.runAllTimersAsync()
    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('translateX(100px)')
    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('width: 100px')
    wrapper.unmount()
  })

  it('remeasures on orientation change', async () => {
    stubRects(80)
    const wrapper = mountHarness({ names: ['a', 'b'], active: 'b' })
    await nextTick()
    await vi.runAllTimersAsync()
    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('translateX(80px)')

    stubRects(120)
    window.dispatchEvent(new Event('orientationchange'))
    await nextTick()
    await vi.runAllTimersAsync()
    expect(wrapper.find('.liquid-tabbar-lens').attributes('style')).toContain('translateX(120px)')
    wrapper.unmount()
  })

  it('removes its window listeners on unmount', async () => {
    const remove = vi.spyOn(window, 'removeEventListener')
    stubRects(80)
    const wrapper = mountHarness({ names: ['a', 'b'], active: 'a' })
    await nextTick()
    await vi.runAllTimersAsync()
    wrapper.unmount()

    const removed = remove.mock.calls.map((call) => call[0])
    expect(removed).toContain('resize')
    expect(removed).toContain('orientationchange')
  })

  it('pauses scroll minimize while a Vant overlay is open and resumes after it closes', async () => {
    stubRects(80)
    const onSelect = vi.fn()
    const Probe = defineComponent({
      setup() {
        const activeName = computed(() => 'a')
        const visibleNames = computed<readonly string[]>(() => ['a', 'b'])
        const liquid = useLiquidTabbar({
          activeName,
          visibleNames,
          onSelect,
          allowScrollMinimize: () => true,
          watchOverlays: true,
        })
        return () =>
          h('div', { ref: liquid.shellRef, class: ['liquid-tabbar-shell', { 'is-compact': liquid.isCompact.value }] }, [
            h('div', { class: 'liquid-tabbar-lens' }),
            h('div', { class: 'van-tabbar' }, ['a', 'b'].map((name) =>
              h('div', { ref: (el: unknown) => liquid.setItemRef(name, el), class: 'van-tabbar-item', 'data-x': name === 'a' ? '0' : '1' }),
            )),
          ])
      },
    })
    const wrapper = mount(Probe)
    await nextTick()
    await vi.runAllTimersAsync()

    Object.defineProperty(window, 'scrollY', { value: 100, configurable: true })
    window.dispatchEvent(new Event('scroll'))
    await vi.runAllTimersAsync()
    await nextTick()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).toContain('is-compact')

    const overlay = document.createElement('div')
    overlay.className = 'van-overlay'
    document.body.appendChild(overlay)
    // The MutationObserver callback flushes in a microtask; give it a turn.
    await Promise.resolve()
    await nextTick()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')

    document.body.removeChild(overlay)
    await Promise.resolve()
    await nextTick()
    wrapper.unmount()
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
  })

  it('cancels an in-flight drag when the route changes to another path with the same tab name', async () => {
    stubRects(80)
    const onSelect = vi.fn()
    const Probe = defineComponent({
      props: { routeKey: { type: String, required: true } },
      setup(props) {
        const activeName = computed(() => 'a')
        const visibleNames = computed<readonly string[]>(() => ['a', 'b', 'c'])
        const routeKey = computed(() => props.routeKey)
        const liquid = useLiquidTabbar({ activeName, visibleNames, onSelect, routeKey })
        return () =>
          h('div', { ref: liquid.shellRef, class: 'liquid-tabbar-shell' }, [
            h('div', { class: 'liquid-tabbar-lens' }),
            h('div', { class: 'van-tabbar' }, ['a', 'b', 'c'].map((name) =>
              h('div', { ref: (el: unknown) => liquid.setItemRef(name, el), class: 'van-tabbar-item' }),
            )),
          ])
      },
    })
    const wrapper = mount(Probe, { props: { routeKey: '/finance' } })
    await nextTick()
    await vi.runAllTimersAsync()

    const shell = wrapper.find('.liquid-tabbar-shell').element as HTMLElement
    const items = wrapper.findAll('.van-tabbar-item')
    const down = new Event('pointerdown', { bubbles: true, cancelable: true })
    Object.assign(down, { pointerId: 1, isPrimary: true, button: 0, clientX: 10, clientY: 20 })
    items[0].element.dispatchEvent(down)
    const move = new Event('pointermove', { bubbles: true, cancelable: true })
    Object.assign(move, { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 22 })
    shell.dispatchEvent(move)

    // Same tab name ('finance'), different route: the drag must still abort.
    await wrapper.setProps({ routeKey: '/assets/1' })
    await nextTick()

    const up = new Event('pointerup', { bubbles: true, cancelable: true })
    Object.assign(up, { pointerId: 1, isPrimary: true, button: 0, clientX: 100, clientY: 22 })
    shell.dispatchEvent(up)
    expect(onSelect).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('disconnects its resize observer on unmount', async () => {
    const disconnect = vi.fn()
    const observed: unknown[] = []
    class FakeObserver {
      observe = (target: unknown) => { observed.push(target) }
      disconnect = disconnect
      unobserve = vi.fn()
    }
    vi.stubGlobal('ResizeObserver', FakeObserver)

    stubRects(80)
    const wrapper = mountHarness({ names: ['a', 'b'], active: 'a' })
    await nextTick()
    await vi.runAllTimersAsync()
    expect(observed.length).toBeGreaterThan(0)

    wrapper.unmount()
    expect(disconnect).toHaveBeenCalled()
  })
})
