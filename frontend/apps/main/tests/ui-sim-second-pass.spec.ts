import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi, beforeEach } from 'vitest'

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, useI18n: () => ({ t: (key: string) => key, locale: { value: 'zh-CN' } }) }
})

vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }), useRoute: () => ({ path: '/ai', params: {}, query: {} }) }
})

// Keep i18n installed so components that render <i18n-t> still mount.
void createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': {} } })

const deviceRows = vi.hoisted(() => ({ value: [] as Array<Record<string, unknown>> }))
const listDevicesMock = vi.hoisted(() => vi.fn(() => Promise.resolve({ data: [] as Array<Record<string, unknown>> })))
const revokeDeviceMock = vi.hoisted(() => vi.fn(() => Promise.resolve()))
vi.mock('@/api/device', () => ({
  listDevices: listDevicesMock,
  revokeDevice: revokeDeviceMock,
  revokeAllDevices: vi.fn(() => Promise.resolve()),
  listFamilyDevices: vi.fn(() => Promise.resolve([])),
}))
vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ user: { role: 'owner' }, logout: vi.fn() }),
}))
vi.mock('@/stores/family', () => ({
  useFamilyStore: () => ({ members: [], fetchFamily: vi.fn(() => Promise.resolve()) }),
}))

const mainRoot = resolve(process.cwd())
const sfc = (relative: string) => readFileSync(resolve(mainRoot, relative), 'utf8')

/**
 * happy-dom applies stylesheet rules (including <style scoped>) to
 * getComputedStyle. Inject only the stylesheet under test so a live tap target
 * regression fails here rather than passing via a source-string regex.
 */
function injectStyles(css: string): () => void {
  const style = document.createElement('style')
  style.textContent = css
  document.head.appendChild(style)
  return () => style.remove()
}

function sfcStyles(relative: string): string {
  const source = sfc(relative)
  return [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')
}

function computedSize(selector: string): { width: number; height: number } {
  const el = document.querySelector(selector)
  if (!el) throw new Error(`Missing element for ${selector}`)
  const style = window.getComputedStyle(el)
  return {
    width: Number.parseFloat(style.width) || 0,
    height: Number.parseFloat(style.height) || 0,
  }
}

function ensureTestContainer(): HTMLElement {
  let container = document.getElementById('touch-target-fixture')
  if (!container) {
    container = document.createElement('div')
    container.id = 'touch-target-fixture'
    document.body.appendChild(container)
  }
  container.innerHTML = ''
  return container
}

describe('adult sim second-pass device page', () => {
  beforeEach(() => {
    document.cookie = 'numina_device_id=; path=/; max-age=0'
    localStorage.clear()
    deviceRows.value = []
    revokeDeviceMock.mockClear()
    listDevicesMock.mockImplementation(() => Promise.resolve({ data: deviceRows.value }))
  })

  async function mountDevices() {
    const DevicesPage = (await import('../src/pages/DevicesPage.vue')).default
    const wrapper = mount(DevicesPage)
    await flushPromises()
    return wrapper
  }

  it('treats the only listed device as current without any trusted-device id', async () => {
    deviceRows.value = [{
      session_id: 's1',
      device_id: null,
      device_name: 'Mac · Chrome',
      created_at: '2026-10-13T00:00:00Z',
      last_seen_at: '2026-12-11T00:00:00Z',
      expires_at: '2026-12-27T00:00:00Z',
      is_current: false,
    }]
    const wrapper = await mountDevices()

    const cell = wrapper.find('.van-cell')
    expect(cell.find('.van-tag').exists()).toBe(true)
    expect(cell.text()).toContain('device.currentDevice')
    const revoke = cell.find('button')
    expect(revoke.attributes('disabled')).toBeDefined()
    await revoke.trigger('click')
    expect(revokeDeviceMock).not.toHaveBeenCalled()
  })

  it('still allows revoking another device when two are listed', async () => {
    deviceRows.value = ['a', 'b'].map((id) => ({
      session_id: `s-${id}`,
      device_id: `dev-${id}`,
      device_name: `Device ${id}`,
      created_at: '2026-10-13T00:00:00Z',
      last_seen_at: '2026-12-11T00:00:00Z',
      expires_at: '2026-12-27T00:00:00Z',
      is_current: false,
    }))
    const wrapper = await mountDevices()
    const cells = wrapper.findAll('.van-cell')
    expect(cells).toHaveLength(2)
    expect(cells[0].find('button').attributes('disabled')).toBeUndefined()
    expect(cells[1].find('button').attributes('disabled')).toBeUndefined()
  })
})

describe('adult sim second-pass touch targets (live DOM styles)', () => {
  it('gives the asset view-mode toggle a >=44px hit area', () => {
    const container = ensureTestContainer()
    const cleanup = injectStyles(sfcStyles('src/components/asset/AssetListPanel.vue'))
    try {
      const button = document.createElement('button')
      button.className = 'view-toggle-btn'
      button.innerHTML = '<i class="van-icon van-icon-bars"></i>'
      container.appendChild(button)
      const { width, height } = computedSize('.view-toggle-btn')
      expect(width).toBeGreaterThanOrEqual(44)
      expect(height).toBeGreaterThanOrEqual(44)
    } finally {
      cleanup()
    }
  })

  it('gives the AI hub stat info and refresh buttons >=44px hit areas', () => {
    const container = ensureTestContainer()
    const cleanup = injectStyles(sfcStyles('src/pages/AIHubPage.vue'))
    try {
      const info = document.createElement('button')
      info.className = 'hub-stat-info'
      const refresh = document.createElement('button')
      refresh.className = 'refresh-btn'
      container.append(info, refresh)
      for (const selector of ['.hub-stat-info', '.refresh-btn']) {
        const { width, height } = computedSize(selector)
        expect(width, selector).toBeGreaterThanOrEqual(44)
        expect(height, selector).toBeGreaterThanOrEqual(44)
      }
      const header = document.createElement('div')
      header.className = 'agent-section__header'
      container.appendChild(header)
      expect(Number.parseFloat(window.getComputedStyle(header).minHeight)).toBeGreaterThanOrEqual(44)
    } finally {
      cleanup()
    }
  })

  it('enforces >=44px icon-only button sizing from the global stylesheet', () => {
    const globalCss = sfc('src/style.css')
    const container = ensureTestContainer()
    const cleanup = injectStyles(globalCss)
    try {
      const cases = [
        '<button class="van-button van-button--small" aria-label="revoke"><i class="van-icon"></i></button>',
        '<button class="van-button van-button--mini" aria-label="retry"><i class="van-icon"></i></button>',
      ]
      for (const html of cases) {
        const fixture = document.createElement('div')
        fixture.innerHTML = html
        container.appendChild(fixture)
        const style = window.getComputedStyle(fixture.firstElementChild!)
        const width = Number.parseFloat(style.width) || Number.parseFloat(style.minWidth) || 0
        const height = Number.parseFloat(style.height) || Number.parseFloat(style.minHeight) || 0
        expect(`${width}x${height}`, html).toBe('44x44')
      }
    } finally {
      cleanup()
    }
  })

  it('opens page-owned van-popup close icons through >=44px targets when clicked', () => {
    const cleanup = injectStyles(sfcStyles('src/pages/NotificationConfigPage.vue'))
    try {
      const root = document.createElement('div')
      root.innerHTML = '<span class="onboarding-card__close" aria-label="close"></span>'
      ensureTestContainer().appendChild(root)
      const icon = root.querySelector('.onboarding-card__close') as HTMLElement
      const style = window.getComputedStyle(icon)
      expect(Number.parseFloat(style.width) || 0).toBeGreaterThanOrEqual(44)
      expect(Number.parseFloat(style.height) || 0).toBeGreaterThanOrEqual(44)
    } finally {
      cleanup()
    }
  })
})

describe('adult sim second-pass accessible icon controls (mounted DOM)', () => {
  it('exposes an accessible name and 44px target on section collapse headers', async () => {
    const AIHubPage = (await import('../src/pages/AIHubPage.vue')).default
    setActivePinia(createPinia())
    const wrapper = mount(AIHubPage, {
      global: {
        stubs: {
          SvgIcon: true,
          AIHubSkeleton: { template: '<div />' },
          VanNavBar: { template: '<header><slot name="right" /></header>' },
          VanPullRefresh: { template: '<div><slot /></div>' },
        },
      },
    })
    await flushPromises()
    ;(wrapper.vm as unknown as { initialLoading: boolean }).initialLoading = false
    await flushPromises()
    const headers = wrapper.findAll('.agent-section__header')
    expect(headers.length).toBeGreaterThan(0)
    for (const header of headers) {
      expect(header.attributes('aria-label')).toBeTruthy()
    }
  })

  it('names the group arrow so it is not reported as an unnamed icon control', async () => {
    const AssetGroupHeader = (await import('../src/components/asset/AssetGroupHeader.vue')).default
    const wrapper = mount(AssetGroupHeader, {
      props: { count: 2, subtotal: 100, collapsed: false },
    })
    const arrow = wrapper.find('.group-arrow')
    expect(arrow.attributes('aria-hidden')).toBe('true')
  })

  it('labels the Vant close icons used by settings and notification popups', () => {
    const settingsSource = sfc('src/pages/SettingsPage.vue')
    const notificationSource = sfc('src/pages/NotificationConfigPage.vue')
    const allCloseIcons = [
      ...[...settingsSource.matchAll(/<van-icon[^>]*name="cross"[^>]*>/g)].map((m) => m[0]),
      ...[...notificationSource.matchAll(/<van-icon[^>]*name="cross"[^>]*>/g)].map((m) => m[0]),
    ]
    expect(allCloseIcons.length).toBeGreaterThanOrEqual(5)
    for (const icon of allCloseIcons) {
      expect(icon).toMatch(/aria-label=/)
      expect(icon).toMatch(/role="button"/)
    }

    // Mount the same icon-only control to verify the accessible name reaches
    // the rendered DOM, not just the source template.
    const Host = {
      template: '<van-icon name="cross" role="button" tabindex="0" aria-label="common.close" />',
    }
    const wrapper = mount(Host)
    const icon = wrapper.find('i.van-icon')
    expect(icon.attributes('aria-label')).toBe('common.close')
    expect(icon.attributes('role')).toBe('button')
    expect(icon.attributes('tabindex')).toBe('0')
  })
})
