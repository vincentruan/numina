import { mount } from '@vue/test-utils'
import { reactive } from 'vue'
import { describe, it, expect, vi, beforeEach } from 'vitest'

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
})
