import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { nextTick, reactive } from 'vue'

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key }),
  createI18n: () => ({ global: { t: (k: string) => k, te: () => true } }),
}))

const pushMock = vi.fn(() => Promise.resolve())
// A reactive route, as vue-router provides; the component reads route.path.
const routeState = reactive({
  path: '/',
  fullPath: '/',
})
vi.mock('vue-router', () => ({
  useRouter: () => ({ push: pushMock }),
  useRoute: () => routeState,
  createRouter: () => ({ beforeEach: () => {}, afterEach: () => {}, push: () => Promise.resolve() }),
  createWebHistory: () => ({}),
}))

// Controllable auth role. Reactive so role changes propagate like the Pinia store.
const userRef = reactive<{ user: null | { role: string } }>({ user: null })
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => userRef,
}))

import AppTabBar from '../AppTabBar.vue'

const stubs = {
  'van-tabbar': {
    name: 'VanTabbar',
    props: ['modelValue'],
    template: '<div class="van-tabbar"><slot /></div>',
  },
  'van-tabbar-item': {
    name: 'VanTabbarItem',
    props: ['name', 'icon'],
    template: '<div class="van-tabbar-item" :data-name="name"><slot /></div>',
  },
  AIBrainIcon: true,
}

// Geometry helper: items are 80px wide starting after the shell's 5px padding.
function stubItemRects() {
  return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const isItem = this.classList.contains('van-tabbar-item')
    const shell = this.closest('.liquid-tabbar-shell')
    if (isItem && shell) {
      const index = [...shell.querySelectorAll('.van-tabbar-item')].indexOf(this)
      const left = 5 + index * 80
      return { x: left, left, top: 0, bottom: 52, right: left + 80, width: 80, height: 52, toJSON: () => ({}) }
    }
    if (shell === this) {
      return { x: 0, left: 0, top: 0, bottom: 64, right: 410, width: 410, height: 64, toJSON: () => ({}) }
    }
    // The Vant row spans the capsule's inner width (410px minus 5px padding
    // on each side), and it starts at the padding edge.
    if (this.classList.contains('van-tabbar') && shell) {
      return { x: 5, left: 5, top: 5, bottom: 59, right: 405, width: 400, height: 54, toJSON: () => ({}) }
    }
    return { x: 0, left: 0, top: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) }
  })
}

function resetState() {
  userRef.user = null
  routeState.path = '/'
  pushMock.mockReset()
}

describe('AppTabBar (U6)', () => {
  beforeEach(() => {
    resetState()
  })

  it('member renders 5 tabs (with baby) — same as owner', () => {
    userRef.user = { role: 'member' }
    const wrapper = mount(AppTabBar, { global: { stubs } })

    const names = wrapper.findAll('.van-tabbar-item').map((n) => n.attributes('data-name'))
    expect(names).toEqual(['dashboard', 'finance', 'ai', 'baby', 'settings'])
    expect(names).not.toContain('wishes')
  })

  it('owner renders 5 tabs (with baby) and still NO wishes tab', () => {
    userRef.user = { role: 'owner' }
    const wrapper = mount(AppTabBar, { global: { stubs } })

    const names = wrapper.findAll('.van-tabbar-item').map((n) => n.attributes('data-name'))
    expect(names).toEqual(['dashboard', 'finance', 'ai', 'baby', 'settings'])
    expect(names).not.toContain('wishes')
  })

  it('child role does NOT see baby tab', () => {
    userRef.user = { role: 'child' }
    const wrapper = mount(AppTabBar, { global: { stubs } })

    const names = wrapper.findAll('.van-tabbar-item').map((n) => n.attributes('data-name'))
    expect(names).toEqual(['dashboard', 'finance', 'ai', 'settings'])
    expect(names).not.toContain('baby')
  })

  it('highlights finance on /finance, /assets/:id, /wishes/:id, /liabilities/:id', () => {
    userRef.user = { role: 'owner' }
    for (const path of ['/finance', '/assets/123', '/wishes/7', '/liabilities/9']) {
      routeState.path = path
      const wrapper = mount(AppTabBar, { global: { stubs } })
      expect((wrapper.vm as unknown as { activeTab: string }).activeTab ?? wrapper.vm.$el).toBeTruthy()
      // activeTab is exposed via the component's computed; assert through the tabbar model.
      expect(wrapper.findComponent({ name: 'VanTabbar' }).props('modelValue')).toBe('finance')
    }
  })

  it('renders no label text for the AI item, whose SVG already reads AI', () => {
    userRef.user = { role: 'owner' }
    const wrapper = mount(AppTabBar, { global: { stubs } })
    const item = (name: string) => wrapper.findAll('.van-tabbar-item').find((n) => n.attributes('data-name') === name)
    // Every other tab keeps its translated label...
    expect(item('dashboard')?.text()).toContain('nav.dashboard')
    expect(item('settings')?.text()).toContain('nav.settings')
    // ...while the AI item renders the icon only, so the 52px content box
    // cannot clip a label the glyph already carries.
    expect(item('ai')?.text()).toBe('')
    expect(item('ai')?.classes()).toContain('app-tabbar__item--icon-only')
  })

  it('keeps the selected lens transition active for normal tab changes', () => {
    const cssSource = readFileSync(resolve(__dirname, '../../../../../../packages/shared/src/liquid-tabbar/liquid-tabbar.css'), 'utf8')
    expect(cssSource).toMatch(/\.liquid-tabbar-lens\.is-settled\s*\{[^}]*transition:\s*transform\s+420ms/s)
    // The only transition:none for a settled lens must be scoped to an
    // active press/drag; the unconditional rule was what killed the flow.
    const noneRules = cssSource.match(/[^}]*\.liquid-tabbar-lens\.is-settled\s*\{[^}]*transition:\s*none[^}]*\}/gs) ?? []
    expect(noneRules).toHaveLength(1)
    expect(noneRules[0]).toContain('.liquid-tabbar-shell.is-pressed')
  })

  it('renders the AI logo as a capsule-height hero and shrinks the lens to a circle', () => {
    // happy-dom has no layout, so assert the contract in the component source:
    // the AI glyph fills the 64px capsule, rises 6px above it, and the selected
    // lens becomes a circle around the glyph rather than a wide tab pill.
    const vueSource = readFileSync(resolve(__dirname, '../AppTabBar.vue'), 'utf8')
    // Rules are written as `:deep(...)`, so allow the closing paren.
    expect(vueSource).toMatch(/\.ai-button-3d\)?\s*\{[^}]*width:\s*var\(--liquid-nav-height\);[^}]*height:\s*var\(--liquid-nav-height\);/s)
    expect(vueSource).toMatch(/\.app-tabbar__item--icon-only \.van-tabbar-item__icon > \*\)?\s*\{[^}]*margin-top:\s*-6px;/s)
    expect(vueSource).toMatch(/\.app-tabbar__item--icon-only \.van-tabbar-item__text\)?\s*\{[^}]*display:\s*none;/s)
    expect(vueSource).toMatch(/AI_LENS_SIZE\s*=\s*70/)
    expect(vueSource).toMatch(/round:\s*true/)
    expect(vueSource).toMatch(/getLensShape:\s*getAILensShape/)
  })

  it('highlights dashboard on / and ai on /ai/*', () => {
    userRef.user = { role: 'member' }
    routeState.path = '/'
    let wrapper = mount(AppTabBar, { global: { stubs } })
    expect(wrapper.findComponent({ name: 'VanTabbar' }).props('modelValue')).toBe('dashboard')

    routeState.path = '/ai/chat'
    wrapper = mount(AppTabBar, { global: { stubs } })
    expect(wrapper.findComponent({ name: 'VanTabbar' }).props('modelValue')).toBe('ai')
  })
  describe('route-authoritative lens', () => {
    beforeEach(() => {
      // The composable schedules measurement with requestAnimationFrame.
      // Running frames as microtasks keeps placement deterministic.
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

    function lensStyle(wrapper: ReturnType<typeof mount>) {
      return wrapper.find('.liquid-tabbar-lens').attributes('style') ?? ''
    }

    it('moves the lens for each finance sub-route prefix', async () => {
      userRef.user = { role: 'owner' }
      const rects = stubItemRects()
      routeState.path = '/finance'
      const wrapper = mount(AppTabBar, { global: { stubs } })
      await nextTick()
      await Promise.resolve()
      expect(lensStyle(wrapper)).toContain('translateX(')
      // finance is the second tab: the lens origin is the shell's padding
      // box (1px inside its border), and item 2 starts 85px further in.
      expect(lensStyle(wrapper)).toContain('translateX(85px)')

      for (const path of ['/assets/123', '/wishes/7', '/liabilities/9', '/travel/5']) {
        routeState.path = path
        await nextTick()
        await Promise.resolve()
        expect(wrapper.findComponent({ name: 'VanTabbar' }).props('modelValue')).toBe('finance')
        expect(lensStyle(wrapper)).toContain('translateX(85px)')
      }
      rects.mockRestore()
    })

    it('moves the lens to settings and ai for their route prefixes', async () => {
      userRef.user = { role: 'owner' }
      stubItemRects()
      routeState.path = '/settings/family/members'
      const wrapper = mount(AppTabBar, { global: { stubs } })
      await nextTick()
      await Promise.resolve()
      // settings is the fifth of five tabs: padding box + 4*80.
      expect(lensStyle(wrapper)).toContain('translateX(325px)')

      routeState.path = '/ai/chat'
      await nextTick()
      await Promise.resolve()
      // The AI entry keeps the lens centred on its item but tightens it from
      // the 80px tab pill into the single 70px circular selected lens.
      expect(lensStyle(wrapper)).toContain('translateX(170px)')
      expect(lensStyle(wrapper)).toContain('width: 70px')
      expect(lensStyle(wrapper)).toContain('height: 70px')
      expect(lensStyle(wrapper)).toContain('top: -9px')
    })

    it('hides the lens when the module is rendered without a matching tab', async () => {
      userRef.user = { role: 'child' }
      stubItemRects()
      // Child role hides the baby tab; the route still says /baby until the
      // guard redirects. The lens must not sit on a tab that is not rendered.
      routeState.path = '/baby'
      const wrapper = mount(AppTabBar, { global: { stubs } })
      await nextTick()
      await Promise.resolve()
      expect(lensStyle(wrapper)).toContain('width: 0px')
    })

    it('remeasures when the role changes and a tab disappears', async () => {
      const wrapper = mount(AppTabBar, { global: { stubs } })
      userRef.user = { role: 'owner' }
      stubItemRects()
      routeState.path = '/settings'
      await nextTick()
      await Promise.resolve()
      expect(lensStyle(wrapper)).toContain('translateX(325px)')

      userRef.user = { role: 'child' }
      await nextTick()
      await Promise.resolve()
      // With baby hidden, settings is the fourth of four tabs.
      expect(wrapper.findAll('.van-tabbar-item').map((n) => n.attributes('data-name')))
        .toEqual(['dashboard', 'finance', 'ai', 'settings'])
      expect(lensStyle(wrapper)).toContain('translateX(245px)')
    })

    it('keeps the lens on the real route when navigation is rejected', async () => {
      pushMock.mockRejectedValue(new Error('NavigationDuplicated'))
      userRef.user = { role: 'owner' }
      stubItemRects()
      routeState.path = '/'
      const wrapper = mount(AppTabBar, { global: { stubs } })
      await nextTick()
      await Promise.resolve()
      expect(lensStyle(wrapper)).toContain('translateX(5px)')

      // The user taps finance, but the router rejects the navigation, so the
      // route never changes. The lens must not move to the tapped tab.
      const tabbar = wrapper.findComponent({ name: 'VanTabbar' })
      await tabbar.vm.$emit('change', 'finance')
      await nextTick()
      await Promise.resolve()
      expect(pushMock).toHaveBeenCalledWith('/finance')
      expect(routeState.path).toBe('/')
      expect(lensStyle(wrapper)).toContain('translateX(5px)')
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
          const left = 5 + index * 80
          return { left, top: 0, right: left + 80, bottom: 52, width: 80, height: 52, x: left, y: 0, toJSON: () => ({}) } as DOMRect
        }
        if (shell === this) {
          return { left: 0, top: 0, right: 410, bottom: 64, width: 410, height: 64, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
        }
        if (this.classList.contains('van-tabbar') && shell) {
          return { left: 5, top: 5, right: 405, bottom: 59, width: 400, height: 54, x: 5, y: 5, toJSON: () => ({}) } as DOMRect
        }
        return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
      })
    }

    it('activates a tab once on Enter and once on Space', async () => {
      userRef.user = { role: 'owner' }
      stubItemRects()
      routeState.path = '/'
      const wrapper = mount(AppTabBar, { global: { stubs } })
      await nextTick()
      await Promise.resolve()
      const items = wrapper.findAll('.van-tabbar-item')
      // Finance is the second item.
      items[1].element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
      expect(pushMock).toHaveBeenCalledTimes(1)
      expect(pushMock).toHaveBeenCalledWith('/finance')

      pushMock.mockReset()
      items[2].element.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))
      expect(pushMock).toHaveBeenCalledTimes(1)
      expect(pushMock).toHaveBeenCalledWith('/ai')
    })

    it('does not navigate when the drag is cancelled by pointercancel', async () => {
      userRef.user = { role: 'owner' }
      stubItemRects()
      routeState.path = '/'
      const wrapper = mount(AppTabBar, { global: { stubs } })
      await nextTick()
      await Promise.resolve()
      const shell = wrapper.find('.liquid-tabbar-shell').element as HTMLElement
      const items = wrapper.findAll('.van-tabbar-item')

      const down = new Event('pointerdown', { bubbles: true, cancelable: true })
      Object.assign(down, { pointerId: 1, isPrimary: true, button: 0, clientX: 10, clientY: 20 })
      items[0].element.dispatchEvent(down)
      const move = new Event('pointermove', { bubbles: true, cancelable: true })
      Object.assign(move, { pointerId: 1, isPrimary: true, button: 0, clientX: 170, clientY: 22 })
      shell.dispatchEvent(move)
      const cancel = new Event('pointercancel', { bubbles: true, cancelable: true })
      Object.assign(cancel, { pointerId: 1, isPrimary: true, button: 0, clientX: 170, clientY: 22 })
      shell.dispatchEvent(cancel)

      expect(pushMock).not.toHaveBeenCalled()
    })

    it('still navigates once when reduced motion is preferred', async () => {
      const matchMedia = vi.fn().mockReturnValue({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })
      vi.stubGlobal('matchMedia', matchMedia)
      userRef.user = { role: 'owner' }
      stubItemRects()
      routeState.path = '/'
      const wrapper = mount(AppTabBar, { global: { stubs } })
      await nextTick()
      await Promise.resolve()
      const shell = wrapper.find('.liquid-tabbar-shell').element as HTMLElement
      const items = wrapper.findAll('.van-tabbar-item')
      const down = new Event('pointerdown', { bubbles: true, cancelable: true })
      Object.assign(down, { pointerId: 1, isPrimary: true, button: 0, clientX: 10, clientY: 20 })
      items[0].element.dispatchEvent(down)
      const move = new Event('pointermove', { bubbles: true, cancelable: true })
      Object.assign(move, { pointerId: 1, isPrimary: true, button: 0, clientX: 170, clientY: 22 })
      shell.dispatchEvent(move)
      const up = new Event('pointerup', { bubbles: true, cancelable: true })
      Object.assign(up, { pointerId: 1, isPrimary: true, button: 0, clientX: 170, clientY: 22 })
      shell.dispatchEvent(up)
      expect(pushMock).toHaveBeenCalledTimes(1)
      expect(pushMock).toHaveBeenCalledWith('/ai')
    })

    it('drags horizontally and navigates once to the nearest tab', async () => {
      userRef.user = { role: 'owner' }
      stubItemRects()
      routeState.path = '/'
      const wrapper = mount(AppTabBar, { global: { stubs } })
      await nextTick()
      await Promise.resolve()
      const shell = wrapper.find('.liquid-tabbar-shell').element as HTMLElement
      const items = wrapper.findAll('.van-tabbar-item')

      const down = new Event('pointerdown', { bubbles: true, cancelable: true })
      Object.assign(down, { pointerId: 1, isPrimary: true, button: 0, clientX: 10, clientY: 20 })
      items[0].element.dispatchEvent(down)

      const move = new Event('pointermove', { bubbles: true, cancelable: true })
      Object.assign(move, { pointerId: 1, isPrimary: true, button: 0, clientX: 170, clientY: 22 })
      shell.dispatchEvent(move)

      const up = new Event('pointerup', { bubbles: true, cancelable: true })
      Object.assign(up, { pointerId: 1, isPrimary: true, button: 0, clientX: 170, clientY: 22 })
      shell.dispatchEvent(up)

      // Dragging from home to the settings tab (third? nearest to x=170: finance=85..165 center 125, ai=165..245 center 205) — x=170 is in ai.
      expect(pushMock).toHaveBeenCalledTimes(1)
      expect(pushMock).toHaveBeenCalledWith('/ai')

      // The browser's synthetic click that follows pointerup must be swallowed
      // so Vant's item click cannot navigate a second time.
      const click = new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })
      items[0].element.dispatchEvent(click)
      expect(click.defaultPrevented).toBe(true)
      expect(pushMock).toHaveBeenCalledTimes(1)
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

    it('compacts on scroll on an allowlisted route (documentary)', async () => {
      // '/finance' is allowlisted.
      userRef.user = { role: 'owner' }
      routeState.path = '/finance'
      const wrapper = mount(AppTabBar, { global: { stubs } })
      await settle()
      // Simulate downward window scroll on the document.
      Object.defineProperty(window, 'scrollY', { value: 100, configurable: true })
      window.dispatchEvent(new Event('scroll'))
      await settle()
      expect(wrapper.find('.liquid-tabbar-shell').classes()).toContain('is-compact')
      wrapper.unmount()
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
    })

    it('does not compact on an excluded route', async () => {
      userRef.user = { role: 'owner' }
      routeState.path = '/ai/chat'
      const wrapper = mount(AppTabBar, { global: { stubs } })
      await settle()
      Object.defineProperty(window, 'scrollY', { value: 100, configurable: true })
      window.dispatchEvent(new Event('scroll'))
      await settle()
      expect(wrapper.find('.liquid-tabbar-shell').classes()).not.toContain('is-compact')
      wrapper.unmount()
      Object.defineProperty(window, 'scrollY', { value: 0, configurable: true })
    })
  })

})
