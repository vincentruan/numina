import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockPost } = vi.hoisted(() => ({ mockPost: vi.fn() }))
vi.mock('@/api/index', () => ({ default: { post: mockPost } }))

import { confirmImport } from '../importReport'
import type { CostTagItem, ImportPreviewItem } from '../importReport'

function makePreviewItem(
  overrides: Partial<ImportPreviewItem> = {},
): ImportPreviewItem {
  return {
    temp_id: 'tmp_1',
    name: '星巴克',
    target_model: 'statement_transaction',
    asset_type: '',
    category_hint: '',
    current_value: null,
    purchase_price: null,
    currency: 'CNY',
    quantity: null,
    notes: null,
    source_platform: null,
    purchase_date: null,
    matched_asset_id: null,
    matched_asset_name: null,
    action: 'create',
    warning: null,
    confidence: null,
    original_amount: null,
    remaining_amount: null,
    monthly_payment: null,
    interest_rate: null,
    liability_category: null,
    bank: '招商银行',
    posting_date: '2026-11-03',
    amount: '-58.40',
    counterparty: '星巴克咖啡',
    is_duplicate: false,
    cost_tag: [],
    cost_tag_scores: null,
    ...overrides,
  }
}

describe('importReport cost-tag contract', () => {
  beforeEach(() => {
    mockPost.mockReset()
  })

  it('accepts structured entries, legacy labels, and scores in the type contract', () => {
    const entry: CostTagItem = {
      tag: '生存成本：体面活着的底线',
      priority: 1,
      confidence: 0.9,
    }
    const structured: ImportPreviewItem['cost_tag'] = [entry]
    const legacy: ImportPreviewItem['cost_tag'] = ['浪费成本：为情绪买单']
    const scores: ImportPreviewItem['cost_tag_scores'] = {
      '生存成本：体面活着的底线': 0.9,
      '投资成本：未来能变现的种子': 0.1,
      '浪费成本：为情绪买单': 0.6,
    }

    expect(structured).toHaveLength(1)
    expect(entry.priority).toBe(1)
    expect(legacy).toEqual(['浪费成本：为情绪买单'])
    expect(Object.keys(scores ?? {})).toHaveLength(3)
  })

  it('confirmImport forwards the cost-tag dimension unchanged', async () => {
    mockPost.mockResolvedValue({
      data: { updated: 0, created: 1, skipped: 0, items: [] },
    })
    const items = [
      makePreviewItem({
        temp_id: 'tmp_1',
        cost_tag: [
          { tag: '生存成本：体面活着的底线', priority: 1, confidence: 0.9 },
        ],
        cost_tag_scores: { '生存成本：体面活着的底线': 0.9 },
      }),
    ]

    await confirmImport(items, 'draft-1')

    expect(mockPost).toHaveBeenCalledWith(
      '/import/confirm',
      expect.objectContaining({ items, draft_id: 'draft-1' }),
    )
  })
})
