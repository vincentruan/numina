import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'
import { createMemoryHistory, createRouter } from 'vue-router'

const { put, push, fetchChildMe } = vi.hoisted(() => ({ put: vi.fn(), push: vi.fn(), fetchChildMe: vi.fn() }))
vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  return {
    ...actual,
    useRouter: () => ({ push, back: vi.fn() }),
  }
})

vi.mock('@/api', () => ({ default: { put } }))

const childUser = {
  display_name: '小小探险家',
  username: 'kid01',
  avatar_url: null,
  avatar_color: '#4F46E5',
}
vi.mock('@numina/auth', () => ({
  useChildAuthStore: () => ({ childUser, childLogout: vi.fn() }),
  useAuthStore: () => ({
    fetchChildMe,
    get user() {
      return {
        id: '42',
        username: 'kid01',
        display_name: '新的昵称',
        avatar_color: '#4F46E5',
        avatar_url: null,
        role: 'child',
        is_active: true,
        theme: 'light',
        language: 'zh-CN',
        default_currency: 'CNY',
        view_mode: 'card',
        created_at: '',
      }
    },
  }),
}))

vi.mock('vant', () => ({
  showSuccessToast: vi.fn(),
  showFailToast: vi.fn(),
}))

import ChildProfileEditPage from './ChildProfileEditPage.vue'

const i18n = createI18n({
  legacy: false,
  locale: 'zh-CN',
  messages: {
    'zh-CN': {
      profileEdit: {
        title: '编辑资料',
        tapToChange: '点击头像更换',
        displayName: '昵称',
        displayNamePlaceholder: '请输入昵称',
        displayNameRequired: '昵称不能为空',
      },
      common: { save: '保存', success: '成功', failed: '失败' },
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
  await router.push('/settings/profile')
  await router.isReady()
  return mount(ChildProfileEditPage, {
    global: {
      plugins: [i18n, router],
      stubs: {
        PageHeader: { template: '<div class="page-header-stub" />' },
        UserAvatar: { template: '<div class="avatar-stub" />' },
        ChildAvatarPicker: { template: '<div class="avatar-picker-stub" />' },
      },
    },
  })
}

describe('ChildProfileEditPage Clay styling', () => {
  beforeEach(() => {
    push.mockClear()
    put.mockReset()
    fetchChildMe.mockReset()
    childUser.display_name = '小小探险家'
    childUser.avatar_url = null
    childUser.avatar_color = '#4F46E5'
  })

  it('uses PageHeader matching the settings page', async () => {
    const wrapper = await mountPage()
    expect(wrapper.find('.page-header-stub').exists()).toBe(true)
    expect(wrapper.find('.van-nav-bar').exists()).toBe(false)
  })

  it('uses Clay-styled nickname input and save button', async () => {
    const wrapper = await mountPage()
    expect(wrapper.find('.profile-form-card').exists()).toBe(true)
    expect(wrapper.find('input.profile-form-input').exists()).toBe(true)
    expect(wrapper.find('button.profile-save-btn').exists()).toBe(true)
  })

  it('returns to settings after a successful save', async () => {
    put.mockResolvedValue({
      data: { display_name: '新的昵称', avatar_color: '#4F46E5', avatar_url: null },
    })
    const wrapper = await mountPage()
    const input = wrapper.find('input.profile-form-input')
    await input.setValue('新的昵称')
    await wrapper.find('button.profile-save-btn').trigger('click')
    await flushPromises()
    expect(put).toHaveBeenCalledWith(
      '/auth/me',
      expect.objectContaining({ display_name: '新的昵称' }),
    )
    expect(fetchChildMe).toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith('/settings')
  })
})
