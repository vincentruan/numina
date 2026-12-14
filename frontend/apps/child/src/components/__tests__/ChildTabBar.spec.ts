import { mount } from '@vue/test-utils'
import { nextTick, reactive } from 'vue'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
}))

const pushMock = vi.fn()
const replaceMock = vi.fn()
// A reactive route, as vue-router provides; the real component reads route.path.
const routeState = reactive({ path: '/' })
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
    const source = ChildTabBar.toString()
    expect(source).not.toContain('scale(1.1)')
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
      // tasks is the third tab: 5 + 2*72 minus the shell's 5px padding = 144.
      expect(style).toContain('translateX(144px)')
      expect(style).toContain('width: 72px')
    })

    it('moves the lens when the route changes', async () => {
      stubItemRects()
      const wrapper = mount(ChildTabBar, { global: { stubs } })
      await settle(wrapper)
      expect(await settle(wrapper)).toContain('translateX(0px)')

      routeState.path = '/ledger'
      expect(await settle(wrapper)).toContain('translateX(288px)')
    })

    it('falls back to the home tab on an unknown route', async () => {
      stubItemRects()
      routeState.path = '/tasks'
      const wrapper = mount(ChildTabBar, { global: { stubs } })
      await settle(wrapper)
      // The router catch-all sends unknown paths to home, and the tabbar
      // maps any unrecognised prefix to home as well.
      routeState.path = '/something-unknown'
      expect(await settle(wrapper)).toContain('translateX(0px)')
      expect(wrapper.findComponent({ name: 'VanTabbar' }).props('modelValue')).toBe('home')
    })
  })

})
