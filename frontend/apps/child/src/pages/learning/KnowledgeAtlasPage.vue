<template>
  <div class="knowledge-atlas-page">
    <PageHeader :title="title" :show-back="true" @back="onBack" />
    <main ref="body" class="knowledge-atlas-body" data-test="knowledge-atlas-page">
      <KnowledgeAtlas
        :snapshot="snapshot"
        @activate="activate"
        @challenge="challenge"
        @retry="reload"
      />
    </main>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'KnowledgeAtlasPage' })

import { computed, onActivated, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import PageHeader from '@/components/common/PageHeader.vue'
import KnowledgeAtlas from '@/features/knowledge-atlas/KnowledgeAtlas.vue'
import { useKnowledgeAtlas } from '@/features/knowledge-atlas/useKnowledgeAtlas'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const {
  snapshot,
  level,
  reload,
  syncFromQuery,
  activate,
  challenge,
} = useKnowledgeAtlas()

const body = ref<HTMLElement | null>(null)

const title = computed(() => {
  if (level.value === 'A') return t('knowledgeAtlas.title')
  return snapshot.value.title || t('knowledgeAtlas.title')
})

/**
 * The atlas is a fixed-size stage. ChildLayout is normal document flow with a
 * fixed nav bar and a tab bar, so size the body from what the shell actually
 * occupies instead of 100vh, which would double-count both bars.
 */
function fit(): void {
  // ChildLayout reserves the tab bar + safe area as its own bottom padding.
  const header = document.querySelector('.van-nav-bar--fixed')
  const headerHeight = header instanceof HTMLElement ? header.offsetHeight : 0
  const tabbar = document.querySelector('.child-layout')
  const tabbarSpace = tabbar instanceof HTMLElement ? Number.parseInt(getComputedStyle(tabbar).paddingBottom, 10) || 0 : 0
  const reserved = headerHeight + tabbarSpace
  if (body.value) {
    body.value.style.height = `${Math.max(160, window.innerHeight - reserved)}px`
  }
}

let observer: ResizeObserver | undefined

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  onBack()
}

/** C → its parent B → A, then the real application origin via history. */
function goBack(): void {
  // C → its parent subject, then B → the whole universe. A leaves via history.
  const subject = typeof route.query.subject === 'string' ? route.query.subject : ''
  if (level.value === 'C' && subject) {
    void router.push({ path: '/learning', query: { view: 'atlas', subject } })
    return
  }
  if (level.value !== 'A') void router.push({ path: '/learning', query: { view: 'atlas' } })
}

/** PageHeader's own arrow calls router.back(); step down a level instead. */
function onBack(): void {
  if (level.value === 'A') {
    router.back()
    return
  }
  goBack()
}

let loaded = false

// Query changes after the first load (back/forward, deep links) reload the new location.
watch(
  () => route.query,
  (query) => {
    const changed = syncFromQuery(query)
    if (changed && loaded) void reload()
  },
  { immediate: true },
)

onMounted(() => {
  loaded = true
  void reload()
  fit()
  observer = new ResizeObserver(fit)
  if (body.value?.parentElement) observer.observe(body.value.parentElement)
  window.addEventListener('resize', fit)
  document.addEventListener('keydown', onKeydown)
})
onActivated(() => {
  fit()
  void reload()
})
onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('resize', fit)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<style scoped>
.knowledge-atlas-page {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  background: var(--color-canvas);
}

.knowledge-atlas-body {
  position: relative;
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
  width: 100%;
  overflow: hidden;
}
</style>
