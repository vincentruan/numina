<template>
  <div
    ref="shellRef"
    class="liquid-tabbar-shell tab-bar-wrapper"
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
        v-for="tab in tabs"
        :key="tab.name"
        :ref="(el) => setItemRef(tab.name, el)"
        :name="tab.name"
      >
        <template #icon><van-icon :name="tab.icon" size="22" /></template>
        {{ t(tab.label) }}
      </van-tabbar-item>
    </van-tabbar>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useLiquidTabbar } from '@numina/shared/liquid-tabbar'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()

const TAB_ROUTES: Record<string, string> = {
  home: '/',
  wishes: '/wishes',
  tasks: '/tasks',
  treasures: '/treasures',
  ledger: '/ledger',
}

const tabs = [
  { name: 'home', icon: 'wap-home-o', label: 'nav.home' },
  { name: 'wishes', icon: 'star-o', label: 'nav.wishes' },
  { name: 'tasks', icon: 'todo-list-o', label: 'nav.tasks' },
  { name: 'treasures', icon: 'medal-o', label: 'nav.treasures' },
  { name: 'ledger', icon: 'balance-list-o', label: 'nav.ledger' },
]

function routeToTab(path: string): string {
  if (path === '/') return 'home'
  const name = path.split('/')[1]
  return name in TAB_ROUTES ? name : 'home'
}

// The route is the only source of the selected tab, so a rejected or
// redirected navigation never leaves a stale selection behind.
const activeTab = computed(() => routeToTab(route.path))
const visibleTabs = computed(() => tabs.map((tab) => tab.name))

function navigateToTab(name: string) {
  const target = TAB_ROUTES[name]
  if (!target) return
  if (route.path === target) {
    // Replace on the same route so re-tapping the active tab still resolves
    // the navigation (and its rejection) instead of leaving it unhandled.
    void router.replace(target).catch(() => {})
  } else {
    void router.push(target).catch(() => {})
  }
}

// Scroll minimize is enabled only on first-level long-list pages whose real
// scroll owner (document) was verified; learning/3D pages stay excluded.
const SCROLL_MINIMIZE_ROUTES = new Set(['/', '/tasks', '/ledger', '/wishes', '/treasures'])

const routeKey = computed(() => route.fullPath)

const { shellRef, lensStyle, isLensVisible, isLensSettled, isPressed, isCompact, setItemRef } =
  useLiquidTabbar({
    activeName: activeTab,
    visibleNames: visibleTabs,
    onSelect: navigateToTab,
    allowScrollMinimize: () => SCROLL_MINIMIZE_ROUTES.has(route.path),
    routeKey,
    watchOverlays: true,
  })

function onTabChange(name: string) {
  navigateToTab(name)
}
</script>

<style scoped>
/* The shell owns positioning; Vant renders a static flex row inside it. */
</style>
