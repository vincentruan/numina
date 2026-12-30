import http from './index'

export interface CostTagItem {
  tag: string
  priority: number
  confidence: number
}

export interface ImportPreviewItem {
  temp_id: string
  name: string
  target_model: 'asset' | 'liability' | 'statement_transaction'
  asset_type: string
  category_hint: string
  current_value: number | null
  purchase_price: number | null  // Shopping receipt: purchase price
  currency: string
  quantity: number | null
  notes: string | null
  source_platform: string | null  // Shopping receipt: platform name (闲鱼/淘宝 etc.)
  purchase_date: string | null    // Shopping receipt: purchase date YYYY-MM-DD
  matched_asset_id: string | null
  matched_asset_name: string | null
  action: 'update' | 'create'
  warning: string | null
  confidence: number | null
  // Liability-specific fields
  original_amount: number | null
  remaining_amount: number | null
  monthly_payment: number | null
  interest_rate: number | null
  liability_category: string | null
  // Statement transaction fields (target_model === 'statement_transaction')
  bank: string | null
  posting_date: string | null
  amount: string | null
  counterparty: string | null
  is_duplicate: boolean
  // Orthogonal cost-tag dimension (statement transactions)
  cost_tag: Array<CostTagItem | string>
  cost_tag_scores: Record<string, number> | null
}

export interface ImportPreview {
  source: string
  report_date: string | null
  items: ImportPreviewItem[]
  message: string | null
  draft_id: string | null
}

export interface ConfirmResultItem {
  temp_id: string
  status: 'created' | 'updated' | 'skipped' | 'error'
  id: string | null
  name: string | null
  error: string | null
}

export interface ConfirmResponse {
  updated: number
  created: number
  skipped: number
  items: ConfirmResultItem[]
}

export interface HistoryItem {
  id: string
  source_filename: string
  source_format: string
  status: 'pending' | 'committed' | 'rolled_back'
  item_count: number
  created_at: string
  can_rollback: boolean
}

export async function parseFile(file: File): Promise<ImportPreview> {
  const form = new FormData()
  form.append('file', file)
  const resp = await http.post<ImportPreview>('/import/parse', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120000, // AI parsing can take up to 2 minutes for large files
  })
  return resp.data
}

export async function confirmImport(
  items: ImportPreviewItem[],
  draftId?: string | null
): Promise<ConfirmResponse> {
  const resp = await http.post<ConfirmResponse>('/import/confirm', {
    items,
    draft_id: draftId,
  })
  return resp.data
}

export async function getImportHistory(): Promise<HistoryItem[]> {
  const resp = await http.get<HistoryItem[]>('/import/history')
  return resp.data
}

export async function rollbackImport(draftId: string): Promise<{ status: string; archived_count: number; draft_id: string }> {
  const resp = await http.post(`/import/rollback/${draftId}`)
  return resp.data
}

export type IsolationReason =
  | 'unbalanced'
  | 'totals_mismatch'
  | 'missing_balance'
  | 'foreign_currency'
  | 'malformed'

export interface IsolationReviewItem {
  id: string
  source_filename: string
  file_hash: string
  bank: string | null
  statement_date: string | null
  opening_balance: string | null
  closing_balance: string | null
  computed_balance: string | null
  deviation: string | null
  deviation_direction: 'above' | 'below' | 'exact' | null
  currency: string | null
  reason: IsolationReason | null
  diagnostic: Record<string, unknown> | null
  status: 'open' | 'dismissed' | string
  created_at: string
}

export async function getIsolationReviews(): Promise<IsolationReviewItem[]> {
  const resp = await http.get<IsolationReviewItem[]>('/import/isolation')
  return resp.data
}

export async function getPendingStatementDraft(): Promise<ImportPreview> {
  const resp = await http.get<ImportPreview>('/import/drafts/pending')
  return resp.data
}

export async function revalidateIsolationReview(
  id: string
): Promise<{ revalidated: boolean; reason?: string; draft_id?: string }> {
  const resp = await http.post(`/import/isolation/${id}/revalidate`)
  return resp.data
}

export interface ConsentAgreement {
  version: string
  text: string
  text_hash: string
}

export interface ConsentLease {
  id: string
  agreement_version: string
  agreement_text_hash: string
  scope: Record<string, string[]>
  expires_at: string
  status: string
  read_only_scope: boolean
  revoked_at: string | null
  created_at: string | null
}

export interface ConsentStatus {
  agreement: ConsentAgreement
  active: boolean
  lease: ConsentLease | null
}

export async function getConsentStatus(): Promise<ConsentStatus> {
  const resp = await http.get<ConsentStatus>('/consent')
  return resp.data
}

export async function grantConsent(payload: {
  agreed: boolean
  agreement_version: string
  agreement_text_hash: string
  scope: Record<string, string[]>
  read_only_oauth_token: string
  read_only_scope: boolean
}): Promise<ConsentLease> {
  const resp = await http.post<ConsentLease>('/consent/grant', payload)
  return resp.data
}

export async function revokeConsent(): Promise<ConsentLease> {
  const resp = await http.post<ConsentLease>('/consent/revoke')
  return resp.data
}

export async function collectStatementsNow(): Promise<{
  staged: boolean
  reason: string
}> {
  const resp = await http.post('/consent/collect')
  return resp.data
}

export const COST_TAG_LABELS = [
  '生存成本：体面活着的底线',
  '投资成本：未来能变现的种子',
  '浪费成本：为情绪买单',
] as const

export type CostTagLabel = (typeof COST_TAG_LABELS)[number]

export async function dismissIsolationReview(id: string): Promise<IsolationReviewItem> {
  const resp = await http.patch<IsolationReviewItem>(`/import/isolation/${id}`, { status: 'dismissed' })
  return resp.data
}
