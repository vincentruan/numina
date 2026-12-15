<template>
  <div
    ref="shellRef"
    class="liquid-tabbar-shell app-tabbar"
    :class="{ 'is-pressed': isPressed, 'is-compact': isCompact }"
  >
    <div
      class="liquid-tabbar-lens"
      :class="{ 'is-visible': isLensVisible, 'is-settled': isLensSettled }"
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
      >
        <template v-if="tab.name === 'ai'" #icon="{ active: isActive }">
          <AIBrainIcon :active="isActive" />
        </template>
        {{ t(tab.label) }}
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

const { shellRef, lensStyle, isLensVisible, isLensSettled, isPressed, isCompact, setItemRef } =
  useLiquidTabbar({
    activeName: activeTab,
    visibleNames,
    onSelect: navigateToTab,
    allowScrollMinimize: () => SCROLL_MINIMIZE_ROUTES.has(route.path),
    routeKey,
    watchOverlays: true,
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
</style>
