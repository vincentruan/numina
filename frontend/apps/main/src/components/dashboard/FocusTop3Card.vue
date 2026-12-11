<template>
  <div class="focus-top3-card">
    <van-tabs v-model:active="activeTab" shrink class="top3-tabs">
      <!-- 资产 tab: top 3 by current value -->
      <van-tab name="assets">
        <template #title>
          <div class="tab-title">
            <van-icon name="gold-coin-o" />
            <span>{{ t('nav.assets') }}</span>
          </div>
        </template>
        <div class="top3-body">
          <van-skeleton v-if="assetLoading" :row="3" animate data-test="assets-skeleton" />
          <van-empty v-else-if="topAssets.length === 0" :description="t('dashboard.emptyState.noAssets')" image-size="60" />
          <template v-else>
            <AssetListItem
              v-for="asset in topAssets"
              :key="asset.id"
              :asset="asset"
              @click="$router.push(`/assets/${asset.id}`)"
            />
          </template>
          <router-link :to="{ path: '/finance', query: { tab: 'assets' } }" class="top3-view-all" data-test="view-all-assets">
            {{ t('financeHub.viewAll') }} ›
          </router-link>
        </div>
      </van-tab>

      <!-- 负债 tab: top 3 by interest rate -->
      <van-tab name="liabilities">
        <template #title>
          <div class="tab-title">
            <van-icon name="bill-o" />
            <span>{{ t('nav.liabilities') }}</span>
          </div>
        </template>
        <div class="top3-body">
          <van-skeleton v-if="liabilityLoading" :row="3" animate data-test="liabilities-skeleton" />
          <button v-else-if="liabilityError" class="top3-retry" data-test="liabilities-retry" @click="retryLiabilities">
            {{ t('financeHub.retry') }}
          </button>
          <van-empty v-else-if="topLiabilities.length === 0" :description="t('focusTop3.noLiabilities')" image-size="60" />
          <template v-else>
            <div
              v-for="liability in topLiabilities"
              :key="liability.id"
              class="top3-liability"
              :class="{ 'top3-liability--highrate': isHighInterest(liability) }"
              role="button"
              tabindex="0"
              :aria-label="liabilityAria(liability)"
              @click="$router.push(`/liabilities/${liability.id}`)"
              @keydown.enter="$router.push(`/liabilities/${liability.id}`)"
            >
              <div class="top3-liability-head">
                <span class="top3-liability-name">{{ liability.name }}</span>
                <span
                  v-if="isHighInterest(liability)"
                  class="top3-liability-tag"
                  :aria-label="t('focusTop3.liabilityHighRate')"
                >
                  <van-icon name="warning-o" />{{ t('focusTop3.liabilityHighRate') }}
                </span>
                <span class="top3-liability-rate">{{ formatRate(liability.interest_rate) }}</span>
              </div>
              <div class="top3-progress-track" :aria-hidden="true">
                <div class="top3-progress-fill top3-progress-fill--debt" :style="{ width: `${liabilityProgress(liability)}%` }" />
              </div>
              <div class="top3-liability-foot">
                <span class="top3-liability-paid">
                  {{ t('focusTop3.liabilityPaid') }}
                  <MoneyDisplay :amount="paidAmount(liability)" />
                </span>
                <MoneyDisplay :amount="Number(liability.remaining_amount ?? 0)" class="top3-liability-amount" />
              </div>
              <div class="top3-liability-meta">
                <span v-if="liabilityProgress(liability) >= 100">{{ t('focusTop3.liabilityCleared') }}</span>
                <span v-else-if="liability.monthly_payment && monthsToClear(liability) > 0">
                  {{ t('focusTop3.liabilityMonthsToClear', { months: monthsToClear(liability) }) }}
                </span>
              </div>
            </div>
          </template>
          <router-link :to="{ path: '/finance', query: { tab: 'liabilities' } }" class="top3-view-all" data-test="view-all-liabilities">
            {{ t('financeHub.viewAll') }} ›
          </router-link>
        </div>
      </van-tab>

      <!-- 心愿 tab: top 3 by nearest target_date (no-target_date excluded) -->
      <van-tab name="wishes">
        <template #title>
          <div class="tab-title">
            <van-icon name="gift-o" />
            <span>{{ t('nav.wishes') }}</span>
          </div>
        </template>
        <div class="top3-body">
          <van-skeleton v-if="wishLoading" :row="3" animate data-test="wishes-skeleton" />
          <button v-else-if="wishError" class="top3-retry" data-test="wishes-retry" @click="retryWishes">
            {{ t('financeHub.retry') }}
          </button>
          <van-empty v-else-if="topWishes.length === 0" :description="t('focusTop3.noWishes')" image-size="60" />
          <template v-else>
            <div
              v-for="wish in topWishes"
              :key="wish.id"
              class="top3-wish"
              :class="wishStatusClass(wish)"
              role="button"
              tabindex="0"
              :aria-label="wishAria(wish)"
              @click="$router.push(`/wishes/${wish.id}`)"
              @keydown.enter="$router.push(`/wishes/${wish.id}`)"
            >
              <div class="top3-wish-ring" :aria-hidden="true">
                <svg viewBox="0 0 36 36" class="top3-ring-svg">
                  <circle class="top3-ring-bg" cx="18" cy="18" r="15.9155" />
                  <circle
                    class="top3-ring-fg"
                    :class="`top3-ring-fg--${wishRingTone(wish)}`"
                    cx="18"
                    cy="18"
                    r="15.9155"
                    :stroke-dasharray="`${wishProgress(wish)}, 100`"
                  />
                </svg>
                <span class="top3-ring-label">{{ wishProgress(wish) }}%</span>
              </div>
              <div class="top3-wish-main">
                <div class="top3-wish-head">
                  <span class="top3-wish-name">{{ wish.name }}</span>
                  <span v-if="wishProgress(wish) >= 100" class="top3-wish-status">{{ t('focusTop3.wishAchieved') }}</span>
                  <span v-else-if="isWishOverdue(wish)" class="top3-wish-status top3-wish-status--overdue">{{ t('focusTop3.wishOverdue') }}</span>
                </div>
                <div class="top3-wish-amounts">
                  <MoneyDisplay :amount="Number(wish.saved_amount ?? 0)" class="top3-wish-saved" />
                  <span class="top3-wish-sep">/</span>
                  <MoneyDisplay :amount="Number(wish.expected_price ?? 0)" class="top3-wish-target" />
                </div>
                <div class="top3-progress-track" :aria-hidden="true">
                  <div
                    class="top3-progress-fill"
                    :class="`top3-progress-fill--${wishRingTone(wish)}`"
                    :style="{ width: `${wishProgress(wish)}%` }"
                  />
                </div>
                <div class="top3-wish-foot">
                  <span v-if="wishProgress(wish) < 100" class="top3-wish-remaining">
                    {{ t('focusTop3.wishRemaining') }}
                    <MoneyDisplay :amount="wishRemaining(wish)" />
                  </span>
                  <span class="top3-wish-date">{{ t('focusTop3.wishGoalDate') }} {{ wish.target_date }}</span>
                </div>
                <div v-if="wishProgress(wish) < 100" class="top3-wish-meta">
                  <span v-if="isWishOverdue(wish)">{{ t('focusTop3.wishOverdue') }}</span>
                  <span v-else-if="monthsToGoal(wish) > 0">{{ t('focusTop3.wishMonthsToGoal', { months: monthsToGoal(wish) }) }}</span>
                </div>
              </div>
            </div>
          </template>
          <router-link :to="{ path: '/finance', query: { tab: 'wishes' } }" class="top3-view-all" data-test="view-all-wishes">
            {{ t('financeHub.viewAll') }} ›
          </router-link>
        </div>
      </van-tab>

      <!-- 租约 tab: active contracts sorted by upcoming due date -->
      <van-tab name="rentals">
        <template #title>
          <div class="tab-title">
            <van-icon name="shop-o" />
            <span>{{ t('nav.rentals') }}</span>
          </div>
        </template>
        <div class="top3-body">
          <van-skeleton v-if="rentalLoading" :row="3" animate data-test="rentals-skeleton" />
          <button v-else-if="rentalError" class="top3-retry" data-test="rentals-retry" @click="retryRentals">
            {{ t('financeHub.retry') }}
          </button>
          <van-empty v-else-if="topRentals.length === 0" :description="t('focusTop3.noRentals')" image-size="60" />
          <template v-else>
            <div
              v-for="c in topRentals"
              :key="c.id"
              class="top3-rental"
              role="button"
              tabindex="0"
              :aria-label="rentalAria(c)"
              @click="$router.push({ path: '/finance', query: { tab: 'rentals' } })"
              @keydown.enter="$router.push({ path: '/finance', query: { tab: 'rentals' } })"
            >
              <div class="top3-rental-head">
                <van-icon :name="c.role === 'tenant' ? 'clock-o' : 'gold-coin-o'" class="top3-rental-icon" />
                <span class="top3-rental-name">{{ c.counterparty || t('rental.contract') }}</span>
                <span class="top3-rental-role" :class="`top3-rental-role--${c.role}`">
                  {{ c.role === 'tenant' ? t('focusTop3.rentalRenewal') : t('focusTop3.rentCollection') }}
                </span>
              </div>
              <div class="top3-rental-foot">
                <span class="top3-rental-rent">
                  <MoneyDisplay :amount="Number(c.monthly_rent)" /> / {{ t('rental.month') }}
                </span>
                <span class="top3-rental-date" :class="rentalUrgencyClass(c)">
                  {{ rentalDueLabel(c) }}
                </span>
              </div>
            </div>
          </template>
          <router-link :to="{ path: '/finance', query: { tab: 'rentals' } }" class="top3-view-all" data-test="view-all-rentals">
            {{ t('financeHub.viewAll') }} ›
          </router-link>
        </div>
      </van-tab>

      <!-- 旅游 tab: upcoming 3 trips sorted by departure date -->
      <van-tab name="travel">
        <template #title>
          <div class="tab-title">
            <van-icon name="map-marked" />
            <span>{{ t('travel.tab') }}</span>
          </div>
        </template>
        <div class="top3-body">
          <van-skeleton v-if="travelLoading" :row="3" animate data-test="travel-skeleton" />
          <button v-else-if="travelError" class="top3-retry" data-test="travel-retry" @click="retryTrips">
            {{ t('financeHub.retry') }}
          </button>
          <van-empty v-else-if="topTrips.length === 0" :description="t('focusTop3.noTrips')" image-size="60" />
          <template v-else>
            <div
              v-for="trip in topTrips"
              :key="trip.id"
              class="top3-trip"
              role="button"
              tabindex="0"
              :aria-label="tripAria(trip)"
              @click="$router.push(`/travel/${trip.id}`)"
              @keydown.enter="$router.push(`/travel/${trip.id}`)"
            >
              <div class="top3-trip-head">
                <van-icon name="location-o" class="top3-trip-icon" />
                <span class="top3-trip-name">{{ trip.name }}</span>
                <span class="top3-trip-status" :class="`top3-trip-status--${trip.status}`">
                  {{ tripStatusLabel(trip) }}
                </span>
              </div>
              <div class="top3-trip-foot">
                <span class="top3-trip-destination">
                  <van-icon name="aim" />{{ trip.destination }}
                </span>
                <span class="top3-trip-date">
                  {{ trip.departure_date }}
                  <template v-if="trip.return_date"> — {{ trip.return_date }}</template>
                </span>
              </div>
            </div>
          </template>
          <router-link :to="{ path: '/finance', query: { tab: 'travel' } }" class="top3-view-all" data-test="view-all-trips">
            {{ t('financeHub.viewAll') }} ›
          </router-link>
        </div>
      </van-tab>
    </van-tabs>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onActivated, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { Tab, Tabs } from 'vant'
import MoneyDisplay from '@/components/common/MoneyDisplay.vue'
import AssetListItem from '@/components/asset/AssetListItem.vue'
import { useDashboardStore } from '@/stores/dashboard'
import { useLiabilityStore } from '@/stores/liability'
import { useWishStore } from '@/stores/wish'
import { useRentalContractStore } from '@/stores/rentalContract'
import { useTravelStore } from '@/stores/travel'
import { useCurrency } from '@/composables/useCurrency'
import { parseLocalDate } from '@/utils/format'
import type { Liability, Wish, RentalContract } from '@/types'
import type { Trip } from '@/types/travel'
import { wishProgress } from '@/utils/wishProgress'

defineOptions({ name: 'FocusTop3Card' })

const { t } = useI18n()
const dashboardStore = useDashboardStore()
const liabilityStore = useLiabilityStore()
const wishStore = useWishStore()
const rentalStore = useRentalContractStore()
const travelStore = useTravelStore()
const currency = useCurrency()

// High-interest thresholds mirror useDebtWarning defaults (W5 spec §5). Kept local
// to avoid wiring a full useDebtWarning instance (which needs loadThresholds) into a
// glance widget; threshold overrides are applied at the FinanceHub hint, not here.
const HIGH_INTEREST_THRESHOLDS: Record<string, number> = {
  credit_card: 12,
  personal_loan: 10,
  mortgage: 6,
  car_loan: 10,
  other: 10,
}

const activeTab = ref<'assets' | 'liabilities' | 'wishes' | 'rentals' | 'travel'>('assets')

// Per-domain loading / error. Liability/wish stores expose only `loading` (fetch
// throws on failure), so their error is tracked here. Assets read the dashboard
// store's `homeAssets` (populated by DashboardPage.fetchAll -> fetchHomeAssets),
// so the assets tab binds to the store's overall loading state and has no
// independent fetch/error.
const liabilityLoading = ref(false)
const wishLoading = ref(false)
const liabilityError = ref(false)
const wishError = ref(false)
const rentalLoading = ref(false)
const rentalError = ref(false)
const travelLoading = ref(false)
const travelError = ref(false)
const assetLoading = computed(() => dashboardStore.loading)

// --- Top 3 selections (R13) ---
// Assets: by current value desc, from the dashboard's already-loaded homeAssets
// (full Asset objects suitable for AssetListItem). DashboardPage.fetchAll
// populates homeAssets (status-keyed); `in_use` is the primary bucket users care
// about. NOTE: homeAssets is capped at 5 per status by fetchHomeAssets, so "top 3"
// ranks within that limited set — acceptable for a dashboard glance widget.
const topAssets = computed(() =>
  [...(dashboardStore.homeAssets?.['in_use'] || [])]
    .sort((a, b) => Number(b.current_value ?? 0) - Number(a.current_value ?? 0))
    .slice(0, 3),
)

// Liabilities: active only, by interest rate desc (null rate → 0).
const topLiabilities = computed(() =>
  [...(liabilityStore.liabilities || [])]
    .filter((l) => l.is_active)
    .sort((a, b) => (b.interest_rate ?? 0) - (a.interest_rate ?? 0))
    .slice(0, 3),
)

// Wishes: only those with a target_date can be "most behind"; sort by nearest date.
const topWishes = computed(() =>
  [...(wishStore.wishes || [])]
    .filter((w) => w.target_date)
    .sort((a, b) => (a.target_date! < b.target_date! ? -1 : 1))
    .slice(0, 3),
)

// Rentals: active contracts sorted by upcoming urgency.
// Tenant → end_date (lease renewal); Landlord → next rent collection day.
function nextRentalDueDate(c: RentalContract): Date | null {
  if (c.role === 'tenant' && c.end_date) {
    return parseLocalDate(c.end_date)
  }
  if (c.role === 'landlord' && c.start_date) {
    const today = new Date()
    const day = parseLocalDate(c.start_date).getDate()
    const thisMonth = new Date(today.getFullYear(), today.getMonth(), day)
    if (thisMonth >= today) return thisMonth
    return new Date(today.getFullYear(), today.getMonth() + 1, day)
  }
  return null
}

const topRentals = computed(() =>
  [...(rentalStore.contracts || []).filter(c => c.is_active)]
    .sort((a, b) => {
      const da = nextRentalDueDate(a)
      const db = nextRentalDueDate(b)
      if (!da && !db) return 0
      if (!da) return 1
      if (!db) return -1
      return da.getTime() - db.getTime()
    })
    .slice(0, 3),
)

// Trips: upcoming (planning + active) sorted by departure_date ascending.
const topTrips = computed(() =>
  [...(travelStore.trips || []).filter(trip => trip.status === 'planning' || trip.status === 'active')]
    .sort((a, b) => (a.departure_date < b.departure_date ? -1 : 1))
    .slice(0, 3),
)

function formatRate(rate: number | null): string {
  return rate == null ? '—' : `${rate}%`
}

// Locale-aware list formatter for aria-labels (replaces hardcoded '，')
const listFormatter = new Intl.ListFormat(undefined, { style: 'short', type: 'conjunction' })

function wishRemaining(wish: Wish): number {
  const expected = Number(wish.expected_price ?? 0) || 0
  const saved = Number(wish.saved_amount ?? 0) || 0
  return Math.max(0, expected - saved)
}

function isWishOverdue(wish: Wish): boolean {
  if (!wish.target_date) return false
  return parseLocalDate(wish.target_date).getTime() < Date.now()
}

// Months to reach goal = remaining / monthly_saving. Pure estimate; no date math so it
// stays meaningful even when target_date is far but saving rate is the real constraint.
function monthsToGoal(wish: Wish): number {
  const monthly = Number(wish.monthly_saving ?? 0) || 0
  if (monthly <= 0) return 0
  return Math.ceil(wishRemaining(wish) / monthly)
}

// Visual tone: achieved → success, overdue → danger, near (>=60%) → primary, else neutral.
function wishRingTone(wish: Wish): 'success' | 'danger' | 'primary' | 'neutral' {
  if (wishProgress(wish) >= 100) return 'success'
  if (isWishOverdue(wish)) return 'danger'
  if (wishProgress(wish) >= 60) return 'primary'
  return 'neutral'
}

function wishStatusClass(wish: Wish): string {
  if (wishProgress(wish) >= 100) return 'top3-wish--achieved'
  if (isWishOverdue(wish)) return 'top3-wish--overdue'
  return ''
}

function wishAria(wish: Wish): string {
  const parts = [wish.name, `${wishProgress(wish)}%`]
  const remaining = wishRemaining(wish)
  if (wishProgress(wish) < 100) parts.push(`${t('focusTop3.wishRemaining')} ${currency.format(remaining)}`)
  if (wish.target_date) parts.push(`${t('focusTop3.wishGoalDate')} ${wish.target_date}`)
  return listFormatter.format(parts)
}

// --- Liability compute ---

function paidAmount(liability: Liability): number {
  const original = Number(liability.original_amount ?? 0) || 0
  const remaining = Number(liability.remaining_amount ?? 0) || 0
  return Math.max(0, original - remaining)
}

function liabilityProgress(liability: Liability): number {
  const original = Number(liability.original_amount ?? 0) || 0
  if (original <= 0) return 0
  const remaining = Number(liability.remaining_amount ?? 0) || 0
  return Math.min(100, Math.max(0, Math.round(((original - remaining) / original) * 100)))
}

function isHighInterest(liability: Liability): boolean {
  const rate = liability.interest_rate ?? 0
  const threshold = HIGH_INTEREST_THRESHOLDS[liability.category] ?? HIGH_INTEREST_THRESHOLDS.other
  return liability.is_active && rate >= threshold
}

// Months to clear = remaining / monthly_payment. End-date is the amortization horizon
// but monthly_payment is the more honest predictor when it is set.
function monthsToClear(liability: Liability): number {
  const remaining = Number(liability.remaining_amount ?? 0) || 0
  const monthly = Number(liability.monthly_payment ?? 0) || 0
  if (monthly <= 0 || remaining <= 0) return 0
  return Math.ceil(remaining / monthly)
}

function liabilityAria(liability: Liability): string {
  const parts = [liability.name, formatRate(liability.interest_rate)]
  parts.push(`${t('focusTop3.liabilityPaid')} ${currency.format(paidAmount(liability))}`)
  parts.push(`${t('focusTop3.liabilityRemaining')} ${currency.format(Number(liability.remaining_amount ?? 0))}`)
  if (liabilityProgress(liability) < 100 && monthsToClear(liability) > 0) {
    parts.push(t('focusTop3.liabilityMonthsToClear', { months: monthsToClear(liability) }))
  }
  return listFormatter.format(parts)
}

// --- Rental compute ---

function rentalDueLabel(c: RentalContract): string {
  if (c.role === 'tenant' && c.end_date) {
    return c.end_date
  }
  if (c.role === 'landlord' && c.start_date) {
    const today = new Date()
    const day = parseLocalDate(c.start_date).getDate()
    const thisMonth = new Date(today.getFullYear(), today.getMonth(), day)
    const next = thisMonth >= today ? thisMonth : new Date(today.getFullYear(), today.getMonth() + 1, day)
    return t('focusTop3.rentalCollectionDay', { day: next.getDate() })
  }
  return t('focusTop3.rentalIndefinite')
}

function rentalUrgencyClass(c: RentalContract): string {
  const due = nextRentalDueDate(c)
  if (!due) return ''
  const days = Math.round((due.getTime() - Date.now()) / 86_400_000)
  if (days <= 7) return 'urgent'
  if (days <= 30) return 'warning'
  return ''
}

function rentalAria(c: RentalContract): string {
  const parts = [c.counterparty || t('rental.contract')]
  parts.push(c.role === 'tenant' ? t('focusTop3.rentalRenewal') : t('focusTop3.rentCollection'))
  return listFormatter.format(parts)
}

// --- Trip helpers ---

function tripStatusLabel(trip: Trip): string {
  if (trip.status === 'planning') return t('focusTop3.tripStatusPlanning')
  if (trip.status === 'active') return t('focusTop3.tripStatusActive')
  return trip.status ?? ''
}

function tripAria(trip: Trip): string {
  const parts = [trip.name, trip.destination]
  parts.push(`${t('focusTop3.tripDeparture')} ${trip.departure_date}`)
  if (trip.return_date) parts.push(`${t('focusTop3.tripReturn')} ${trip.return_date}`)
  return listFormatter.format(parts)
}

async function loadTrips() {
  travelLoading.value = true
  travelError.value = false
  try {
    await travelStore.fetchTrips()
  } catch {
    travelError.value = true
  } finally {
    travelLoading.value = false
  }
}

function retryTrips() {
  loadTrips()
}

async function loadLiabilities() {
  liabilityLoading.value = true
  liabilityError.value = false
  try {
    await liabilityStore.fetchLiabilities()
  } catch {
    liabilityError.value = true
  } finally {
    liabilityLoading.value = false
  }
}

async function loadWishes() {
  wishLoading.value = true
  wishError.value = false
  try {
    await wishStore.fetchWishes()
  } catch {
    wishError.value = true
  } finally {
    wishLoading.value = false
  }
}

function retryLiabilities() {
  loadLiabilities()
}
function retryWishes() {
  loadWishes()
}

async function loadRentals() {
  rentalLoading.value = true
  rentalError.value = false
  try {
    await rentalStore.fetchContracts({ active_only: true })
  } catch {
    rentalError.value = true
  } finally {
    rentalLoading.value = false
  }
}

function retryRentals() {
  loadRentals()
}

onMounted(() => {
  // Liability/wish/rental/travel load independently so a single failure degrades only its own tab.
  // Assets read from the dashboard store's homeAssets (fetched by DashboardPage.fetchAll).
  loadLiabilities()
  loadWishes()
  loadRentals()
  loadTrips()
})

// KeepAlive: reload data when re-activated (returning from sub-pages).
// Skip first onActivated — Vue 3 fires both onMounted and onActivated on first mount.
let hasActivated = false
onActivated(() => {
  if (!hasActivated) { hasActivated = true; return }
  loadLiabilities()
  loadWishes()
  loadRentals()
  loadTrips()
})
</script>

<style scoped>
.focus-top3-card {
  margin: 12px;
  background: var(--card-bg);
  border-radius: 12px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06);
  overflow: hidden;
}

.top3-tabs :deep(.van-tabs__line) {
  background: var(--color-coral);
  height: 2px;
  border-radius: var(--radius-full);
}
.top3-tabs :deep(.van-tab--active) {
  color: var(--color-primary);
  font-weight: 600;
}
[data-theme='dark'] .top3-tabs :deep(.van-tab--active) {
  color: var(--color-coral);
}

.top3-body {
  padding: 8px 12px 4px;
  min-height: 80px;
}

.top3-retry {
  display: block;
  margin: 16px auto;
  background: none;
  border: 1px solid currentColor;
  border-radius: 4px;
  color: var(--color-primary);
  font-size: 13px;
  padding: 6px 16px;
  cursor: pointer;
}

.top3-view-all {
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 10px 0;
  min-height: 44px;
  font-size: 13px;
  color: var(--color-primary);
  text-decoration: none;
}

/* Shared progress track (wish + liability) */
.top3-progress-track {
  height: 4px;
  background: var(--separator);
  border-radius: var(--radius-full);
  overflow: hidden;
  margin: 6px 0;
}
.top3-progress-fill {
  height: 100%;
  border-radius: var(--radius-full);
  background: var(--color-primary);
  transition: width 300ms ease-out;
}
.top3-progress-fill--neutral { background: var(--color-primary); }
.top3-progress-fill--primary { background: var(--color-primary); }
.top3-progress-fill--success { background: var(--color-success, #07c160); }
.top3-progress-fill--danger  { background: var(--color-danger, #ee0a24); }
.top3-progress-fill--debt    { background: var(--color-primary); }

/* Liability row */
.top3-liability {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 4px 10px 8px;
  border-bottom: 1px solid var(--separator);
  border-left: 3px solid transparent;
  cursor: pointer;
  transition: background 150ms ease-out;
}
.top3-liability:active { background: var(--bg-secondary); }
.top3-liability--highrate { border-left-color: var(--color-danger, #ee0a24); }
.top3-liability:last-of-type { border-bottom: none; }
.top3-liability-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.top3-liability-name {
  flex: 1;
  font-size: 14px;
  color: var(--text-primary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.top3-liability-tag {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 11px;
  color: var(--color-danger, #ee0a24);
  font-weight: 600;
}
.top3-liability-tag .van-icon { font-size: 13px; }
.top3-liability-rate {
  font-size: 12px;
  color: var(--color-warning, #ff976a);
  font-weight: 600;
}
.top3-liability-foot {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.top3-liability-paid {
  font-size: 12px;
  color: var(--text-secondary);
}
.top3-liability-amount {
  font-size: 13px;
  color: var(--text-primary);
  font-weight: 600;
}
.top3-liability-meta {
  font-size: 11px;
  color: var(--text-secondary);
}

/* Wish row */
.top3-wish {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 4px 10px 8px;
  border-bottom: 1px solid var(--separator);
  border-left: 3px solid transparent;
  cursor: pointer;
  transition: background 150ms ease-out;
}
.top3-wish:active { background: var(--bg-secondary); }
.top3-wish--overdue { border-left-color: var(--color-danger, #ee0a24); }
.top3-wish--achieved { border-left-color: var(--color-success, #07c160); }
.top3-wish:last-of-type { border-bottom: none; }

/* SVG progress ring */
.top3-wish-ring {
  position: relative;
  width: 48px;
  height: 48px;
  flex-shrink: 0;
}
.top3-ring-svg {
  width: 100%;
  height: 100%;
  transform: rotate(-90deg);
}
.top3-ring-bg {
  fill: none;
  stroke: var(--separator);
  stroke-width: 3.5;
}
.top3-ring-fg {
  fill: none;
  stroke-width: 3.5;
  stroke-linecap: round;
  transition: stroke-dasharray 400ms ease-out;
}
.top3-ring-fg--neutral { stroke: var(--color-primary); }
.top3-ring-fg--primary { stroke: var(--color-primary); }
.top3-ring-fg--success { stroke: var(--color-success, #07c160); }
.top3-ring-fg--danger  { stroke: var(--color-danger, #ee0a24); }
.top3-ring-label {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 700;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}

.top3-wish-main {
  flex: 1;
  min-width: 0;
}
.top3-wish-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.top3-wish-name {
  flex: 1;
  font-size: 14px;
  color: var(--text-primary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.top3-wish-status {
  font-size: 11px;
  font-weight: 600;
  color: var(--color-success, #07c160);
}
.top3-wish-status--overdue { color: var(--color-danger, #ee0a24); }
.top3-wish-amounts {
  display: flex;
  align-items: baseline;
  gap: 4px;
  margin-top: 2px;
}
.top3-wish-saved {
  font-size: 14px;
  font-weight: 600;
  color: var(--text-primary);
  font-variant-numeric: tabular-nums;
}
.top3-wish-sep {
  font-size: 12px;
  color: var(--text-secondary);
}
.top3-wish-target {
  font-size: 12px;
  color: var(--text-secondary);
  font-variant-numeric: tabular-nums;
}
.top3-wish-foot {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.top3-wish-remaining {
  font-size: 12px;
  color: var(--text-secondary);
}
.top3-wish-date {
  font-size: 11px;
  color: var(--text-secondary);
}
.top3-wish-meta {
  font-size: 11px;
  color: var(--text-secondary);
}
.top3-wish--overdue .top3-wish-meta { color: var(--color-danger, #ee0a24); font-weight: 600; }
.top3-wish--achieved .top3-wish-meta { color: var(--color-success, #07c160); font-weight: 600; }

/* Rental row */
.top3-rental {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 4px 10px 8px;
  border-bottom: 1px solid var(--separator);
  border-left: 3px solid transparent;
  cursor: pointer;
  transition: background 150ms ease-out;
}
.top3-rental:active { background: var(--bg-secondary); }
.top3-rental:last-of-type { border-bottom: none; }
.top3-rental-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.top3-rental-icon {
  font-size: 18px;
  color: var(--text-tertiary);
  flex-shrink: 0;
}
.top3-rental-name {
  flex: 1;
  font-size: 14px;
  color: var(--text-primary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.top3-rental-role {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
}
.top3-rental-role--tenant {
  background: rgba(25, 137, 250, 0.1);
  color: var(--color-primary);
}
.top3-rental-role--landlord {
  background: rgba(7, 193, 96, 0.1);
  color: var(--color-success, #07c160);
}
.top3-rental-foot {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.top3-rental-rent {
  font-size: 13px;
  color: var(--text-primary);
  font-weight: 600;
}
.top3-rental-date {
  font-size: 12px;
  color: var(--text-secondary);
  font-weight: 500;
  padding: 2px 8px;
  border-radius: 6px;
}
.top3-rental-date.urgent {
  background: #fff1f0;
  color: #cf1322;
}
.top3-rental-date.warning {
  background: #fff7e6;
  color: #d48806;
}
[data-theme='dark'] .top3-rental-date.urgent {
  background: rgba(248, 113, 113, 0.15);
  color: #f87171;
}
[data-theme='dark'] .top3-rental-date.warning {
  background: rgba(251, 191, 36, 0.15);
  color: #fbbf24;
}

/* Tab title with icons */
.tab-title {
  display: flex;
  align-items: center;
  gap: 4px;
}

.top3-tabs :deep(.van-tab) .tab-title {
  display: flex;
  align-items: center;
  gap: 4px;
}

.top3-tabs :deep(.van-tab) .van-icon {
  font-size: 16px;
  flex-shrink: 0;
}

/* Trip row */
.top3-trip {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 4px 10px 8px;
  border-bottom: 1px solid var(--separator);
  border-left: 3px solid transparent;
  cursor: pointer;
  transition: background 150ms ease-out;
}
.top3-trip:active { background: var(--bg-secondary); }
.top3-trip:last-of-type { border-bottom: none; }
.top3-trip-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.top3-trip-icon {
  font-size: 16px;
  color: var(--text-tertiary);
  flex-shrink: 0;
}
.top3-trip-name {
  flex: 1;
  font-size: 14px;
  color: var(--text-primary);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.top3-trip-status {
  font-size: 11px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
  flex-shrink: 0;
}
.top3-trip-status--planning {
  background: rgba(25, 137, 250, 0.1);
  color: var(--color-primary);
}
.top3-trip-status--active {
  background: rgba(7, 193, 96, 0.1);
  color: var(--color-success, #07c160);
}
.top3-trip-foot {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.top3-trip-destination {
  font-size: 12px;
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  gap: 3px;
}
.top3-trip-destination .van-icon {
  font-size: 13px;
}
.top3-trip-date {
  font-size: 11px;
  color: var(--text-secondary);
}
</style>
