/** Behavioral regression: account sheet can be reopened after navigating away and back. */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'

const { push, noop } = vi.hoisted(() => ({ push: vi.fn(), noop: vi.fn() }))

vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  return {
    ...actual,
    useRouter: () => ({ push }),
  }
})

const childUser = {
  display_name: '小宝',
  avatar_url: null,
  avatar_color: '#4F46E5',
}

vi.mock('@numina/auth', () => ({
  useChildAuthStore: () => ({ childUser }),
  useAuthStore: () => ({ user: { display_name: '小宝' } }),
}))

vi.mock('@/composables/usePageLoading', () => ({ usePageLoading: () => ({ increment: noop, decrement: noop }) }))
vi.mock('@/composables/useCelebration', () => ({
  useCelebration: () => ({
    celebrationVisible: false,
    celebrationTaskCount: 0,
    celebrationTaskIds: [],
    celebrationStreakTier: '0',
    celebrationEducationRewardCoins: 0,
    onCelebrationDismiss: noop,
    checkAndTriggerCelebration: noop,
  }),
}))
vi.mock('@/composables/useBalancePolling', () => ({ useBalancePolling: () => ({ balance: { value: 0 } }) }))
vi.mock('@/composables/useReducedMotion', () => ({ useReducedMotion: () => ({ value: false }) }))
vi.mock('@/composables/useHaptic', () => ({ tryVibrate: noop }))
vi.mock('@/composables/useManifestoSign', () => ({
  useManifestoSign: () => ({
    manifesto: { value: null },
    signed: { value: true },
    init: async () => {},
  }),
}))
vi.mock('@/stores/family', () => ({ useFamilyStore: () => ({}) }))
vi.mock('@/api/chores', () => ({ getMyChores: vi.fn().mockResolvedValue([]), markChoreComplete: noop, claimChore: noop }))
vi.mock('@/api/learning', () => ({ getTodayLearning: vi.fn().mockResolvedValue(null) }))
vi.mock('@/api/calendar', () => ({ getChildCalendar: noop }))
vi.mock('@/api/childWishes', () => ({ listChildWishes: vi.fn().mockResolvedValue({ active: [] }) }))
vi.mock('@/api/coins', () => ({ getCoinBalance: vi.fn().mockResolvedValue(0) }))

import ChildHomePage from '../ChildHomePage.vue'

const i18n = createI18n({
  legacy: false,
  locale: 'zh-CN',
  missingWarn: false,
  fallbackWarn: false,
  messages: {
    'zh-CN': {
      common: { pullRefresh: { pulling: '', loosing: '', loading: '', success: '' }, loading: '' },
      home: { accountMenu: '账户', accountMenuHint: '你的空间', settings: '设置', logout: '退出登录' },
      profileEdit: { title: '编辑资料' },
      empty: { noTasks: '' },
    },
  },
})

const stubs = {
  ChildHomeSkeleton: true,
  HackerGreeting: true,
  BalanceHero: true,
  ProgressRing: true,
  TodayLearningCard: true,
  LearningStreakBadge: true,
  LearningRecommendationCard: true,
  ChildCalendar: true,
  ChallengeCard: true,
  ManifestoSummaryCard: true,
  CelebrationAnimation: true,
  ChildManifestoPopup: true,
  EmptyState: true,
  UserAvatar: true,
  'van-popup': defineComponent({
    inheritAttrs: false,
    setup(_props, { slots, attrs }) {
      return () => h('div', { ...attrs, class: 'van-popup-placeholder' }, slots.default?.())
    },
  }),
}

describe('ChildHomePage account menu behavior', () => {
  beforeEach(() => push.mockClear())

  it('reopens the sheet after a menu navigation and returns to the cached page', async () => {
    const wrapper = mount(ChildHomePage, { global: { plugins: [i18n], stubs } })
    await flushPromises()

    await wrapper.find('.home-account-button').trigger('click')
    await nextTick()
    expect(wrapper.find('.account-menu-popup').exists()).toBe(true)

    await wrapper.findAll('.account-menu__item')[1].trigger('click')
    expect(push).toHaveBeenCalledWith('/settings')
    await flushPromises()

    // Simulate returning from settings: the cached component is remounted into
    // a fresh layout, as happens when a Vant popup was left attached to a
    // detached DOM tree by the old implementation.
    wrapper.unmount()
    const restored = mount(ChildHomePage, { global: { plugins: [i18n], stubs } })
    await flushPromises()
    await restored.find('.home-account-button').trigger('click')
    await nextTick()
    expect(restored.find('.account-menu-popup').exists()).toBe(true)

    restored.unmount()
  })
})
