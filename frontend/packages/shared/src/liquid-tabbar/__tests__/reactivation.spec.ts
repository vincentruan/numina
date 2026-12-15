import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h, KeepAlive, nextTick, ref, type PropType } from 'vue'
import { mount } from '@vue/test-utils'
import { useLiquidTabbar } from '../useLiquidTabbar'

function stubRects(unit: number) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const container = this.closest('.liquid-tabbar-shell')
    if (this.classList.contains('van-tabbar-item') && container) {
      const index = Array.from(container.querySelectorAll<HTMLElement>('.van-tabbar-item')).indexOf(this)
      const left = index * unit
      return { left, width: unit, height: 52, top: 0, right: left + unit, bottom: 52, toJSON: () => ({}) } as DOMRect
    }
    if (container === this) {
      return { left: 0, width: 400, height: 64, top: 0, right: 400, bottom: 64, toJSON: () => ({}) } as DOMRect
    }
    if (this.classList.contains('van-tabbar') && container) {
      return { left: 0, width: 400, height: 54, top: 0, right: 400, bottom: 54, toJSON: () => ({}) } as DOMRect
    }
    return { left: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, toJSON: () => ({}) } as DOMRect
  })
}

const TabbarProbe = defineComponent({
  props: {
    names: { type: Array as PropType<string[]>, required: true },
    active: { type: String, default: 'a' },
  },
  setup(props) {
    const activeName = ref<string | null>(props.active)
    const visibleNames = ref<readonly string[]>(props.names)
    const liquid = useLiquidTabbar({ activeName, visibleNames })
    return () =>
      h('div', { ref: liquid.shellRef, class: 'liquid-tabbar-shell' }, [
        h('div', {
          class: [
            'liquid-tabbar-lens',
            { 'is-visible': liquid.isLensVisible.value, 'is-settled': liquid.isLensSettled.value },
          ],
          style: liquid.lensStyle.value,
        }),
        h(
          'div',
          { class: 'van-tabbar' },
          props.names.map((name) =>
            h('div', {
              ref: (el: unknown) => liquid.setItemRef(name, el),
              class: 'van-tabbar-item',
            }),
          ),
        ),
      ])
  },
})

const OtherProbe = defineComponent({
  name: 'OtherProbe',
  render() {
    return h('div', { class: 'other-page' }, 'other')
  },
})

describe('useLiquidTabbar reactivation', () => {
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

  it('remeasures the lens when a cached tabbar is activated again', async () => {
    stubRects(80)
    const showTabbar = ref(true)
    const Host = defineComponent({
      setup() {
        return () =>
          h('div', [
            h(KeepAlive, null, {
              default: () =>
                showTabbar.value
                  ? h(TabbarProbe, { names: ['a', 'b', 'c'], active: 'b' })
                  : h(OtherProbe),
            }),
          ])
      },
    })

    const wrapper = mount(Host)
    await nextTick()
    await vi.runAllTimersAsync()
    const lens = () => wrapper.find('.liquid-tabbar-lens')
    expect(lens().attributes('style')).toContain('translateX(80px)')

    // Deactivate the tabbar by switching to another cached view.
    const removeWindow = vi.spyOn(window, 'removeEventListener')
    const removeDocument = vi.spyOn(document, 'removeEventListener')
    showTabbar.value = false
    await nextTick()
    await vi.runAllTimersAsync()

    // Deactivation releases the window/document listeners it registered...
    const removedWindow = removeWindow.mock.calls.map((c) => c[0])
    const removedDocument = removeDocument.mock.calls.map((c) => c[0])
    expect(removedWindow).toEqual(expect.arrayContaining(['resize', 'orientationchange', 'pointerup', 'pointercancel', 'pointerdown']))
    expect(removedDocument).toContain('focusin')

    // ...and viewport changes while deactivated schedule no measurement.
    const frames = vi.getTimerCount()
    window.dispatchEvent(new Event('resize'))
    window.dispatchEvent(new Event('orientationchange'))
    expect(vi.getTimerCount()).toBe(frames)
    const docListeners = vi.spyOn(document, 'addEventListener')

    // Geometry changes while the tabbar is deactivated.
    stubRects(100)
    showTabbar.value = true
    await nextTick()
    await vi.runAllTimersAsync()
    expect(docListeners.mock.calls.map((c) => c[0])).toContain('focusin')

    // Re-activation must remeasure: b is now at 100px, not the stale 80px.
    expect(lens().attributes('style')).toContain('translateX(100px)')
    expect(lens().attributes('style')).toContain('width: 100px')

    // Unmount releases every resource again: no live window listeners or rAF remain.
    const removeWindowFinal = vi.spyOn(window, 'removeEventListener')
    wrapper.unmount()
    const finalRemoved = removeWindowFinal.mock.calls.map((c) => c[0])
    expect(finalRemoved).toEqual(expect.arrayContaining(['resize', 'orientationchange', 'pointerup', 'pointercancel', 'pointerdown']))
    expect(vi.getTimerCount()).toBe(0)
  })
})
