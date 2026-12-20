import { mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

const pushMock = vi.fn(() => Promise.resolve())
const replaceMock = vi.fn(() => Promise.resolve())
// A reactive route, as vue-router provides; the real component reads route.path.
const routeState = reactive({
  path: '/',
  fullPath: '/',
})
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  useRoute: () => routeState,
}))

import ChildTabBar from '../ChildTabBar.vue'

const stubs = {
  'van-tabbar': {
    name: 'VanTabbar',
    props: ['modelValue', 'fixed', 'border', 'placeholder', 'safeAreaInsetBottom'],
    emits: ['change'],
    template: '<div class="van-tabbar"><slot /></div>',
  },
  'van-tabbar-item': {
    name: 'VanTabbarItem',
    props: ['name'],
    template: '<div class="van-tabbar-item" :data-name="name"><slot name="icon" /><slot /></div>',
  },
  'van-icon': { template: '<i class="van-icon" />' },
}

describe('ChildTabBar', () => {
  beforeEach(() => {
    routeState.path = '/'
    pushMock.mockReset()
    replaceMock.mockReset()
  })

  it('renders the five child tabs in route order', () => {
    const wrapper = mount(ChildTabBar, { global: { stubs } })
    const names = wrapper.findAll('.van-tabbar-item').map((n) => n.attributes('data-name'))
    expect(names).toEqual(['home', 'wishes', 'tasks', 'treasures', 'ledger'])
  })

  it('renders Vant as a static, borderless row inside the floating shell', () => {
    const wrapper = mount(ChildTabBar, { global: { stubs } })
    const tabbar = wrapper.findComponent({ name: 'VanTabbar' })
    expect(tabbar.props('fixed')).toBe(false)
    expect(tabbar.props('border')).toBe(false)
    expect(tabbar.props('placeholder')).toBe(false)
    expect(tabbar.props('safeAreaInsetBottom')).toBe(false)
    expect(wrapper.find('.liquid-tabbar-shell').exists()).toBe(true)
  })

  it.each([
    ['/', 'home'],
    ['/wishes', 'wishes'],
    ['/tasks', 'tasks'],
    ['/treasures', 'treasures'],
    ['/ledger', 'ledger'],
    ['/learning', 'home'],
  ])('derives the selected tab from route %s', (path, expected) => {
    routeState.path = path
    const wrapper = mount(ChildTabBar, { global: { stubs } })
    expect(wrapper.findComponent({ name: 'VanTabbar' }).props('modelValue')).toBe(expected)
  })

  it('follows the route when it changes instead of a local selection', async () => {
    const wrapper = mount(ChildTabBar, { global: { stubs } })
    routeState.path = '/tasks'
    await wrapper.vm.$nextTick()
    expect(wrapper.findComponent({ name: 'VanTabbar' }).props('modelValue')).toBe('tasks')
  })

  it('navigates to the tab route on change', async () => {
    const wrapper = mount(ChildTabBar, { global: { stubs } })
    await wrapper.findComponent({ name: 'VanTabbar' }).vm.$emit('change', 'ledger')
    expect(pushMock).toHaveBeenCalledWith('/ledger')
    expect(replaceMock).not.toHaveBeenCalled()
  })

  it('replaces instead of pushing when the tab route is already active', async () => {
    routeState.path = '/tasks'
    const wrapper = mount(ChildTabBar, { global: { stubs } })
    await wrapper.findComponent({ name: 'VanTabbar' }).vm.$emit('change', 'tasks')
    expect(replaceMock).toHaveBeenCalledWith('/tasks')
    expect(pushMock).not.toHaveBeenCalled()
  })

  it('applies no scale animation to the selected item', () => {
    // Assert against the real SFC source and the shared stylesheet, not the
    // compiled component JS (which never carries the CSS rule).
    const vueSource = readFileSync(resolve(__dirname, '../ChildTabBar.vue'), 'utf8')
    const sharedCss = readFileSync(resolve(__dirname, '../../../../../packages/shared/src/liquid-tabbar/liquid-tabbar.css'), 'utf8')
    expect(vueSource).not.toContain('scale(1.1)')
    expect(vueSource).not.toContain('tab-bounce')
    expect(sharedCss).not.toContain('scale(1.1)')
  })
  describe('route-derived lens', () => {
    beforeEach(() => {
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        Promise.resolve().then(() => cb(0))
        return 1
      })
      vi.stubGlobal('cancelAnimationFrame', () => {})
    })

    afterEach(() => {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    function stubItemRects() {
      return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        const shell = this.closest('.liquid-tabbar-shell')
        if (this.classList.contains('van-tabbar-item') && shell) {
          const index = [...shell.querySelectorAll('.van-tabbar-item')].indexOf(this)
          const left = 5 + index * 72
          return { x: left, left, top: 0, bottom: 52, right: left + 72, width: 72, height: 52, toJSON: () => ({}) } as DOMRect
        }
        if (shell === this) {
          return { x: 0, left: 0, top: 0, bottom: 64, right: 374, width: 374, height: 64, toJSON: () => ({}) } as DOMRect
        }
        if (this.classList.contains('van-tabbar') && shell) {
          return { x: 5, left: 5, top: 5, bottom: 59, right: 369, width: 364, height: 54, toJSON: () => ({}) } as DOMRect
        }
        return { x: 0, left: 0, top: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) } as DOMRect
      })
    }

    async function settle(wrapper: ReturnType<typeof mount>) {
      await nextTick()
      await Promise.resolve()
      await nextTick()
      await Promise.resolve()
      return wrapper.find('.liquid-tabbar-lens').attributes('style') ?? ''
    }

    it('moves the lens to the selected tab, measured from the item rects', async () => {
      stubItemRects()
      routeState.path = '/tasks'
      const wrapper = mount(ChildTabBar, { global: { stubs } })
      const style = await settle(wrapper)
      // tasks is the third tab: 5px padding + 2*72 = 149, measured from the
      // shell's padding box (the box the lens is positioned from).
      expect(style).toContain('translateX(149px)')
      expect(style).toContain('width: 72px')
    })

    it('moves the lens when the route changes', async () => {
      stubItemRects()
      const wrapper = mount(ChildTabBar, { global: { stubs } })
      await settle(wrapper)
      expect(await settle(wrapper)).toContain('translateX(5px)')

      routeState.path = '/ledger'
      expect(await settle(wrapper)).toContain('translateX(293px)')
    })

    it('falls back to the home tab on an unknown route', async () => {
      stubItemRects()
      routeState.path = '/tasks'
      const wrapper = mount(ChildTabBar, { global: { stubs } })
      await settle(wrapper)
      // The router catch-all sends unknown paths to home, and the tabbar
      // maps any unrecognised prefix to home as well.
      routeState.path = '/something-unknown'
      expect(await settle(wrapper)).toContain('translateX(5px)')
      expect(wrapper.findComponent({ name: 'VanTabbar' }).props('modelValue')).toBe('home')
    })
  })

  describe('keyboard and drag selection', () => {
    beforeEach(() => {
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        Promise.resolve().then(() => cb(0))
        return 1
      })
      vi.stubGlobal('cancelAnimationFrame', () => {})
    })

    afterEach(() => {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    function stubItemRects() {
      return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
      ) {
        const shell = this.closest('.liquid-tabbar-shell')
        if (this.classList.contains('van-tabbar-item') && shell) {
          const index = [...shell.querySelectorAll('.van-tabbar-item')].indexOf(this)
          const left = 5 + index * 72
          return { left, top: 0, right: left + 72, bottom: 52, width: 72, height: 52, x: left, y: 0, toJSON: () => ({}) } as DOMRect
        }
        if (shell === this) {
          return { left: 0, top: 0, right: 374, bottom: 64, width: 374, height: 64, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
        }
        if (this.classList.contains('van-tabbar') && shell) {
          return { left: 5, top: 5, right: 369, bottom: 59, width: 364, height: 54, x: 5, y: 5, toJSON: () => ({}) } as DOMRect
        }
        return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
      })
    }

    it('activates a tab once on Enter and once on Space', () => {
      stubItemRects()
      routeState.path = '/'
      const wrapper = mount(ChildTabBar, { global: { stubs } })
      const items = wrapper.findAll('.van-tabbar-item')
      items[1].element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      expect(pushMock).toHaveBeenCalledTimes(1)
      expect(pushMock).toHaveBeenCalledWith('/wishes')
      pushMock.mockReset()
      items[3].element.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
      expect(pushMock).toHaveBeenCalledTimes(1)
      expect(pushMock).toHaveBeenCalledWith('/treasures')
    })

    it('drags horizontally and navigates once to the nearest tab', () => {
      stubItemRects()
      routeState.path = '/'
      const wrapper = mount(ChildTabBar, { global: { stubs } })
      const shell = wrapper.find('.liquid-tabbar-shell').element as HTMLElement
      const items = wrapper.findAll('.van-tabbar-item')
      const down = new Event('pointerdown', { bubbles: true, cancelable: true })
      Object.assign(down, { pointerId: 1, isPrimary: true, button: 0, clientX: 10, clientY: 20 })
      items[0].element.dispatchEvent(down)
      const move = new Event('pointermove', { bubbles: true, cancelable: true })
      Object.assign(move, { pointerId: 1, isPrimary: true, button: 0, clientX: 150, clientY: 22 })
      shell.dispatchEvent(move)
      const up = new Event('pointerup', { bubbles: true, cancelable: true })
      Object.assign(up, { pointerId: 1, isPrimary: true, button: 0, clientX: 150, clientY: 22 })
      shell.dispatchEvent(up)
      // Tabs: home 5..77, wishes 77..149, tasks 149..221. x=150 is in tasks.
      expect(pushMock).toHaveBeenCalledTimes(1)
      expect(pushMock).toHaveBeenCalledWith('/tasks')
    })
  })

  describe('scroll minimize allowlist', () => {
    beforeEach(() => {
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
        Promise.resolve().then(() => cb(0))
        return 1
      })
      vi.stubGlobal('cancelAnimationFrame', () => {})
    })
    afterEach(() => {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    })

    async function settle() {
      await nextTick()
      await Promise.resolve()
      await nextTick()
      await Promise.resolve()
    }

    it('compacts on scroll on the home route and stays expanded on /learning', async () => {
      routeState.path = '/'
      const wrapper = mount(ChildTabBar, { global: { stubs } })
      await settle()
      Object.defineProperty(window, 'scrollY', { value: 100, configurable: true })
      window.dispatchEvent(new Event('scroll'))
      await settle()
      expect(wrapper.find('.liquid-tabbar-shell').classes()).toContain('is-compact')
      wrapper.unmount()

      routeState.path = '/learning'
      const learning = mount(ChildTabBar, { global: { stubs } })
      await settle()
      Object.defineProperty(window, 'scrollY', { value: 200, configurable: true })
      window.dispatchEvent(new Event('scroll'))
      await settle()
      expect(learning.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')
      learning.unmount()
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
    })
  })

})
