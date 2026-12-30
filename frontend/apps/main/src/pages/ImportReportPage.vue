<template>
  <div class="import-report-page">
    <PageHeader :title="t('importReport.pageTitle')" />

    <!-- Email statement import consent + mailbox onboarding -->
    <div class="consent-section">
      <div class="consent-head">
        <span>{{ t('importReport.emailImportTitle') }}</span>
        <van-tag :type="consentStatus?.active ? 'success' : 'default'">
          {{ consentStatus?.active ? t('importReport.consentActive') : t('importReport.consentInactive') }}
        </van-tag>
      </div>
      <template v-if="consentStatus?.active && consentStatus.lease">
        <p class="consent-meta">
          {{ t('importReport.consentLeaseMeta', { version: consentStatus.lease.agreement_version, expires: consentStatus.lease.expires_at.slice(0, 10) }) }}
        </p>
        <div class="consent-actions">
          <van-button size="small" type="primary" :loading="collecting" @click="handleCollectNow">
            {{ t('importReport.collectNow') }}
          </van-button>
          <van-button size="small" plain type="danger" @click="showRevokeConfirm = true">
            {{ t('importReport.revokeConsent') }}
          </van-button>
        </div>
      </template>
      <template v-else>
        <div v-if="showAgreement" class="agreement-box">
          <p>{{ consentStatus?.agreement.text }}</p>
          <van-field
            v-model="mailboxUsername"
            :label="t('importReport.mailboxAccount')"
            :placeholder="t('importReport.mailboxAccountPlaceholder')"
          />
          <van-field
            v-model="oauthToken"
            :label="t('importReport.oauthToken')"
            :placeholder="t('importReport.oauthTokenPlaceholder')"
            type="password"
          />
          <van-checkbox v-model="agreedToTerms">{{ t('importReport.agreeAgreement') }}</van-checkbox>
          <div class="consent-actions">
            <van-button size="small" type="primary" :loading="granting" @click="handleGrantConsent">
              {{ t('importReport.grantConsent') }}
            </van-button>
            <van-button size="small" plain @click="showAgreement = false">
              {{ t('importReport.cancel') }}
            </van-button>
          </div>
        </div>
        <van-button v-else size="small" plain type="primary" @click="showAgreement = true">
          {{ t('importReport.enableEmailImport') }}
        </van-button>
      </template>
    </div>

    <!-- Balance-gate isolation reviews: pinned at the top, open ones only -->
    <div v-if="isolationLoading || isolationError || openIsolationReviews.length > 0" class="isolation-section">
      <div class="section-header">
        <van-icon name="warning-o" />
        <span>{{ t('importReport.isolationTitle', { count: openIsolationReviews.length }) }}</span>
      </div>
      <van-loading v-if="isolationLoading" size="24px" />
      <van-cell-group v-else-if="isolationError" inset class="isolation-error">
        <span>{{ t('importReport.isolationLoadFailed') }}</span>
        <van-button @click="loadIsolationReviews">{{ t('importReport.isolationRetry') }}</van-button>
      </van-cell-group>
      <van-cell-group v-else inset>
        <div v-for="r in openIsolationReviews" :key="r.id" class="isolation-card">
          <div class="isolation-head">
            <span class="isolation-filename">{{ r.source_filename }}</span>
            <van-button plain @click="handleDismissIsolation(r)">
              {{ t('importReport.isolationDismiss') }}
            </van-button>
          </div>
          <div class="isolation-actions">
            <van-button size="mini" plain type="primary" @click="handleRevalidateIsolation(r)">
              {{ t('importReport.isolationRevalidate') }}
            </van-button>
          </div>
          <p v-if="r.bank || r.statement_date || r.currency" class="isolation-meta">
            {{ [r.bank, r.statement_date, r.currency].filter(Boolean).join(' · ') }}
          </p>
          <p class="isolation-detail">
            {{ t('importReport.isolationBalances', { computed: r.computed_balance ?? '—', closing: r.closing_balance ?? '—', currency: r.currency || '' }) }}
          </p>
          <p class="isolation-deviation">{{ isolationDeviationText(r) }}</p>
          <p class="isolation-reason">{{ isolationReasonText(r) }}</p>
          <p class="isolation-help">{{ t('importReport.isolationNotImportedHint') }}</p>
        </div>
      </van-cell-group>
    </div>

    <!-- Pending statement draft from scheduled collection -->
    <div v-if="pendingStatementDraft && pendingStatementDraft.items.length > 0 && step === 'upload'" class="pending-draft-section">
      <van-cell-group inset>
        <van-cell
          :title="t('importReport.pendingStatementTitle', { count: pendingStatementDraft.items.length })"
          :label="t('importReport.pendingStatementHint')"
          is-link
          @click="loadPendingDraft"
        />
      </van-cell-group>
    </div>

    <!-- Upload step -->
    <div v-if="step === 'upload'" class="upload-section">
      <van-cell-group inset class="upload-card">
        <div class="upload-hint">
          <p class="hint-title">{{ t('importReport.uploadTitle') }}</p>
          <p class="hint-desc">{{ t('importReport.uploadDesc') }}</p>
        </div>
        <van-uploader
          :after-read="handleFileRead"
          :accept="acceptTypes"
          :max-size="25 * 1024 * 1024"
          @oversize="showToast(t('importReport.fileTooLarge'))"
        >
          <van-button icon="plus" type="primary" block>{{ t('importReport.selectFile') }}</van-button>
        </van-uploader>
        <p class="paste-hint">{{ t('importReport.pasteHint') }}</p>
      </van-cell-group>

      <!-- R23: Recent imports history section -->
      <div class="history-section">
        <div class="section-header">
          <span>{{ t('importReport.recentImports') }}</span>
        </div>
        <van-loading v-if="historyLoading" size="24px" />
        <div v-else-if="historyItems.length === 0" class="history-empty">
          <p>{{ t('importReport.noImportHistory') }}</p>
        </div>
        <van-cell-group v-else inset>
          <van-cell
            v-for="h in historyItems"
            :key="h.id"
            :title="h.source_filename"
            :label="formatDate(h.created_at)"
            is-link
            @click="selectedHistory = h; showHistoryDetail = true"
          >
            <template #value>
              <div class="history-meta">
                <van-tag :type="statusTagType(h.status)" size="medium">{{ statusText(h.status) }}</van-tag>
                <span class="history-count">{{ h.item_count }}{{ t('importReport.items') }}</span>
              </div>
            </template>
          </van-cell>
        </van-cell-group>
      </div>
    </div>

    <!-- Parsing step -->
    <div v-if="step === 'parsing'" class="parsing-section">
      <van-loading size="48px" vertical>
        {{ t('importReport.parsing') }}
      </van-loading>
      <p v-if="isLargeFile" class="large-file-hint">{{ t('importReport.largeFileHint') }}</p>
    </div>

    <!-- Preview step -->
    <div v-if="step === 'preview'" class="preview-section">
      <!-- Zero items message (R7a) -->
      <div v-if="editableItems.length === 0" class="empty-result">
        <van-empty :description="preview?.message || t('importReport.noItemsFound')" />
        <van-button type="primary" plain block @click="step = 'upload'">
          {{ t('importReport.reupload') }}
        </van-button>
      </div>

      <template v-else>
        <!-- Summary bar -->
        <div class="preview-summary">
          <span>{{ t('importReport.summaryLine', { total: editableItems.length, assets: assetItems.length, liabilities: liabilityItems.length }) }}</span>
        </div>

        <!-- Duplicate warning banner (R13) -->
        <van-cell-group v-if="duplicateCount > 0" inset class="duplicate-banner">
          <van-icon name="warning-o" />
          <span>{{ t('importReport.duplicateWarning', { count: duplicateCount }) }}</span>
        </van-cell-group>

        <!-- Asset section -->
        <div v-if="assetItems.length > 0" class="model-section">
          <div class="section-header">
            <van-icon name="gold-coin-o" />
            <span>{{ t('importReport.assetSection', { count: assetItems.length }) }}</span>
          </div>
          <PreviewItem
            v-for="item in sortedAssetItems"
            :key="item.temp_id"
            :item="item"
            @update="updateItem"
            @delete="deleteItem"
          />
        </div>

        <!-- Liability section -->
        <div v-if="liabilityItems.length > 0" class="model-section">
          <div class="section-header">
            <van-icon name="bill-o" />
            <span>{{ t('importReport.liabilitySection', { count: liabilityItems.length }) }}</span>
          </div>
          <PreviewItem
            v-for="item in sortedLiabilityItems"
            :key="item.temp_id"
            :item="item"
            @update="updateItem"
            @delete="deleteItem"
          />
        </div>

        <!-- Statement transaction section -->
        <div v-if="statementItems.length > 0" class="model-section">
          <div class="section-header">
            <van-icon name="list" />
            <span>{{ t('importReport.statementSection', { count: statementItems.length }) }}</span>
          </div>
          <PreviewItem
            v-for="item in sortedStatementItems"
            :key="item.temp_id"
            :item="item"
            @update="updateItem"
            @delete="deleteItem"
          />
        </div>

        <!-- Statement transaction section -->
        <div v-if="statementItems.length > 0" class="model-section">
          <div class="section-header">
            <van-icon name="list" />
            <span>{{ t('importReport.statementSection', { count: statementItems.length }) }}</span>
          </div>
          <PreviewItem
            v-for="item in sortedStatementItems"
            :key="item.temp_id"
            :item="item"
            @update="updateItem"
            @delete="deleteItem"
          />
        </div>

        <!-- Action bar -->
        <div class="action-bar">
          <van-button plain @click="step = 'upload'">{{ t('importReport.reupload') }}</van-button>
          <van-button type="primary" :loading="confirming" @click="handleConfirm">
            {{ t('importReport.confirm') }}
          </van-button>
        </div>
      </template>
    </div>

    <!-- Commit results step -->
    <div v-if="step === 'results'" class="results-section">
      <van-cell-group inset class="results-summary">
        <van-cell :title="t('importReport.resultCreated')" :value="String(confirmResult?.created ?? 0)" />
        <van-cell :title="t('importReport.resultUpdated')" :value="String(confirmResult?.updated ?? 0)" />
        <van-cell v-if="(confirmResult?.skipped ?? 0) > 0" :title="t('importReport.resultSkipped')" :value="String(confirmResult?.skipped)" />
      </van-cell-group>

      <van-cell-group inset class="results-list">
        <div
          v-for="r in confirmResult?.items ?? []"
          :key="r.temp_id"
          :class="['result-item', r.status === 'error' ? 'result-error' : '']"
        >
          <van-icon :name="r.status === 'error' ? 'cross' : 'success'" :color="r.status === 'error' ? '#ee0a24' : '#07c160'" />
          <span class="result-name">{{ r.name || r.temp_id }}</span>
          <span v-if="r.error" class="result-error-text">{{ r.error }}</span>
        </div>
      </van-cell-group>

      <div class="action-bar">
        <van-button type="primary" block @click="router.back()">{{ t('importReport.done') }}</van-button>
      </div>
    </div>

    <!-- R23: History detail popup with rollback -->
    <van-popup v-model:show="showHistoryDetail" position="bottom" round :style="{ maxHeight: '70vh' }">
      <div v-if="selectedHistory" class="history-detail">
        <div class="history-detail-header">
          <h3>{{ selectedHistory.source_filename }}</h3>
          <van-tag :type="statusTagType(selectedHistory.status)">{{ statusText(selectedHistory.status) }}</van-tag>
        </div>
        <p class="history-detail-date">{{ formatDate(selectedHistory.created_at) }} · {{ selectedHistory.item_count }}{{ t('importReport.items') }}</p>

        <van-button
          v-if="selectedHistory.can_rollback"
          type="danger"
          plain
          block
          @click="handleRollback"
        >
          {{ t('importReport.rollback') }}
        </van-button>
        <p v-else-if="selectedHistory.status === 'committed'" class="rollback-expired">
          {{ t('importReport.rollbackExpired') }}
        </p>
      </div>
    </van-popup>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { showToast, showSuccessToast, showFailToast } from 'vant'
import type { UploaderFileListItem } from 'vant'
import PageHeader from '@/components/common/PageHeader.vue'
import PreviewItem from '@/components/import/PreviewItem.vue'
import {
  parseFile,
  confirmImport,
  getImportHistory,
  rollbackImport,
  getIsolationReviews,
  dismissIsolationReview,
  getPendingStatementDraft,
  revalidateIsolationReview,
  getConsentStatus,
  grantConsent,
  revokeConsent,
  collectStatementsNow,
} from '@/api/importReport'
import { parseApiDate } from '@/utils/format'
import type {
  ImportPreview,
  ImportPreviewItem,
  ConfirmResponse,
  HistoryItem,
  IsolationReviewItem,
  ConsentStatus,
} from '@/api/importReport'

defineOptions({ name: 'ImportReportPage' })

const { t, locale } = useI18n()
const router = useRouter()

const step = ref<'upload' | 'parsing' | 'preview' | 'results'>('upload')
const preview = ref<ImportPreview | null>(null)
const editableItems = ref<ImportPreviewItem[]>([])
const confirming = ref(false)
const confirmResult = ref<ConfirmResponse | null>(null)
const currentFile = ref<File | null>(null)
const draftId = ref<string | null>(null)

// History state (R23).
const historyItems = ref<HistoryItem[]>([])
const historyLoading = ref(false)
const showHistoryDetail = ref(false)
const selectedHistory = ref<HistoryItem | null>(null)

// Email statement consent & mailbox onboarding.
const consentStatus = ref<ConsentStatus | null>(null)
const showAgreement = ref(false)
const agreedToTerms = ref(false)
const mailboxUsername = ref('')
const oauthToken = ref('')
const granting = ref(false)
const collecting = ref(false)
const showRevokeConfirm = ref(false)
const pendingStatementDraft = ref<ImportPreview | null>(null)

// Balance-gate isolation reviews (R5/R6): pinned at page top, open ones only.
const isolationReviews = ref<IsolationReviewItem[]>([])
const isolationLoading = ref(false)
const isolationError = ref(false)
const openIsolationReviews = computed(() =>
  isolationReviews.value.filter((item) => item.status === 'open')
)

function formatDate(iso: string): string {
  if (!iso) return ''
  const d = parseApiDate(iso)
  if (isNaN(d.getTime())) return iso
  return d.toLocaleDateString(locale.value, { year: 'numeric', month: '2-digit', day: '2-digit' })
}

function statusTagType(status: string): 'default' | 'primary' | 'success' | 'warning' | 'danger' {
  if (status === 'committed') return 'success'
  if (status === 'rolled_back') return 'warning'
  return 'default'
}

function statusText(status: string): string {
  if (status === 'committed') return t('importReport.statusCommitted')
  if (status === 'rolled_back') return t('importReport.statusRolledBack')
  return t('importReport.statusPending')
}

async function loadHistory() {
  historyLoading.value = true
  try {
    historyItems.value = await getImportHistory()
  } catch {
    // Silent fail — history is non-critical.
  } finally {
    historyLoading.value = false
  }
}

async function loadIsolationReviews() {
  isolationLoading.value = true
  isolationError.value = false
  try {
    isolationReviews.value = await getIsolationReviews()
  } catch {
    // Explicit, not silent: an unbalanced statement must never look absent.
    isolationError.value = true
  } finally {
    isolationLoading.value = false
  }
}

function isolationReasonText(review: IsolationReviewItem): string {
  const reason = review.reason ?? ''
  const labels: Record<string, string> = {
    unbalanced: t('importReport.isolationReasonUnbalanced'),
    totals_mismatch: t('importReport.isolationReasonTotalsMismatch'),
    missing_balance: t('importReport.isolationReasonMissingBalance'),
    foreign_currency: t('importReport.isolationReasonForeignCurrency'),
    malformed: t('importReport.isolationReasonMalformed'),
  }
  return labels[reason] || reason || t('importReport.isolationReasonUnbalanced')
}

function isolationDeviationText(review: IsolationReviewItem): string {
  if (!review.deviation) return t('importReport.isolationNoDeviation')
  const magnitude = review.deviation.startsWith('-') ? review.deviation.slice(1) : review.deviation
  if (review.deviation_direction === 'above') {
    return t('importReport.isolationAbove', { amount: magnitude })
  }
  if (review.deviation_direction === 'below') {
    return t('importReport.isolationBelow', { amount: magnitude })
  }
  if (review.deviation_direction === 'exact') {
    if (review.reason === 'totals_mismatch') {
      return t('importReport.isolationExactTotalsMismatch')
    }
    return t('importReport.isolationExact')
  }
  return t('importReport.isolationNoDeviation')
}

async function handleDismissIsolation(review: IsolationReviewItem) {
  const { showConfirmDialog } = await import('vant')
  try {
    await showConfirmDialog({
      title: t('importReport.isolationDismissTitle'),
      message: t('importReport.isolationDismissMsg', { filename: review.source_filename }),
    })
    await dismissIsolationReview(review.id)
    isolationReviews.value = isolationReviews.value.filter((item) => item.id !== review.id)
  } catch (err: unknown) {
    if (err instanceof Error && err.message !== 'cancel') {
      showFailToast(t('importReport.isolationDismissFailed'))
    }
  }
}

async function handleRollback() {
  if (!selectedHistory.value) return
  const { showConfirmDialog } = await import('vant')
  try {
    await showConfirmDialog({
      title: t('importReport.rollbackConfirmTitle'),
      message: t('importReport.rollbackConfirmMsg', {
        filename: selectedHistory.value.source_filename,
        count: selectedHistory.value.item_count,
      }),
    })
    const result = await rollbackImport(selectedHistory.value.id)
    showSuccessToast(t('importReport.rollbackSuccess', { count: result.archived_count }))
    showHistoryDetail.value = false
    loadHistory()
  } catch (err: unknown) {
    // Distinguish user cancellation from real API errors.
    if (err instanceof Error && err.message !== 'cancel') {
      showFailToast(t('importReport.rollbackFailed'))
    }
  }
}

// R1: accepted file types.
const acceptTypes = 'application/pdf,image/png,image/jpeg,.xlsx,.xls,.csv'

const assetItems = computed(() => editableItems.value.filter((i) => i.target_model === 'asset'))
const liabilityItems = computed(() => editableItems.value.filter((i) => i.target_model === 'liability'))
const statementItems = computed(() => editableItems.value.filter((i) => i.target_model === 'statement_transaction'))
const sortedStatementItems = computed(() =>
  [...statementItems.value].sort((a, b) => (a.confidence ?? 0) - (b.confidence ?? 0))
)

// R10: sort low-confidence items to top of each section.
// Unknown confidence (null) defaults to 0 so it surfaces for review.
const sortedAssetItems = computed(() =>
  [...assetItems.value].sort((a, b) => (a.confidence ?? 0) - (b.confidence ?? 0))
)
const sortedLiabilityItems = computed(() =>
  [...liabilityItems.value].sort((a, b) => (a.confidence ?? 0) - (b.confidence ?? 0))
)

const duplicateCount = computed(() =>
  editableItems.value.filter((i) => i.matched_asset_id).length
)

const isLargeFile = computed(() => (currentFile.value?.size ?? 0) > 5 * 1024 * 1024)

function updateItem(tempId: string, updates: Partial<ImportPreviewItem>) {
  const idx = editableItems.value.findIndex((i) => i.temp_id === tempId)
  if (idx >= 0) {
    editableItems.value[idx] = { ...editableItems.value[idx], ...updates }
  }
}

function deleteItem(tempId: string) {
  editableItems.value = editableItems.value.filter((i) => i.temp_id !== tempId)
}

async function handleFileRead(file: UploaderFileListItem | UploaderFileListItem[]) {
  const item = Array.isArray(file) ? file[0] : file
  if (!item.file) return
  currentFile.value = item.file
  await doParse(item.file)
}

async function doParse(file: File) {
  step.value = 'parsing'
  try {
    const result = await parseFile(file)
    preview.value = result
    draftId.value = result.draft_id
    editableItems.value = result.items.map((i) => ({ ...i }))
    step.value = 'preview'
  } catch (err: unknown) {
    step.value = 'upload'
    const axiosErr = err as { response?: { data?: { message?: string } } }
    const msg = axiosErr?.response?.data?.message || t('importReport.parseFailed')
    showFailToast(msg)
  }
}

// R2: clipboard paste handler.
function handlePaste(e: ClipboardEvent) {
  if (step.value !== 'upload') return
  const files = e.clipboardData?.files
  if (!files || files.length === 0) return
  for (const f of files) {
    if (f.type.startsWith('image/')) {
      currentFile.value = f
      doParse(f)
      return
    }
  }
}

async function loadConsentStatus() {
  try {
    consentStatus.value = await getConsentStatus()
  } catch {
    consentStatus.value = null
  }
}

async function loadPendingDraft() {
  try {
    pendingStatementDraft.value = await getPendingStatementDraft()
  } catch {
    pendingStatementDraft.value = null
  }
}

async function handleGrantConsent() {
  const status = consentStatus.value
  if (!status || !agreedToTerms.value || !mailboxUsername.value.trim() || !oauthToken.value.trim()) {
    showFailToast(t('importReport.consentFormIncomplete'))
    return
  }
  granting.value = true
  try {
    await grantConsent({
      agreed: true,
      agreement_version: status.agreement.version,
      agreement_text_hash: status.agreement.text_hash,
      scope: {
        mailbox_source: [mailboxUsername.value.trim()],
        data_categories: ['statements'],
      },
      read_only_oauth_token: oauthToken.value.trim(),
      read_only_scope: true,
    })
    showSuccessToast(t('importReport.consentGranted'))
    showAgreement.value = false
    oauthToken.value = ''
    await loadConsentStatus()
  } catch {
    showFailToast(t('importReport.consentFailed'))
  } finally {
    granting.value = false
  }
}

async function handleRevokeConsent() {
  try {
    await revokeConsent()
    showSuccessToast(t('importReport.consentRevoked'))
    showRevokeConfirm.value = false
    await loadConsentStatus()
  } catch {
    showFailToast(t('importReport.consentFailed'))
  }
}

async function handleCollectNow() {
  collecting.value = true
  try {
    const outcome = await collectStatementsNow()
    if (outcome.staged) {
      showSuccessToast(t('importReport.collectSuccess'))
      await loadPendingDraft()
    } else {
      showToast(t('importReport.collectNothing', { reason: outcome.reason }))
    }
    await loadIsolationReviews()
  } catch {
    showFailToast(t('importReport.collectFailed'))
  } finally {
    collecting.value = false
  }
}

async function handleRevalidateIsolation(review: IsolationReviewItem) {
  try {
    const outcome = await revalidateIsolationReview(review.id)
    if (outcome.revalidated) {
      showSuccessToast(t('importReport.isolationRevalidated'))
      await loadPendingDraft()
    } else {
      showToast(t('importReport.isolationStillUnbalanced'))
    }
    await loadIsolationReviews()
  } catch {
    showFailToast(t('importReport.isolationRevalidateFailed'))
  }
}

onMounted(() => {
  document.addEventListener('paste', handlePaste)
  loadHistory()
  loadIsolationReviews()
  loadConsentStatus()
  loadPendingDraft()
})
onUnmounted(() => {
  document.removeEventListener('paste', handlePaste)
})

async function handleConfirm() {
  confirming.value = true
  try {
    const result = await confirmImport(editableItems.value, draftId.value)
    confirmResult.value = result
    step.value = 'results'
    showSuccessToast(t('importReport.importSuccess', { update: result.updated, create: result.created }))
  } catch {
    showFailToast(t('importReport.importFailed'))
  } finally {
    confirming.value = false
  }
}
</script>

<style scoped>

.isolation-section {
  padding: 12px 16px 0;
}
.isolation-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px;
  gap: 12px;
}
.isolation-card {
  padding: 12px 16px;
  border-bottom: 1px solid var(--van-border-color, #ebedf0);
}
.isolation-card:last-child {
  border-bottom: none;
}
.isolation-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.isolation-filename {
  font-weight: 600;
  word-break: break-all;
}
.isolation-meta,
.isolation-detail,
.isolation-deviation,
.isolation-reason,
.isolation-help {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--van-text-color-2, #646566);
}
.isolation-deviation {
  color: var(--van-danger-color, #ee0a24);
}
.isolation-help {
  font-size: 12px;
}

.import-report-page {
  min-height: 100vh;
  background: var(--van-background);
  padding-bottom: calc(60px + env(safe-area-inset-bottom));
}
.upload-section,
.parsing-section,
.preview-section,
.results-section {
  padding: 16px;
}
.upload-card {
  padding: 24px 16px;
}
.upload-hint {
  text-align: center;
  margin-bottom: 20px;
}
.hint-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 8px;
}
.hint-desc {
  font-size: 13px;
  color: var(--van-text-color-2);
  line-height: 1.5;
}
.paste-hint {
  text-align: center;
  font-size: 12px;
  color: var(--van-text-color-3);
  margin-top: 12px;
}
.parsing-section {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  min-height: 60vh;
}
.large-file-hint {
  margin-top: 12px;
  font-size: 13px;
  color: var(--van-text-color-2);
}
.empty-result {
  padding: 40px 16px;
  text-align: center;
}
.preview-summary {
  padding: 8px 16px;
  font-size: 14px;
  color: var(--van-text-color-2);
}
.duplicate-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  margin-bottom: 8px;
  background: var(--van-warning-color-light, #fffbe6);
  border-radius: 8px;
  font-size: 13px;
  color: var(--van-warning-color, #ff976a);
}
.model-section {
  margin-bottom: 12px;
}
.section-header {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 16px;
  font-size: 14px;
  font-weight: 600;
  color: var(--van-text-color);
}
.action-bar {
  display: flex;
  gap: 12px;
  padding: 16px;
  position: sticky;
  bottom: 0;
  background: var(--van-background);
}
.action-bar .van-button {
  flex: 1;
}
.results-summary {
  margin-bottom: 12px;
}
.result-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--van-border-color);
}
.result-item.result-error {
  background: var(--van-danger-color-light, #fff0f0);
}
.result-name {
  flex: 1;
  font-size: 14px;
}
.result-error-text {
  font-size: 12px;
  color: var(--van-danger-color, #ee0a24);
}
.history-section {
  margin-top: 16px;
}
.history-section .section-header {
  padding: 8px 16px;
}
.history-empty {
  padding: 24px 16px;
  text-align: center;
  color: var(--van-text-color-3);
  font-size: 13px;
}
.history-detail {
  padding: 16px;
}
.history-detail-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12px;
}
.history-detail-header h3 {
  margin: 0;
  font-size: 16px;
}
.history-detail-date {
  font-size: 13px;
  color: var(--van-text-color-2);
  margin-bottom: 16px;
}
.history-meta {
  display: flex;
  align-items: center;
  gap: 8px;
}
.history-count {
  font-size: 12px;
  color: var(--van-text-color-2);
}
.rollback-expired {
  font-size: 12px;
  color: var(--van-text-color-3);
  text-align: center;
  margin-top: 8px;
}
</style>

.consent-section {
  padding: 12px 16px 0;
}
.consent-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 14px;
  font-weight: 600;
}
.consent-meta {
  font-size: 12px;
  color: var(--text-secondary);
  margin: 8px 0;
}
.consent-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}
.agreement-box {
  margin-top: 10px;
  padding: 12px;
  border-radius: 8px;
  background: var(--card-bg);
  font-size: 12px;
  line-height: 1.6;
  max-height: 50vh;
  overflow-y: auto;
}
.agreement-box p {
  margin: 0 0 10px;
  white-space: pre-wrap;
}
.pending-draft-section {
  padding: 12px 16px 0;
}
.isolation-actions {
  display: flex;
  gap: 6px;
}
