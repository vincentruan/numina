<template>
  <div
    ref="shellRef"
    class="liquid-tabbar-shell app-tabbar"
    :class="{ 'is-pressed': isPressed, 'is-compact': isCompact }"
  >
    <div
      class="liquid-tabbar-lens"
      :class="{ 'is-visible': isLensVisible, 'is-settled': isLensSettled, 'is-round': isLensRound }"
      aria-hidden="true"
      :style="lensStyle"
    />
    <van-tabbar
      :model-value="activeTab"
      :fixed="false"
      :border="false"
      :placeholder="false"
      :safe-area-inset-bottom="false"
      @change="onTabChange"
    >
      <van-tabbar-item
        v-for="tab in visibleTabs"
        :key="tab.name"
        :ref="(el) => setItemRef(tab.name, el)"
        :name="tab.name"
        :data-tab="tab.name"
        :icon="tab.icon"
        :aria-label="tab.ariaLabel"
        :class="{ 'app-tabbar__item--icon-only': tab.name === 'ai' }"
      >
        <template v-if="tab.name === 'ai'" #icon="{ active: isActive }">
          <AIBrainIcon :active="isActive" />
        </template>
        <template v-if="tab.name !== 'ai'">{{ t(tab.label) }}</template>
      </van-tabbar-item>
    </van-tabbar>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '@/stores/auth'
import { useLiquidTabbar } from '@numina/shared/liquid-tabbar'
import AIBrainIcon from './AIBrainIcon.vue'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const authStore = useAuthStore()

const isAdult = computed(() => authStore.user?.role !== 'child')

const activeTab = computed(() => {
  const path = route.path
  if (path === '/ai' || path.startsWith('/ai/')) return 'ai'
  if (path === '/settings' || path.startsWith('/settings/')) return 'settings'
  // /family/* now lives under /settings/family/* — covered by the /settings check above.
  if (path === '/baby' || path.startsWith('/baby/')) return 'baby'
  if (path.startsWith('/blind-box/')) return 'baby'
  if (path === '/chore-approvals') return 'baby'
  // finance hub covers assets/liabilities/wishes groups (path-prefix match,
  // covers all sub-routes incl. params). All three list paths now live under finance.
  if (path.startsWith('/assets') || path.startsWith('/liabilities')) return 'finance'
  if (path.startsWith('/finance')) return 'finance'
  if (path.startsWith('/wishes')) return 'finance'
  if (path.startsWith('/travel')) return 'finance'
  // /manifesto/* routes are standalone pages — no tab highlight
  return 'dashboard'
})

const TABS = [
  { name: 'dashboard', icon: 'chart-trending-o', label: 'nav.dashboard' },
  { name: 'finance', icon: 'balance-o', label: 'nav.finance' },
  { name: 'ai', icon: '', label: 'nav.ai' },
  { name: 'baby', icon: 'friends-o', label: 'nav.baby', adultOnly: true },
  { name: 'settings', icon: 'setting-o', label: 'nav.settings' },
] as const

interface MainTab {
  name: string
  icon: string
  label: string
  ariaLabel?: string
}

const visibleNames = computed(() => visibleTabs.value.map((tab) => tab.name))

const visibleTabs = computed<MainTab[]>(() =>
  TABS.filter((tab) => !('adultOnly' in tab && tab.adultOnly) || isAdult.value).map((tab) => ({
    ...tab,
    ariaLabel: tab.name === 'ai' ? t('settings.aiAssistant') : undefined,
  })),
)

const tabToRoute: Record<string, string> = {
  dashboard: '/',
  finance: '/finance',
  baby: '/baby',
  settings: '/settings',
  ai: '/ai',
}

function navigateToTab(name: string) {
  const target = tabToRoute[name]
  if (target && route.path !== target) {
    // Guard redirects/aborts reject; the route stays the source of truth, so
    // swallow the rejection instead of raising an unhandled navigation error.
    void router.push(target).catch(() => {})
  }
}

// Scroll minimize is enabled only on first-level long-list pages whose real
// scroll owner (document) was verified; complex pages stay excluded.
const SCROLL_MINIMIZE_ROUTES = new Set(['/', '/finance'])

const routeKey = computed(() => route.fullPath)

const AI_LENS_SIZE = 70

function getAILensShape(name: string, item: HTMLElement, shell: HTMLElement) {
  if (name !== 'ai') return null
  // bounds.left is already relative to the shell padding edge. Measure the
  // glyph centre in the same coordinate system, then remove bounds.left from
  // the final offset so placeLens does not count it twice.
  const glyph = item.querySelector<HTMLElement>('.ai-button-3d') ?? item
  const glyphRect = glyph.getBoundingClientRect()
  const itemRect = item.getBoundingClientRect()
  const shellRect = shell.getBoundingClientRect()
  const borderLeft = Number.parseFloat(getComputedStyle(shell).borderLeftWidth) || 0
  const boundsLeft = itemRect.left - (shellRect.left + borderLeft)
  const target = glyphRect.left + glyphRect.width / 2 - (shellRect.left + borderLeft) - AI_LENS_SIZE / 2
  return {
    width: AI_LENS_SIZE,
    offsetX: target - boundsLeft,
    height: AI_LENS_SIZE,
    // Grow the 70px circle around the glyph centre. The glyph is smaller than
    // the lens, so move the lens top up by half the size difference.
    top: `${glyphRect.top - shellRect.top - (AI_LENS_SIZE - glyphRect.height) / 2}px`,
    round: true,
  }
}

const { shellRef, lensStyle, isLensVisible, isLensSettled, isLensRound, isPressed, isCompact, setItemRef } =
  useLiquidTabbar({
    activeName: activeTab,
    visibleNames,
    onSelect: navigateToTab,
    allowScrollMinimize: () => SCROLL_MINIMIZE_ROUTES.has(route.path),
    routeKey,
    watchOverlays: true,
    getLensShape: getAILensShape,
  })

function onTabChange(name: string | number) {
  if (typeof name !== 'string') return
  navigateToTab(name)
}
</script>

<style scoped>
.app-tabbar :deep(.van-tabbar-item) {
  flex: 1;
  min-width: 0;
  padding: 0 2px;
}

/* The AI entry is the primary action: its glyph spans the capsule's full
   height and rises slightly above it, while the glass capsule and its page
   clearance stay at the shared 64px geometry. */
.app-tabbar :deep(.app-tabbar__item--icon-only .van-tabbar-item__icon) {
  margin-bottom: 0;
  overflow: visible;
}
.app-tabbar :deep(.app-tabbar__item--icon-only .van-tabbar-item__text) {
  display: none;
}
.app-tabbar :deep(.app-tabbar__item--icon-only .van-tabbar-item__icon > *) {
  margin-top: -6px;
}
.app-tabbar :deep(.ai-button-wrapper) {
  transform: none;
}
.app-tabbar :deep(.ai-button-3d) {
  width: var(--liquid-nav-height);
  height: var(--liquid-nav-height);
  padding: 9px;
}
.app-tabbar :deep(.ai-icon-svg.fg-icon) {
  width: calc(var(--liquid-nav-height) - 22px);
  height: calc(var(--liquid-nav-height) - 22px);
}
.app-tabbar :deep(.ai-button-wrapper.active .ai-button-3d) {
  transform: none;
}
.app-tabbar :deep(.ai-button-wrapper.active .fg-icon) {
  transform: translate(-50%, -50%);
}
</style>
