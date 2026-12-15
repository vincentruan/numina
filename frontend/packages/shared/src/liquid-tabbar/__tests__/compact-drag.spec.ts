import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h, nextTick, ref, type PropType } from 'vue'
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

const Probe = defineComponent({
  props: {
    names: { type: Array as PropType<string[]>, required: true },
    onSelect: { type: Function as PropType<(name: string) => void>, required: true },
  },
  setup(props) {
    const activeName = ref<string | null>('a')
    const visibleNames = ref<readonly string[]>(props.names)
    const liquid = useLiquidTabbar({
      activeName,
      visibleNames,
      onSelect: (name) => props.onSelect(name),
      allowScrollMinimize: () => true,
    })
    return () =>
      h('div', { ref: liquid.shellRef, class: ['liquid-tabbar-shell', { 'is-compact': liquid.isCompact.value }] }, [
        h('div', { class: 'liquid-tabbar-lens', style: liquid.lensStyle.value }),
        h('div', { class: 'van-tabbar' }, props.names.map((name) =>
          h('div', { ref: (el: unknown) => liquid.setItemRef(name, el), class: 'van-tabbar-item', 'data-name': name }),
        )),
      ])
  },
})

function pointer(type: string, x: number, y = 20) {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(e, { pointerId: 1, isPrimary: true, button: 0, clientX: x, clientY: y })
  return e
}

describe('compact bar and pointer gestures', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { setTimeout(() => cb(0), 0); return 1 })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
    scrollTop = 0
    Object.defineProperty(window, 'scrollY', { get: () => scrollTop, configurable: true })
  })
  afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  let scrollTop = 0

  async function compactTheBar(wrapper: ReturnType<typeof mount>) {
    scrollTop = 100
    window.dispatchEvent(new Event('scroll'))
    await vi.runAllTimersAsync()
    await nextTick()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).toContain('is-compact')
  }

  it('keeps stable geometry during a drag begun while compact', async () => {
    stubRects(80)
    const onSelect = vi.fn()
    const wrapper = mount(Probe, { attachTo: document.body, props: { names: ['a', 'b', 'c'], onSelect } })
    await nextTick()
    await vi.runAllTimersAsync()
    await compactTheBar(wrapper)

    const shell = wrapper.find('.liquid-tabbar-shell').element as HTMLElement
    const item = wrapper.findAll('.van-tabbar-item')[0].element
    item.dispatchEvent(pointer('pointerdown', 10))
    // The press (not the release) restores the bar.
    await nextTick()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')
    // The drag keeps expanded geometry; a scroll event does not re-compact mid-gesture.
    shell.dispatchEvent(pointer('pointermove', 170))
    await vi.runAllTimersAsync()
    await nextTick()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')
    shell.dispatchEvent(pointer('pointerup', 170))
    await nextTick()
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')
    wrapper.unmount()
    scrollTop = 0
  })

  it('restores as soon as a touch lands on the tabbar, not on page content', async () => {
    stubRects(80)
    const wrapper = mount(Probe, { attachTo: document.body, props: { names: ['a', 'b', 'c'], onSelect: vi.fn() } })
    await nextTick()
    await vi.runAllTimersAsync()
    await compactTheBar(wrapper)

    // A touch on page content does not restore.
    document.body.dispatchEvent(pointer('pointerdown', 10, 300))
    await nextTick()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).toContain('is-compact')

    // A press on the tabbar restores immediately, before the finger lifts.
    const item = wrapper.findAll('.van-tabbar-item')[1].element
    item.dispatchEvent(pointer('pointerdown', 90))
    await nextTick()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')
    wrapper.unmount()
    scrollTop = 0
  })

  it('restores on keyboard focus inside the tabbar', async () => {
    stubRects(80)
    const wrapper = mount(Probe, { attachTo: document.body, props: { names: ['a', 'b', 'c'], onSelect: vi.fn() } })
    await nextTick()
    await vi.runAllTimersAsync()
    await compactTheBar(wrapper)

    const item = wrapper.findAll('.van-tabbar-item')[0].element as HTMLElement
    item.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await nextTick()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')
    wrapper.unmount()
    scrollTop = 0
  })

  it('keeps stable geometry during a drag begun while compact', async () => {
    stubRects(80)
    const onSelect = vi.fn()
    const wrapper = mount(Probe, { attachTo: document.body, props: { names: ['a', 'b', 'c'], onSelect } })
    await nextTick()
    await vi.runAllTimersAsync()
    await compactTheBar(wrapper)

    const shell = wrapper.find('.liquid-tabbar-shell').element as HTMLElement
    const item = wrapper.findAll('.van-tabbar-item')[0].element
    item.dispatchEvent(pointer('pointerdown', 10))
    // The press (not the release) restores the bar.
    await nextTick()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')
    // The drag keeps expanded geometry; a scroll event does not re-compact mid-gesture.
    shell.dispatchEvent(pointer('pointermove', 170))
    await vi.runAllTimersAsync()
    await nextTick()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')
    shell.dispatchEvent(pointer('pointerup', 170))
    await nextTick()
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')
    wrapper.unmount()
    scrollTop = 0
  })

  it('an overlay open pauses scroll minimize and blocks tabbar drags', async () => {
    stubRects(80)
    const onSelect = vi.fn()
    const OverlayProbe = defineComponent({
      props: { onSelect: { type: Function as PropType<(name: string) => void>, required: true } },
      setup(props) {
        const activeName = ref<string | null>('a')
        const visibleNames = ref<readonly string[]>(['a', 'b', 'c'])
        const liquid = useLiquidTabbar({
          activeName,
          visibleNames,
          onSelect: (name) => props.onSelect(name),
          allowScrollMinimize: () => true,
          watchOverlays: true,
        })
        return () =>
          h('div', { ref: liquid.shellRef, class: ['liquid-tabbar-shell', { 'is-compact': liquid.isCompact.value }] }, [
            h('div', { class: 'van-tabbar' }, ['a', 'b', 'c'].map((name) =>
              h('div', { ref: (el: unknown) => liquid.setItemRef(name, el), class: 'van-tabbar-item' }),
            )),
          ])
      },
    })
    const wrapper = mount(OverlayProbe, { attachTo: document.body, props: { onSelect } })
    await nextTick()
    await vi.runAllTimersAsync()
    await compactTheBar(wrapper)

    // A teleported overlay appears as a body child.
    const overlay = document.createElement('div')
    overlay.className = 'van-overlay'
    document.body.appendChild(overlay)
    await nextTick()
    await Promise.resolve()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')

    const shell = wrapper.find('.liquid-tabbar-shell').element as HTMLElement
    const item = wrapper.findAll('.van-tabbar-item')[0].element
    item.dispatchEvent(pointer('pointerdown', 10))
    shell.dispatchEvent(pointer('pointermove', 170))
    shell.dispatchEvent(pointer('pointerup', 170))
    await nextTick()
    expect(onSelect).not.toHaveBeenCalled()

    overlay.remove()
    await Promise.resolve()
    await nextTick()
    await vi.runAllTimersAsync()
    expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')
    wrapper.unmount()
    scrollTop = 0
  })
})
