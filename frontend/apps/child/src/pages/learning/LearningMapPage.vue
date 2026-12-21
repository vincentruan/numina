<template>
  <div
    ref="pageRoot"
    class="learning-map-page learning-map-page--atlas"
  >
    <PageHeader
      ref="atlasHeader"
      :title="shellTitle"
      :show-back="true"
      @back="onAtlasBack"
    />

    <!-- The unified learning entry is the searchable universe: search on top,
         the pan/zoom atlas fills the rest. No view tabs remain. -->
    <main
      ref="atlasBody"
      class="unified-atlas-body"
      data-test="knowledge-atlas-page"
    >
      <AtlasSearch :rows="atlasState.topicIndex.value" @pick="onSearchPick" />
      <KnowledgeAtlas
        :snapshot="atlasState.snapshot.value"
        @activate="atlasState.activate"
        @challenge="atlasState.challenge"
        @retry="atlasState.reload"
        @zoom="onZoom"
        @interact="onInteract"
        @topic="onTopic"
        @ascend="onAtlasBack"
      />
    </main>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'LearningMap' })

import { computed, ref, watch, onMounted, onActivated, onDeactivated, onBeforeUnmount, onUnmounted, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import PageHeader from '@/components/common/PageHeader.vue'
import KnowledgeAtlas from '@/features/knowledge-atlas/KnowledgeAtlas.vue'
import AtlasSearch from '@/features/knowledge-atlas/AtlasSearch.vue'
import { useKnowledgeAtlas } from '@/features/knowledge-atlas/useKnowledgeAtlas'
import { usePageLoading } from '@/composables/usePageLoading'
import { useMapExploration } from '@/composables/useMapExploration'
import { atlasRedirectQuery } from '@/router'
import type { TopicIndexRow } from '@/api/learning'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { increment, decrement } = usePageLoading()

// ── Exploration instrumentation (R11, R12) ──
const exploration = useMapExploration()

const atlasState = useKnowledgeAtlas()
const pageRoot = ref<HTMLElement | null>(null)
const atlasHeader = ref<{ $el?: HTMLElement } | null>(null)
const atlasBody = ref<HTMLElement | null>(null)
const shellTitle = computed(() => {
  if (atlasState.level.value === 'A') return t('knowledgeAtlas.title')
  return atlasState.snapshot.value.title || t('knowledgeAtlas.title')
})

/**
 * The unified learning entry is atlas-only. The router helper reuses the
 * `learning/castle-3d` normalisation so the page does not invent its own:
 * any `view` value (including the retired `ocean|list|graph` and `''`/undefined)
 * becomes `view=atlas`, and `?new=<topicId>` becomes `topic=<topicId>`.
 */
function normalizedQuery(): Record<string, string> {
  return atlasRedirectQuery(route.query)
}

/** True when the current /learning query is not already the atlas form. */
function queryNeedsNormalization(query: Record<string, unknown>, normalized: Record<string, string>): boolean {
  const entries = Object.entries(query).filter(([, value]) => value !== undefined)
  if (entries.length !== Object.keys(normalized).length) return true
  return entries.some(([key, value]) => String(value) !== normalized[key])
}

function syncAtlasQuery(): boolean {
  const normalized = normalizedQuery()
  const changed = atlasState.syncFromQuery({
    subject: normalized.subject,
    domain: normalized.domain,
    topic: normalized.topic,
    stage: normalized.stage,
  })
  if (queryNeedsNormalization(route.query, normalized)) {
    void router.replace({ path: '/learning', query: normalized })
  }
  return changed
}

/**
 * A topic-only deep link (`?new=<topicId>`, or the practice result summary's way
 * back) can only be completed once the taxonomy index is loaded: the topic's own
 * subject and domain are what make the level resolve to D. Rewrite the URL to the
 * complete location so it round-trips to the same level on reload.
 */
function normalizeTopicLocation(): void {
  const location = atlasState.locationQuery()
  if (!location.topic || !location.subject || !location.domain) return
  const normalized: Record<string, string> = {
    view: 'atlas',
    subject: location.subject,
    domain: location.domain,
    topic: location.topic,
  }
  if (typeof route.query.stage === 'string') normalized.stage = route.query.stage
  if (!queryNeedsNormalization(route.query, normalized)) return
  void router.replace({ path: '/learning', query: normalized })
}

function zoomForLevel(level: 'A' | 'B' | 'C' | 'D'): 0 | 1 | 2 {
  if (level === 'A') return 0
  if (level === 'B') return 1
  return 2
}

/**
 * Back ascends one level and keeps the ancestor query so the URL matches the
 * level the child is looking at. Escape and the atlas pinch-out `ascend` both
 * route here.
 */
function onAtlasBack(): void {
  const subject = typeof route.query.subject === 'string' ? route.query.subject : ''
  const domain = typeof route.query.domain === 'string' ? route.query.domain : ''
  const level = atlasState.level.value
  const query: Record<string, string> = { view: 'atlas' }
  if (level === 'D') {
    // D→C: keep subject+domain, drop topic+stage.
    if (subject) query.subject = subject
    if (domain) query.domain = domain
    void router.push({ path: '/learning', query })
    return
  }
  if (level === 'C') {
    // C→B: keep subject, drop domain+topic+stage.
    if (subject) query.subject = subject
    void router.push({ path: '/learning', query })
    return
  }
  if (level === 'B') {
    // B→A: drop all.
    void router.push({ path: '/learning', query })
    return
  }
  router.back()
}

/** Search jump: descend straight to the picked topic at the C→D boundary. */
function onSearchPick(row: TopicIndexRow): void {
  void router.push({
    path: '/learning',
    query: {
      view: 'atlas',
      subject: row.subject,
      domain: row.domain || '__other__',
      topic: row.id,
    },
  })
}

// ── Exploration telemetry handlers (R11, R12) ──
function onZoom(level: 0 | 1 | 2): void {
  exploration.recordZoom(level)
}
function onInteract(): void {
  exploration.recordInteraction()
}
function onTopic(id: string): void {
  // KnowledgeAtlas forwards the prefixed node id (`topic:<id>`); strip it.
  exploration.recordTopicSelection(id.startsWith('topic:') ? id.slice('topic:'.length) : id)
}

/**
 * Atlas height is owned by CSS flex/dvh. JS only supplies a pixel fallback for
 * browsers that ignore `100dvh`, based on this page's own header and layout
 * padding instead of a global `.van-nav-bar--fixed` query.
 */
function fitAtlas(): void {
  if (!atlasBody.value) return
  const header = atlasHeader.value?.$el
  if (!(header instanceof HTMLElement)) return
  const headerHeight = header.offsetHeight
  const root = pageRoot.value?.closest('.child-layout')
  const layoutPadding = root instanceof HTMLElement ? Number.parseInt(getComputedStyle(root).paddingBottom, 10) || 0 : 0
  const height = Math.max(160, window.innerHeight - headerHeight - layoutPadding)
  atlasBody.value.style.height = `${height}px`
}

let atlasListenersActive = false
let atlasObserver: ResizeObserver | undefined

function onAtlasKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  onAtlasBack()
}

function startAtlasListeners(): void {
  if (atlasListenersActive) return
  atlasListenersActive = true
  window.addEventListener('resize', fitAtlas)
  document.addEventListener('keydown', onAtlasKeydown)
  void nextTick(() => {
    if (!atlasListenersActive) return
    atlasObserver = new ResizeObserver(fitAtlas)
    if (atlasBody.value?.parentElement) atlasObserver.observe(atlasBody.value.parentElement)
  })
  void nextTick(fitAtlas)
}

function stopAtlasListeners(): void {
  atlasListenersActive = false
  atlasObserver?.disconnect()
  atlasObserver = undefined
  window.removeEventListener('resize', fitAtlas)
  document.removeEventListener('keydown', onAtlasKeydown)
}

let atlasEntered = false

/** First entry always loads; later entries reload only on an actual query change. */
async function enterAtlas(): Promise<void> {
  const changed = syncAtlasQuery()
  if (!atlasEntered || changed) {
    atlasEntered = true
    await atlasState.reload()
    // A topic-only query resolves its subject/domain from the index, so only now
    // can the URL be rewritten to the complete, round-tripping location.
    normalizeTopicLocation()
  }
  // The runtime emits no onZoom on initial mount; seed the recorded depth from
  // the route so a deep link lands in the recorded range (A=0, B=1, C/D=2).
  exploration.recordZoom(zoomForLevel(atlasState.level.value))
  startAtlasListeners()
  await nextTick()
  fitAtlas()
}

// The route query is the single source of truth for the atlas location; every
// query change re-enters the atlas (and rewrites the URL when it was not yet
// in atlas form).
watch(() => route.query, () => {
  void enterAtlas()
})

onMounted(async () => {
  increment()
  try {
    await enterAtlas()
  } finally {
    decrement()
  }
})

// R11/R12: flush the exploration record when the child leaves the map.
// AE4: flush posts even when no topic was selected.
// With KeepAlive caching, onDeactivated fires on tab switch; onUnmounted on
// component destruction. Both paths flush.
onDeactivated(() => {
  exploration.flush()
  stopAtlasListeners()
})
onBeforeUnmount(() => {
  stopAtlasListeners()
})
onUnmounted(() => {
  exploration.flush()
})

// Re-enter on KeepAlive reactivation: re-arm the visit tracker (a reactivation
// is a new visit) and re-sync so the atlas reflects the current query.
onActivated(async () => {
  exploration.start()
  await enterAtlas()
})
</script>

<style scoped>
/* #246 B/D: 100dvh so mobile browser chrome does not hide the bottom
   of the map. Padding-bottom reserves the TabBar (its token already includes
   the bottom gap and safe area) plus breathing room, so the last island and
   the zoom hint clear the floating TabBar (#246 C). */
.learning-map-page {
  padding: var(--space-md);
  padding-bottom: calc(var(--child-tabbar-height) + var(--space-md));
  background: var(--color-canvas);
  min-height: 100dvh;
}

.learning-map-page--atlas {
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  padding: 0;
  padding-bottom: calc(var(--child-tabbar-height) + var(--space-md));
}

.unified-atlas-body {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1 1 auto;
  height: 100%;
  min-height: 0;
  min-width: 0;
  width: 100%;
  overflow: hidden;
}
</style>
