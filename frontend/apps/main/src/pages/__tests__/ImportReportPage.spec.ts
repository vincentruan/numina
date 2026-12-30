import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const apiMocks = vi.hoisted(() => ({
  getImportHistory: vi.fn(),
  getIsolationReviews: vi.fn(),
  dismissIsolationReview: vi.fn(),
  getPendingStatementDraft: vi.fn(),
  revalidateIsolationReview: vi.fn(),
  getConsentStatus: vi.fn(),
  grantConsent: vi.fn(),
  revokeConsent: vi.fn(),
  collectStatementsNow: vi.fn(),
}))

const vantMocks = vi.hoisted(() => ({
  showToast: vi.fn(),
  showSuccessToast: vi.fn(),
  showFailToast: vi.fn(),
  showConfirmDialog: vi.fn(),
}))

vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) => {
      if (!params) return key
      return key.replace(/\{(\w+)\}/g, (_m, p) => String(params[p] ?? ''))
    },
    locale: { value: 'zh-CN' },
  }),
}))

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn() }),
}))

vi.mock('vant', () => vantMocks)

vi.mock('@/api/importReport', () => ({
  parseFile: vi.fn(),
  confirmImport: vi.fn(),
  rollbackImport: vi.fn(),
  getImportHistory: apiMocks.getImportHistory,
  getIsolationReviews: apiMocks.getIsolationReviews,
  dismissIsolationReview: apiMocks.dismissIsolationReview,
  getPendingStatementDraft: apiMocks.getPendingStatementDraft,
  revalidateIsolationReview: apiMocks.revalidateIsolationReview,
  getConsentStatus: apiMocks.getConsentStatus,
  grantConsent: apiMocks.grantConsent,
  revokeConsent: apiMocks.revokeConsent,
  collectStatementsNow: apiMocks.collectStatementsNow,
}))

import ImportReportPage from '../ImportReportPage.vue'

const vanButtonStub = {
  template: '<button @click="$emit(\'click\')"><slot /></button>',
}

const stubs = {
  PageHeader: true,
  PreviewItem: true,
  'van-button': vanButtonStub,
  'van-icon': true,
  'van-loading': true,
  'van-cell-group': { template: '<div><slot /></div>' },
  'van-cell': true,
  'van-uploader': true,
  'van-empty': true,
  'van-tag': true,
  'van-popup': true,
}

function makeReview(overrides: Record<string, unknown> = {}) {
  return {
    id: '1001',
    source_filename: 'cmb-credit-card-2026-12.pdf',
    file_hash: 'a'.repeat(64),
    bank: '招商银行',
    statement_date: '2026-12-31',
    opening_balance: '0.00',
    closing_balance: '-100.00',
    computed_balance: '-128.40',
    deviation: '-28.40',
    deviation_direction: 'below',
    currency: 'CNY',
    reason: 'unbalanced',
    diagnostic: { reason: 'unbalanced', currency: 'CNY', deviation: '-28.40' },
    status: 'open',
    created_at: '2026-12-31T00:00:00Z',
    ...overrides,
  }
}

function mountPage() {
  return mount(ImportReportPage, { global: { stubs } })
}

describe('ImportReportPage isolation review section', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMocks.getImportHistory.mockResolvedValue([])
    vantMocks.showConfirmDialog.mockResolvedValue(undefined)
  })

  it('renders only open isolation reviews at the top with direction, currency and reason', async () => {
    apiMocks.getIsolationReviews.mockResolvedValue([
      makeReview(),
      makeReview({ id: '1002', source_filename: 'dismissed.pdf', status: 'dismissed' }),
    ])

    const wrapper = mountPage()
    await flushPromises()

    const text = wrapper.text()
    expect(text).toContain('cmb-credit-card-2026-12.pdf')
    expect(text).toContain('importReport.isolationTitle')
    expect(text).toContain('importReport.isolationBelow')
    expect(text).toContain('CNY')
    expect(text).toContain('importReport.isolationReasonUnbalanced')
    expect(text).toContain('importReport.isolationNotImportedHint')
    expect(text).not.toContain('dismissed.pdf')
  })

  it('renders no isolation section when the queue is empty', async () => {
    apiMocks.getIsolationReviews.mockResolvedValue([])

    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('.isolation-section').exists()).toBe(false)
  })

  it('shows an explicit error with retry when loading fails', async () => {
    apiMocks.getIsolationReviews
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce([makeReview()])

    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.text()).toContain('importReport.isolationLoadFailed')
    await wrapper.find('.isolation-error button').trigger('click')
    await flushPromises()

    expect(apiMocks.getIsolationReviews).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('cmb-credit-card-2026-12.pdf')
  })

  it('dismisses a review by string id after confirmation and removes it', async () => {
    apiMocks.getIsolationReviews.mockResolvedValue([makeReview()])
    apiMocks.dismissIsolationReview.mockResolvedValue(makeReview({ status: 'dismissed' }))

    const wrapper = mountPage()
    await flushPromises()
    await wrapper.find('.isolation-card button').trigger('click')
    await flushPromises()

    expect(vantMocks.showConfirmDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'importReport.isolationDismissTitle',
        message: 'importReport.isolationDismissMsg',
      })
    )
    expect(apiMocks.dismissIsolationReview).toHaveBeenCalledWith('1001')
    expect(wrapper.find('.isolation-card').exists()).toBe(false)
  })

  it('renders above, exact and unavailable deviation states and reason labels', async () => {
    apiMocks.getIsolationReviews.mockResolvedValue([
      makeReview({ id: '1', source_filename: 'above.pdf', deviation: '12.00', deviation_direction: 'above' }),
      makeReview({
        id: '2',
        source_filename: 'exact.pdf',
        deviation: '0.00',
        deviation_direction: 'exact',
        reason: 'totals_mismatch',
        diagnostic: { reason: 'totals_mismatch' },
      }),
      makeReview({
        id: '3',
        source_filename: 'missing.pdf',
        deviation: null,
        deviation_direction: null,
        reason: 'missing_balance',
        diagnostic: { reason: 'missing_balance' },
      }),
    ])

    const wrapper = mountPage()
    await flushPromises()

    const text = wrapper.text()
    expect(text).toContain('above.pdf')
    expect(text).toContain('importReport.isolationAbove')
    expect(text).toContain('importReport.isolationExactTotalsMismatch')
    expect(text).toContain('importReport.isolationReasonTotalsMismatch')
    expect(text).toContain('importReport.isolationNoDeviation')
    expect(text).toContain('importReport.isolationReasonMissingBalance')
  })

  it('shows a failure toast when dismissing fails', async () => {
    apiMocks.getIsolationReviews.mockResolvedValue([makeReview()])
    apiMocks.dismissIsolationReview.mockRejectedValue(new Error('boom'))

    const wrapper = mountPage()
    await flushPromises()
    await wrapper.find('.isolation-card button').trigger('click')
    await flushPromises()

    expect(vantMocks.showFailToast).toHaveBeenCalledWith('importReport.isolationDismissFailed')
    expect(wrapper.find('.isolation-card').exists()).toBe(true)
  })
})
