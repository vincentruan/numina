import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'

const push = vi.fn()
vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  return {
    ...actual,
    useRouter: () => ({ push, back: vi.fn() }),
  }
})

const childUser = {
  display_name: '小小探险家',
  username: 'kid01',
  avatar_url: null,
  avatar_color: '#4F46E5',
}
const updateSettings = vi.fn().mockResolvedValue(undefined)
vi.mock('@numina/auth', () => ({
  useChildAuthStore: () => ({ childUser, childLogout: vi.fn() }),
}))
vi.mock('@/api/settings', () => ({ updateSettings: (...args: unknown[]) => updateSettings(...args) }))

vi.mock('@/utils/darkMode', () => ({
  useDarkMode: () => ({ themeMode: { value: 'system' }, setMode: vi.fn() }),
}))
const setLocale = vi.fn()
vi.mock('@/utils/locale', () => ({
  useLocale: () => ({ currentLocale: { value: 'zh-CN' }, setLocale: (...args: unknown[]) => setLocale(...args) }),
}))
vi.mock('@/utils/mainApp', () => ({ getMainBaseUrl: () => 'http://main' }))

import ChildSettingsPage from './ChildSettingsPage.vue'

const i18n = createI18n({
  legacy: false,
  locale: 'zh-CN',
  messages: {
    'zh-CN': {
      home: {
        settings: '设置',
        settingsTheme: '主题模式',
        settingsLanguage: '语言',
        themeSystem: '跟随系统',
        themeLight: '日间模式',
        themeDark: '夜间模式',
        langZhCN: '中文',
        langEnUS: 'English',
        logout: '退出登录',
      },
      profileEdit: { title: '编辑资料' },
      common: { confirm: '确定', cancel: '取消' },
      toast: { logoutSuccess: '已退出' },
    },
  },
})

function makeRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/settings', component: { template: '<div />' } },
      { path: '/settings/profile', component: { template: '<div />' } },
    ],
  })
}

async function mountPage() {
  const router = makeRouter()
  await router.push('/settings')
  await router.isReady()
  return mount(ChildSettingsPage, {
    global: {
      plugins: [i18n, router],
      stubs: {
        PageHeader: { template: '<div class="page-header-stub" />' },
        UserAvatar: { template: '<div class="avatar-stub" />' },
      },
    },
  })
}

describe('ChildSettingsPage profile entry', () => {
  beforeEach(() => {
    push.mockClear()
    setLocale.mockClear()
    updateSettings.mockClear()
    updateSettings.mockResolvedValue(undefined)
  })

  it('shows an explicit edit-profile label on the profile entry', async () => {
    const wrapper = await mountPage()
    const card = wrapper.find('.profile-card')
    expect(card.exists()).toBe(true)
    expect(card.text()).toContain('编辑资料')
  })

  it('navigates to the profile edit route when the profile entry is clicked', async () => {
    const wrapper = await mountPage()
    await wrapper.find('.profile-card').trigger('click')
    expect(push).toHaveBeenCalledWith('/settings/profile')
  })

  it('persists the selected language to the user settings and updates the UI locale', async () => {
    const wrapper = await mountPage()
    const buttons = wrapper.findAll('.theme-btn')
    const englishButton = buttons.find((button) => button.text().includes('English'))
    expect(englishButton).toBeDefined()
    await englishButton!.trigger('click')
    await flushPromises()
    expect(setLocale).toHaveBeenCalledWith('en-US')
    expect(updateSettings).toHaveBeenCalledWith({ language: 'en-US' })
  })
})
