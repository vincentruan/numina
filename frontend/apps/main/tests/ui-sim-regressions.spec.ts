import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, shallowMount } from '@vue/test-utils'
import { createI18n } from 'vue-i18n'

import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'

const MAIN_ROOT = resolve(__dirname, '..')
const sfc = (relativePath: string) => readFileSync(resolve(MAIN_ROOT, relativePath), 'utf8')

// ── Shared mocks for page mounts ────────────────────────────────────────────

const routerPush = vi.fn()
vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    useRouter: () => ({ push: routerPush, back: vi.fn() }),
    default: { push: routerPush, replace: vi.fn(), currentRoute: { value: { path: '/' } } },
  }
})

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return { ...actual, useI18n: () => ({ t: (key: string) => key }) }
})

vi.mock('vant', () => ({
  showSuccessToast: vi.fn(),
  showFailToast: vi.fn(),
  showConfirmDialog: vi.fn(() => Promise.resolve()),
}))

// ── C18.1: BabyPage learning entry on the default "全部" tab ─────────────────

const learningChildren = [
  {
    child_id: '1001',
    child_name: 'Emma',
    mastered_count: 5,
    learning_count: 3,
    available_count: 10,
    locked_count: 0,
    review_count: 1,
    total_study_minutes: 42,
    cumulative_xp: 250,
    level: 3,
    level_name_zh: '花蕾',
    learning_streak_days: 2,
  },
  {
    child_id: '1002',
    child_name: '小宝',
    mastered_count: 2,
    learning_count: 1,
    available_count: 4,
    locked_count: 0,
    review_count: 0,
    total_study_minutes: 18,
    cumulative_xp: 100,
    level: 2,
    level_name_zh: '种子',
    learning_streak_days: 1,
  },
]

const familyMembers = [
  { id: '1001', display_name: 'Emma', role: 'child', avatar_color: '#f00', avatar_url: null },
  { id: '1002', display_name: '小宝', role: 'child', avatar_color: '#0f0', avatar_url: null },
]

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ user: { role: 'owner' } }),
}))
vi.mock('@/stores/family', () => ({
  useFamilyStore: () => ({
    members: familyMembers,
    aiEnabled: false,
    fetchFamily: vi.fn(() => Promise.resolve()),
  }),
}))
vi.mock('@/stores/chore', () => ({
  useChoreStore: () => ({ fetchPendingApprovals: vi.fn(() => Promise.resolve()) }),
}))
vi.mock('@/stores/blindBox', () => ({
  useBlindBoxStore: () => ({ draws: [], fetchDraws: vi.fn(() => Promise.resolve()) }),
}))
vi.mock('@/stores/baby', () => ({
  useBabyStore: () => ({ selectChild: vi.fn() }),
}))
vi.mock('@/api/family', () => ({
  getAllChildBalances: vi.fn(() => Promise.resolve({ data: {} })),
  getChildrenChoreStats: vi.fn(() => Promise.resolve({ data: {} })),
}))
vi.mock('@/api/childWishes', () => ({
  listParentChildWishes: vi.fn(() => Promise.resolve([])),
  approveChildWish: vi.fn(),
  rejectChildWish: vi.fn(),
  realizeChildWish: vi.fn(),
  deferChildWish: vi.fn(),
}))
vi.mock('@/api/calendar', () => ({ getFamilyChildCalendar: vi.fn(() => Promise.resolve([])) }))
vi.mock('@/api/coins', () => ({ grantCoins: vi.fn(() => Promise.resolve()) }))
vi.mock('@/api/chores', () => ({
  getChildrenChores: vi.fn(() => Promise.resolve([])),
  assignChoreInstance: vi.fn(),
  voidChoreInstance: vi.fn(),
  approveChore: vi.fn(),
  rejectChore: vi.fn(),
}))
vi.mock('@/api/learning', () => ({
  getLearningChildren: vi.fn(() => Promise.resolve(learningChildren)),
}))
vi.mock('@/api/literacyReport', () => ({ getReportStatus: vi.fn(() => Promise.resolve(null)) }))

const babyStubs = {
  PageHeader: true,
  UserAvatar: true,
  PendingApprovalsSection: true,
  ChildCalendar: true,
  WishCostEditDialog: true,
  StarCoinSuggestion: true,
  EmptyState: true,
  BabyPageSkeleton: true,
  AiGatedInline: true,
  IIcon: true,
  RouterLink: { template: '<a><slot /></a>' },
  VanCell: {
    props: ['title', 'label', 'value', 'isLink'],
    template:
      '<div class="van-cell"><slot name="icon" /><span class="cell-title">{{ title }}</span><span class="cell-label">{{ label }}</span><span class="cell-value"><slot name="value" /></span><slot name="right-icon" /><slot /></div>',
  },
}

const learningCellMount = (BabyPage: unknown) =>
  shallowMount(BabyPage, {
    global: {
      stubs: babyStubs,
      mocks: { $router: { push: routerPush } },
    },
  })

describe('C18.1 BabyPage learning entry', () => {
  beforeEach(() => {
    routerPush.mockClear()
    window.localStorage.clear()
  })

  it('shows the learning cell with aggregated study minutes on the default all-children tab', async () => {
    const BabyPage = (await import('../src/pages/BabyPage.vue')).default
    const wrapper = learningCellMount(BabyPage)
    await flushPromises()

    const cell = wrapper.find('.learning-entry-cell')
    expect(cell.exists()).toBe(true)
    expect(cell.text()).toContain('baby.learningTab')
    expect((wrapper.vm as unknown as { currentStudyMinutes: number }).currentStudyMinutes).toBe(60)
  })

  it('navigates to /baby/learning when the learning cell is clicked', async () => {
    const BabyPage = (await import('../src/pages/BabyPage.vue')).default
    const wrapper = learningCellMount(BabyPage)
    await flushPromises()

    await wrapper.find('.learning-entry-cell').trigger('click')
    expect(routerPush).toHaveBeenCalledWith('/baby/learning')
  })
})

// ── F4.5: DevicesPage current-device detection ──────────────────────────────

const deviceRows = vi.hoisted(() => ({ value: [] as Array<Record<string, unknown>> }))

vi.mock('@/api/device', () => ({
  listDevices: vi.fn(() => Promise.resolve({ data: deviceRows.value })),
  revokeDevice: vi.fn(() => Promise.resolve()),
  revokeAllDevices: vi.fn(() => Promise.resolve()),
  listFamilyDevices: vi.fn(() => Promise.resolve([])),
}))

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ user: { role: 'member' }, logout: vi.fn() }),
}))

function deviceFixture(id: string, deviceId: string, isCurrent: boolean) {
  return {
    session_id: id,
    device_id: deviceId,
    device_name: 'Mac · Chrome',
    created_at: '2026-12-01T00:00:00Z',
    last_seen_at: '2026-12-11T00:00:00Z',
    expires_at: '2027-01-01T00:00:00Z',
    is_current: isCurrent,
  }
}

describe('F4.5 DevicesPage current device', () => {
  beforeEach(() => {
    document.cookie = 'numina_device_id=; path=/; max-age=0'
    window.localStorage.clear()
    deviceRows.value = []
    routerPush.mockClear()
  })

  async function mountDevices() {
    const DevicesPage = (await import('../src/pages/DevicesPage.vue')).default
    const wrapper = mount(DevicesPage)
    await flushPromises()
    return wrapper
  }

  it('marks the API-reported current device and disables revoking it', async () => {
    deviceRows.value = [deviceFixture('s1', 'dev-a', true), deviceFixture('s2', 'dev-b', false)]
    const wrapper = await mountDevices()

    expect(wrapper.text()).toContain('device.currentDevice')
    const currentCell = wrapper.findAll('.van-cell')[0]
    expect(currentCell.find('.van-tag').exists()).toBe(true)
    const revokeButton = currentCell.findAll('button')[0]
    expect(revokeButton.attributes('disabled')).toBeDefined()
  })

  it('prefers the API current flag over a stored device id', async () => {
    window.localStorage.setItem('numina_device_id', 'dev-a')
    deviceRows.value = [deviceFixture('s1', 'dev-a', false), deviceFixture('s2', 'dev-b', true)]
    const wrapper = await mountDevices()

    const cells = wrapper.findAll('.van-cell')
    expect(cells[0].find('.van-tag').exists()).toBe(false)
    expect(cells[1].find('.van-tag').exists()).toBe(true)
    expect(cells[1].findAll('button')[0].attributes('disabled')).toBeDefined()
  })

  it('falls back to the stored device id when the API does not flag the current session', async () => {
    window.localStorage.setItem('numina_device_id', 'dev-a')
    deviceRows.value = [deviceFixture('s1', 'dev-a', false), deviceFixture('s2', 'dev-b', false)]
    const wrapper = await mountDevices()

    expect(wrapper.text()).toContain('device.currentDevice')
    const currentCell = wrapper.findAll('.van-cell')[0]
    expect(currentCell.findAll('button')[0].attributes('disabled')).toBeDefined()
  })
})

// ── UIQ.5: 44px touch targets (static CSS guards) ────────────────────────────

describe('UIQ.5 touch target sizing', () => {
  it('keeps the liability detail info button at least 44px', () => {
    expect(sfc('src/components/dashboard/OverviewStatCard.vue')).toMatch(
      /\.osc-info-btn\s*\{[^}]*min-height:\s*44px/,
    )
  })

  it('keeps the trend entry at least 44px high', () => {
    expect(sfc('src/components/dashboard/OverviewStatCard.vue')).toMatch(
      /\.trend-entry\s*\{[^}]*min-height:\s*44px/,
    )
  })

  it('keeps view-all links at least 44px high', () => {
    expect(sfc('src/components/dashboard/FocusTop3Card.vue')).toMatch(
      /\.top3-view-all\s*\{[^}]*min-height:\s*44px/,
    )
  })

  it('keeps the asset toolbar selection button at least 44px', () => {
    expect(sfc('src/components/asset/AssetListPanel.vue')).toMatch(
      /\.toolbar-selection-btn\s*\{[^}]*min-height:\s*44px/,
    )
  })

  it('keeps the asset sort trigger at least 44px high', () => {
    expect(sfc('src/components/asset/AssetListPanel.vue')).toMatch(
      /\.sort-trigger\s*\{[^}]*min-height:\s*44px/,
    )
  })

  it('keeps the liability sort button at least 44px high', () => {
    expect(sfc('src/components/liability/LiabilityListPanel.vue')).toMatch(
      /\.sort-btn\s*\{[^}]*min-height:\s*44px/,
    )
  })

  it('keeps the chat card info button at least 44px', () => {
    expect(sfc('src/components/ai/WelcomePage.vue')).toMatch(
      /\.card-info-btn\s*\{[^}]*min-height:\s*44px/,
    )
  })

  it('keeps the chat agent info button at least 44px', () => {
    expect(sfc('src/components/ai-chat/InputBox.vue')).toMatch(
      /\.agent-chat-icon\s*\{[^}]*min-height:\s*44px/,
    )
  })
})

// ── UIQ.8: accessible names and form field identifiers ──────────────────────

describe('UIQ.8 accessibility metadata', () => {
  it('names the report artifact button in assistant messages', async () => {
    const AssistantMessage = (await import('../src/components/chat/AssistantMessage.vue')).default
    const wrapper = mount(AssistantMessage, {
      props: {
        id: 'm1',
        content: 'A long enough assistant answer to render the message actions.',
        phase: 'done',
        displayTime: '12:00',
        artifacts: [{ id: 'a1', title: 'Report', kind: 'report' }],
      },
      global: { stubs: { CopyButton: true, MarkdownContent: true, LiveTimer: true } },
    })

    expect(wrapper.find('.report-artifact-btn').attributes('aria-label')).toBe('aiChat.viewFullReport')
  })

  it('names dashboard icon-only refresh and scroll buttons', () => {
    const narrative = sfc('src/components/dashboard/DashboardNarrativeCard.vue')
    expect(narrative).toMatch(/class="narrative-scroll-to-bottom"[\s\S]{0,120}aria-label/)
    expect(narrative).toMatch(/icon="replay"[\s\S]{0,160}aria-label/)

    const coach = sfc('src/components/dashboard/FinanceCoachCard.vue')
    expect(coach).toMatch(/icon="replay"[\s\S]{0,160}aria-label/)
  })

  it('labels icon-only close controls in settings and notification pages', () => {
    const settings = sfc('src/pages/SettingsPage.vue')
    const notifications = sfc('src/pages/NotificationConfigPage.vue')
    expect(settings.match(/name="cross"[^>]*aria-label/g)?.length).toBe(2)
    expect(notifications.match(/name="cross"[^>]*aria-label/g)?.length).toBe(4)
  })

  it('gives chat and settings form fields an id or name', () => {
    expect(sfc('src/components/ai-chat/InputBox.vue')).toMatch(
      /class="chat-textarea"[\s\S]{0,240}name="chat-message"/,
    )
    expect(sfc('src/components/ai-chat/InputBox.vue')).toMatch(
      /<input[^>]*ref="fileInputRef"[^>]*name=/,
    )
    expect(sfc('src/pages/SettingsPage.vue')).toMatch(
      /v-model="editTitleValue"[\s\S]{0,200}name="family-title"/,
    )
  })
})

// ── i18n warnings from the full sim run ─────────────────────────────────────

const makeI18n = (locale: 'zh-CN' | 'en-US') =>
  createI18n({ legacy: false, locale, messages: { 'zh-CN': zhCN, 'en-US': enUS } })

describe('sim i18n warnings', () => {
  it('renders the @ mention labels without vue-i18n linked-format errors', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const i18n = makeI18n('zh-CN')
      expect(i18n.global.t('reminders.mentionConfig')).toBe('@提及设置')
      expect(i18n.global.t('reminders.mentionConfigTitle')).toBe('@提及设置')
      expect(errorSpy).not.toHaveBeenCalled()
    } finally {
      errorSpy.mockRestore()
    }
  })

  it('translates the asset data availability indicator in both locales', () => {
    const key = 'aiReport.indicatorLabel_asset_data_availability'
    expect(makeI18n('zh-CN').global.t(key)).toBe('资产数据可用性')
    expect(makeI18n('en-US').global.t(key)).toBe('Asset Data Availability')
  })
})
