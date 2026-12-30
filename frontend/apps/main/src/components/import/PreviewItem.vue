<template>
  <div :class="['preview-item', lowConfidence ? 'low-confidence' : '', item.warning ? 'has-warning' : '']">
    <!-- Confidence indicator (R10) -->
    <div class="item-header">
      <van-tag :color="confidenceColor" :text-color="confidenceTextColor" class="confidence-tag">
        <van-icon :name="confidenceIcon" size="12" />
        {{ confidenceLabel }}
      </van-tag>
      <van-button
        size="mini"
        icon="delete-o"
        plain
        type="danger"
        @click="$emit('delete', item.temp_id)"
      />
    </div>

    <!-- Name (always editable) -->
    <van-field
      :model-value="item.name"
      :label="t('importReport.name')"
      :placeholder="t('importReport.name')"
      @update:model-value="(v: string) => emit('update', item.temp_id, { name: v })"
    />

    <!-- Target model switch (R9) -->
    <van-field
      :model-value="modelLabel"
      is-link
      readonly
      :label="t('importReport.targetModel')"
      @click="showModelPicker = true"
    />

    <!-- Asset-specific fields -->
    <template v-if="item.target_model === 'asset'">
      <!-- Financial asset fields -->
      <template v-if="item.asset_type === 'financial'">
        <van-field
          :model-value="item.current_value ?? undefined"
          :label="t('importReport.currentValue')"
          type="number"
          inputmode="decimal"
          :placeholder="t('importReport.enterValue')"
          @update:model-value="(v: string) => emit('update', item.temp_id, { current_value: safeNumber(v) })"
        />
      </template>
      <!-- Physical asset (shopping receipt) fields -->
      <template v-if="item.asset_type === 'physical'">
        <van-field
          :model-value="item.purchase_price ?? undefined"
          :label="t('importReport.purchasePrice')"
          type="number"
          inputmode="decimal"
          :placeholder="t('importReport.enterValue')"
          @update:model-value="(v: string) => emit('update', item.temp_id, { purchase_price: safeNumber(v) })"
        />
        <van-field
          :model-value="item.source_platform ?? ''"
          :label="t('importReport.sourcePlatform')"
          :placeholder="t('importReport.enterValue')"
          @update:model-value="(v: string) => emit('update', item.temp_id, { source_platform: v })"
        />
        <van-field
          :model-value="item.purchase_date ?? ''"
          :label="t('importReport.purchaseDateField')"
          type="date"
          :placeholder="t('importReport.enterValue')"
          @update:model-value="(v: string) => emit('update', item.temp_id, { purchase_date: v })"
        />
      </template>
      <van-field
        :model-value="item.asset_type === 'financial' ? t('importReport.financial') : t('importReport.physical')"
        is-link
        readonly
        :label="t('importReport.assetType')"
        @click="showAssetTypePicker = true"
      />
      <van-field
        :model-value="item.currency"
        :label="t('importReport.currency')"
        :placeholder="'CNY'"
        @update:model-value="(v: string) => emit('update', item.temp_id, { currency: v })"
      />
    </template>

    <!-- Liability-specific fields -->
    <template v-if="item.target_model === 'liability'">
      <van-field
        :model-value="item.original_amount ?? undefined"
        :label="t('importReport.originalAmount')"
        type="number"
        inputmode="decimal"
        :placeholder="t('importReport.enterValue')"
        @update:model-value="(v: string) => emit('update', item.temp_id, { original_amount: safeNumber(v) })"
      />
      <van-field
        :model-value="item.remaining_amount ?? undefined"
        :label="t('importReport.remainingAmount')"
        type="number"
        inputmode="decimal"
        :placeholder="t('importReport.enterValue')"
        @update:model-value="(v: string) => emit('update', item.temp_id, { remaining_amount: safeNumber(v) })"
      />
      <van-field
        :model-value="item.monthly_payment ?? undefined"
        :label="t('importReport.monthlyPayment')"
        type="number"
        inputmode="decimal"
        :placeholder="t('importReport.enterValue')"
        @update:model-value="(v: string) => emit('update', item.temp_id, { monthly_payment: safeNumber(v) })"
      />
      <van-field
        :model-value="item.interest_rate ?? undefined"
        :label="t('importReport.interestRate')"
        type="number"
        inputmode="decimal"
        :placeholder="t('importReport.enterValue')"
        @update:model-value="(v: string) => emit('update', item.temp_id, { interest_rate: safeNumber(v) })"
      />
      <van-field
        :model-value="item.currency"
        :label="t('importReport.currency')"
        :placeholder="'CNY'"
        @update:model-value="(v: string) => emit('update', item.temp_id, { currency: v })"
      />
    </template>

    <!-- Matched asset info -->
    <div v-if="item.matched_asset_name" class="item-meta">
      <van-tag type="primary">{{ t('importReport.actionUpdate') }}</van-tag>
      <span class="matched-name">→ {{ item.matched_asset_name }}</span>
    </div>

    <!-- Warning -->
    <div v-if="item.warning" class="item-meta">
      <span class="warning-text">{{ t('importReport.warningAmountMissing') }}</span>
    </div>

    <!-- Statement transaction fields + orthogonal cost tags -->
    <template v-if="item.target_model === 'statement_transaction'">
      <van-field
        :model-value="item.bank ?? ''"
        :label="t('importReport.statementBank')"
        @update:model-value="(v: string) => emit('update', item.temp_id, { bank: v })"
      />
      <van-field
        :model-value="item.posting_date ?? ''"
        :label="t('importReport.statementPostingDate')"
        type="date"
        @update:model-value="(v: string) => emit('update', item.temp_id, { posting_date: v })"
      />
      <van-field
        :model-value="item.amount ?? ''"
        :label="t('importReport.statementAmount')"
        inputmode="decimal"
        @update:model-value="(v: string) => emit('update', item.temp_id, { amount: v })"
      />
      <div class="cost-tag-section">
        <div class="cost-tag-label">{{ t('importReport.costTags') }}</div>
        <div class="cost-tag-options">
          <van-checkbox
            v-for="label in COST_TAG_LABELS"
            :key="label"
            :model-value="selectedCostTags.includes(label)"
            @update:model-value="(checked: boolean) => toggleCostTag(label, checked)"
          >
            {{ label }}
          </van-checkbox>
        </div>
        <div v-if="item.cost_tag_scores" class="cost-tag-scores">
          <span v-for="(score, label) in item.cost_tag_scores" :key="label">
            {{ label }}: {{ Math.round(score * 100) }}%
          </span>
        </div>
      </div>
      <van-tag v-if="item.is_duplicate" type="warning">{{ t('importReport.duplicateRow') }}</van-tag>
    </template>

    <!-- Model picker popup -->
    <van-popup v-model:show="showModelPicker" position="bottom" round destroy-on-close>
      <van-picker
        :columns="modelColumns"
        @confirm="onModelConfirm"
        @cancel="showModelPicker = false"
      />
    </van-popup>

    <!-- Asset type picker popup -->
    <van-popup v-model:show="showAssetTypePicker" position="bottom" round destroy-on-close>
      <van-picker
        :columns="assetTypeColumns"
        @confirm="onAssetTypeConfirm"
        @cancel="showAssetTypePicker = false"
      />
    </van-popup>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { COST_TAG_LABELS, type CostTagLabel, type ImportPreviewItem } from '@/api/importReport'

const props = defineProps<{ item: ImportPreviewItem }>()
const emit = defineEmits<{
  update: [tempId: string, updates: Partial<ImportPreviewItem>]
  delete: [tempId: string]
}>()

const { t } = useI18n()

const showModelPicker = ref(false)
const showAssetTypePicker = ref(false)

// Safe numeric field conversion — prevents NaN from reaching the backend.
function safeNumber(v: string): number | null {
  if (v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

// Confidence indicator (R10).
const lowConfidence = computed(() => (props.item.confidence ?? 0) < 0.6)
const confidenceColor = computed(() => {
  const c = props.item.confidence ?? 0
  if (c >= 0.8) return '#07c160'
  if (c >= 0.6) return '#ff976a'
  return '#ee0a24'
})
const confidenceTextColor = computed(() => '#fff')
const confidenceIcon = computed(() => {
  const c = props.item.confidence ?? 0
  if (c >= 0.8) return 'success'
  if (c >= 0.6) return 'warning-o'
  return 'cross'
})
const confidenceLabel = computed(() => {
  const c = props.item.confidence
  if (c == null) return t('importReport.confidenceUnknown')
  if (c >= 0.8) return t('importReport.confidenceHigh')
  if (c >= 0.6) return t('importReport.confidenceMedium')
  return t('importReport.confidenceLow')
})

const selectedCostTags = computed<CostTagLabel[]>(() =>
  props.item.cost_tag
    .map((entry) => (typeof entry === 'string' ? entry : entry.tag))
    .filter((tag): tag is CostTagLabel => (COST_TAG_LABELS as readonly string[]).includes(tag))
)

function toggleCostTag(label: CostTagLabel, checked: boolean) {
  const next = checked
    ? [...selectedCostTags.value, label]
    : selectedCostTags.value.filter((tag) => tag !== label)
  const canonical = COST_TAG_LABELS.filter((tag) => next.includes(tag))
  const scores = props.item.cost_tag_scores ?? Object.fromEntries(
    COST_TAG_LABELS.map((tag) => [tag, 0])
  )
  emit('update', props.item.temp_id, {
    cost_tag: canonical.map((tag, index) => ({
      tag,
      priority: index + 1,
      confidence: scores[tag] ?? 0,
    })),
    cost_tag_scores: {
      ...scores,
      [label]: checked ? Math.max(scores[label] ?? 0, 0.8) : 0,
    },
  })
}

const modelLabel = computed(() =>
  props.item.target_model === 'asset'
    ? t('importReport.asset')
    : props.item.target_model === 'liability'
      ? t('importReport.liability')
      : t('importReport.statement')
)

const modelColumns = computed(() => [
  { text: t('importReport.asset'), value: 'asset' },
  { text: t('importReport.liability'), value: 'liability' },
  { text: t('importReport.statement'), value: 'statement_transaction' },
])

const assetTypeColumns = computed(() => [
  { text: t('importReport.financial'), value: 'financial' },
  { text: t('importReport.physical'), value: 'physical' },
])

function onModelConfirm({ selectedValues }: { selectedValues: string[] }) {
  const newModel = selectedValues[0] as 'asset' | 'liability' | 'statement_transaction'
  if (newModel === props.item.target_model) {
    showModelPicker.value = false
    return
  }
  // R9: on model switch, preserve name + currency, reset model-specific fields.
  const updates: Partial<ImportPreviewItem> = {
    target_model: newModel,
    action: 'create',
    matched_asset_id: null,
    matched_asset_name: null,
  }
  if (newModel === 'statement_transaction') {
    updates.cost_tag = []
    updates.cost_tag_scores = null
    updates.is_duplicate = false
  } else if (newModel === 'asset') {
    updates.original_amount = null
    updates.remaining_amount = null
    updates.monthly_payment = null
    updates.interest_rate = null
    updates.liability_category = null
  } else {
    updates.asset_type = ''
    updates.category_hint = ''
    updates.current_value = null
    updates.purchase_price = null
    updates.source_platform = null
    updates.purchase_date = null
    updates.quantity = null
  }
  emit('update', props.item.temp_id, updates)
  showModelPicker.value = false
}

function onAssetTypeConfirm({ selectedValues }: { selectedValues: string[] }) {
  emit('update', props.item.temp_id, { asset_type: selectedValues[0] })
  showAssetTypePicker.value = false
}
</script>

<style scoped>
.preview-item {
  background: var(--card-bg, var(--van-background-2));
  border-radius: 8px;
  margin: 0 12px 8px;
  padding: 8px 0;
}
.preview-item.low-confidence {
  border-left: 3px solid var(--van-danger-color, #ee0a24);
}
.preview-item.has-warning {
  border-left: 3px solid var(--van-warning-color, #ff976a);
}
.item-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 12px 8px;
}
.confidence-tag {
  font-size: 11px;
}
.item-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 12px;
  font-size: 12px;
}
.matched-name {
  color: var(--van-text-color-2);
}
.warning-text {
  color: var(--van-warning-color, #ff976a);
}
</style>

<style scoped>
.cost-tag-section {
  padding: 10px 0;
  border-top: 1px solid var(--van-border-color, #ebedf0);
}
.cost-tag-label {
  font-size: 13px;
  color: var(--van-text-color-2, #646566);
  margin-bottom: 8px;
}
.cost-tag-options {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
}
.cost-tag-scores {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 8px;
  font-size: 11px;
  color: var(--van-text-color-2, #646566);
}
</style>
