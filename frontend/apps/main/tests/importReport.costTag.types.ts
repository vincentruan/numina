/**
 * Compile-time contract checks for the cost-tag dimension on ImportPreviewItem.
 * This file is included by tsconfig.vitest.json so `pnpm run typecheck:test`
 * enforces the annotations (spec files themselves are typecheck-excluded).
 */
import type { CostTagItem, ImportPreviewItem } from '@/api/importReport'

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

const statementItem: ImportPreviewItem = {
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
  cost_tag: structured,
  cost_tag_scores: scores,
}

export { entry, structured, legacy, scores, statementItem }
