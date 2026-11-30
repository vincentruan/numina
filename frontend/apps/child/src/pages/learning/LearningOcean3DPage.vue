<template>
  <div ref="stageRef" class="learning-ocean-3d-page" data-test="ocean3d-page">
    <RoleShimmer
      v-if="state === 'loading'"
      variant="clay-pulse"
      data-test="ocean3d-skeleton"
    />

    <div v-else-if="state === 'error'" class="ocean3d-message" data-test="ocean3d-error">
      <p>{{ t('learning.ocean3d.error') }}</p>
      <button
        type="button"
        class="ocean3d-message__retry"
        data-test="ocean3d-retry"
        @click="load"
      >
        {{ t('learning.ocean3d.retry') }}
      </button>
    </div>

    <div v-else-if="subjects.length === 0" data-test="ocean3d-empty">
      <EmptyState
        :illustration="noRecordsSvg"
        :text="t('learning.ocean3d.empty')"
      />
    </div>

    <template v-else>
      <header class="ocean3d-hud">
        <h1 class="ocean3d-hud__title">{{ t('learning.ocean3d.title') }}</h1>
        <p class="ocean3d-hud__subtitle">{{ t('learning.ocean3d.subtitle') }}</p>
        <p class="ocean3d-hud__hint">{{ t('learning.ocean.zoomHint') }}</p>
        <p
          v-if="levelLabel"
          class="ocean3d-hud__level"
          data-test="ocean3d-level"
          aria-live="polite"
        >
          {{ levelLabel }}
        </p>
        <div class="ocean3d-hud__progress">
          <p class="ocean3d-hud__mastery" data-test="ocean3d-mastery">{{ masterySummary }}</p>
          <div class="ocean3d-hud__legend">
            <span>{{ t('learning.ocean3d.legendFog') }}</span>
            <span>{{ t('learning.ocean3d.legendRing') }}</span>
          </div>
          <button
            v-if="nextTopic"
            type="button"
            class="ocean3d-hud__next"
            data-test="ocean3d-next"
            @click="onNextTopic"
          >
            {{ t('learning.ocean3d.next', { name: nextTopic.label }) }}
          </button>
          <p v-else class="ocean3d-hud__all-mastered">{{ t('learning.ocean3d.allMastered') }}</p>
        </div>
      </header>

      <div class="ocean3d-stage">
        <KnowledgeOcean3D
          ref="oceanRef"
          :subjects="subjects"
          :domains="domains"
          :selected-subject="selectedSubject"
          :selected-domain="selectedDomain"
          :selected-topic-level="selectedTopicLevel"
          @preview-subject="onPreview"
          @preview-domain="onPreview"
          @select-subject="onSelectSubject"
          @select-domain="onSelectDomain"
          @zoom-out="onZoomOut"
          @ocean-navigation="onOceanNavigation"
        />

        <div
          v-if="selectedTopicLevel"
          class="ocean3d-topic-layer"
          data-test="ocean3d-topic-layer"
          @touchstart="onTopicTouchStart"
          @touchmove="onTopicTouchMove"
          @touchend="onTopicTouchEnd"
        >
          <header class="ocean3d-topic-layer__header">
            <button
              type="button"
              class="ocean3d-topic-layer__back"
              data-test="ocean3d-back"
              @click="onBackToOcean"
            >
              {{ t('learning.ocean3d.back') }}
            </button>
            <span class="ocean3d-topic-layer__count">
              {{ t('learning.ocean.topics', { count: topics.length }) }}
            </span>
          </header>
          <svg
            class="ocean3d-topic-layer__canvas"
            :viewBox="`0 0 ${viewWidth} ${viewHeight}`"
            preserveAspectRatio="xMidYMid meet"
          >
            <TopicConstellation
              :topics="topics"
              :edges="edges"
              :view-width="viewWidth"
              :view-height="viewHeight"
              @select-topic="onSelectTopic"
            />
          </svg>
        </div>
      </div>

      <button
        v-if="selectedSubject"
        type="button"
        class="ocean3d-zoom-out"
        data-test="ocean3d-zoom-out"
        @click="onZoomOut"
      >
        {{ t('learning.ocean.backToOcean') }}
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  getMyLearningMapIndex,
  getTopicIndex,
  type TopicIndexRow,
} from '@/api/learning'
import KnowledgeOcean3D from '@/components/learning/ocean3d/KnowledgeOcean3D.vue'
import {
  composeDomainId,
  parseDomainId,
  type OceanNodeRef,
} from '@/components/learning/ocean3d/types'
import TopicConstellation, {
  type ConstellationTopic,
  type ConstellationEdge,
} from '@/components/learning/TopicConstellation.vue'
import RoleShimmer from '@/components/RoleShimmer.vue'
import EmptyState from '@/components/EmptyState.vue'
import { noRecordsSvg } from '@numina/assets/empty-states'
import { useLocalizedTopic } from '@/composables/useLocalizedTopic'
import { usePinchGesture } from '@/composables/usePinchGesture'
import { getContinentTheme } from '@/data/continentThemes'
import { domainLabel } from '@/utils/domainLabel'
import type {
  OceanDomain,
  OceanSubject,
} from '@/components/learning/KnowledgeOcean.vue'

defineOptions({ name: 'LearningOcean3DPage' })

const { t } = useI18n()
const { topicDisplayName } = useLocalizedTopic()
const router = useRouter()

type PageState = 'loading' | 'error' | 'content'

const state = ref<PageState>('loading')
const progressRows = ref<
  Array<{
    topic_id: string
    mastery_level: string
  }>
>([])
const topicIndex = ref<TopicIndexRow[]>([])

/** Page-local navigation state — nothing survives a remount. */
const selectedSubject = ref('')
const selectedDomain = ref('')
const selectedTopicLevel = ref(false)
/** Level breadcrumb: L1 names the active subject/domain, L2 the topic layer. */
const levelLabel = computed(() => {
  if (selectedTopicLevel.value) {
    const subjectName = subjects.value.find((s) => s.id === selectedSubject.value)?.displayName ?? selectedSubject.value
    const domainName = domains.value.find((d) => d.domain === selectedDomain.value)?.displayName ?? selectedDomain.value
    return `L2 · ${subjectName} · ${domainName}`
  }
  if (selectedSubject.value) {
    const subjectName = subjects.value.find((s) => s.id === selectedSubject.value)?.displayName ?? selectedSubject.value
    return `L1 · ${subjectName}`
  }
  return `L0 · ${t('learning.subject.all')}`
})

const oceanRef = ref<InstanceType<typeof KnowledgeOcean3D> | null>(null)
const stageRef = ref<HTMLElement | null>(null)
const viewWidth = ref(800)
const viewHeight = ref(600)

const progressByTopicId = computed(
  () => new Map(progressRows.value.map((row) => [row.topic_id, row.mastery_level])),
)

/** Shared total/mastered aggregation for both L0 islands and L1 region tiles. */
function reduceMastery(
  rows: TopicIndexRow[],
  keyOf: (row: TopicIndexRow) => string,
): Map<string, { total: number; mastered: number }> {
  const result = new Map<string, { total: number; mastered: number }>()
  for (const row of rows) {
    const key = keyOf(row)
    const stats = result.get(key) ?? { total: 0, mastered: 0 }
    stats.total++
    if (progressByTopicId.value.get(row.id) === 'mastered') stats.mastered++
    result.set(key, stats)
  }
  return result
}

/** Same mastery口径 as LearningMapPage: topic index rows are the denominator. */
const subjects = computed<OceanSubject[]>(() => {
  const bySubject = reduceMastery(topicIndex.value, (row) => row.subject)
  return Array.from(bySubject.entries())
    .map(([id, stats]) => {
      const theme = getContinentTheme(id)
      return {
        id,
        terrain: theme.terrain,
        displayName: t(`learning.subject.${id}`, id),
        icon: theme.icon,
        topicCount: stats.total,
        masteredCount: stats.mastered,
        masteryRatio: stats.total > 0 ? stats.mastered / stats.total : 0,
      }
    })
    .sort((a, b) => a.displayName.localeCompare(b.displayName))
})

const domains = computed<OceanDomain[]>(() => {
  if (!selectedSubject.value) return []
  const byDomain = reduceMastery(
    topicIndex.value.filter((row) => row.subject === selectedSubject.value),
    (row) => row.domain || '__other__',
  )
  return Array.from(byDomain.entries()).map(([domain, stats]) => ({
    id: composeDomainId(selectedSubject.value, domain),
    subject: selectedSubject.value,
    domain,
    displayName: domainLabel(t, domain),
    topicCount: stats.total,
    masteredCount: stats.mastered,
    masteryRatio: stats.total > 0 ? stats.mastered / stats.total : 0,
  }))
})

const topics = computed<ConstellationTopic[]>(() => {
  if (!selectedSubject.value || !selectedDomain.value) return []
  return topicIndex.value
    .filter(
      (row) =>
        row.subject === selectedSubject.value &&
        (row.domain || '__other__') === selectedDomain.value,
    )
    .map((row) => ({
      id: row.id,
      displayName:
        topicDisplayName({
          name: row.name,
          name_zh: row.name_zh,
          description: '',
          description_zh: null,
        }) || row.id,
      masteryLevel: progressByTopicId.value.get(row.id) ?? 'available',
    }))
})

/** The light index has no prerequisite detail — nodes stay isolated. */
const edges = computed<ConstellationEdge[]>(() => [])

const visibleTopicRows = computed(() =>
  topicIndex.value.filter((row) => {
    if (selectedTopicLevel.value) {
      return (
        row.subject === selectedSubject.value &&
        (row.domain || '__other__') === selectedDomain.value
      )
    }
    if (selectedSubject.value) return row.subject === selectedSubject.value
    return true
  }),
)

const masteryStats = computed(() => {
  let total = 0
  let mastered = 0
  for (const row of visibleTopicRows.value) {
    total++
    if (progressByTopicId.value.get(row.id) === 'mastered') mastered++
  }
  return { total, mastered }
})

const masterySummary = computed(() =>
  t('learning.ocean3d.mastered', masteryStats.value),
)

const nextTopic = computed<{ id: string; label: string } | null>(() => {
  for (const row of visibleTopicRows.value) {
    if (progressByTopicId.value.get(row.id) === 'mastered') continue
    return {
      id: row.id,
      label: row.name_zh || row.name || row.id,
    }
  }
  return null
})

function onNextTopic(): void {
  if (nextTopic.value) void router.push(`/learning/topic/${nextTopic.value.id}`)
}

async function load(): Promise<void> {
  state.value = 'loading'
  try {
    const [progress, index] = await Promise.all([
      getMyLearningMapIndex(),
      getTopicIndex(),
    ])
    progressRows.value = progress
    topicIndex.value = index
    state.value = 'content'
  } catch {
    state.value = 'error'
  }
}

function onPreview(): void {
  // Preview HUD belongs to T14 — deliberately a no-op here.
}

function onSelectSubject(subject: string): void {
  applySubject(subject)
}

function onSelectDomain(payload: { subject: string; domain: string }): void {
  // The 3D scene emits the composite domain id (`subject:domain`); the topic
  // index stores the bare domain. Accept both shapes so either event source
  // yields the same topic layer.
  applyDomain(payload.subject, parseDomainId(payload.domain, payload.subject))
}

/** One transition function for component events and camera gestures. */
function onOceanNavigation(node: OceanNodeRef | null): void {
  if (!node) {
    applyZoomOut()
    return
  }
  const domain = domains.value.find(
    (candidate) =>
      candidate.id === node.id ||
      (candidate.subject === (node.subject ?? selectedSubject.value) &&
        candidate.domain === node.id),
  )
  if (domain) {
    applyDomain(domain.subject, domain.domain)
    return
  }
  if (node.subject) {
    applyDomain(node.subject, node.id)
    return
  }
  applySubject(node.id)
}

function applySubject(subject: string): void {
  selectedSubject.value = subject
  selectedDomain.value = ''
  selectedTopicLevel.value = false
  void nextTick(() => {
    const cluster = oceanRef.value?.getActiveCluster()
    if (cluster) void oceanRef.value?.diveTo(cluster)
  })
}

function applyDomain(subject: string, domain: string): void {
  selectedSubject.value = subject
  selectedDomain.value = domain
  selectedTopicLevel.value = true
}

function onBackToOcean(): void {
  selectedTopicLevel.value = false
}

/** Pinch-out over the opaque 2D layer is the only gesture that reaches it. */
const topicPinch = usePinchGesture({ onPinchOut: applyZoomOut })

function onTopicTouchStart(event: TouchEvent): void {
  topicPinch.onTouchStart(event)
}

function onTopicTouchMove(event: TouchEvent): void {
  topicPinch.onTouchMove(event)
}

function onTopicTouchEnd(): void {
  topicPinch.onTouchEnd()
}

function onZoomOut(): void {
  applyZoomOut()
}

function applyZoomOut(): void {
  selectedSubject.value = ''
  selectedDomain.value = ''
  selectedTopicLevel.value = false
  void oceanRef.value?.resetCamera()
}

function onSelectTopic(payload: { id: string }): void {
  void router.push(`/learning/topic/${payload.id}`)
}

function updateViewport(): void {
  viewWidth.value = Math.max(stageRef.value?.clientWidth ?? 0, 1)
  viewHeight.value = Math.max(stageRef.value?.clientHeight ?? 0, 1)
}

onMounted(() => {
  updateViewport()
  window.addEventListener('resize', updateViewport)
  void load()
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateViewport)
  topicPinch.reset()
})
</script>

<style scoped>
.learning-ocean-3d-page {
  position: relative;
  width: 100%;
  min-height: 100vh;
  background: var(--color-canvas);
}

.ocean3d-hud {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  z-index: 1;
  padding: 16px;
  pointer-events: none;
  text-align: center;
}

.ocean3d-hud__progress {
  display: flex;
  flex-direction: column;
  align-items: center;
  pointer-events: auto;
}

.ocean3d-hud__title {
  margin: 0;
  color: var(--color-ink);
  font-size: 22px;
}

.ocean3d-hud__subtitle,
.ocean3d-hud__level {
  margin: 4px 0 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--color-primary);
}

.ocean3d-hud__hint {
  margin: 4px 0 0;
  color: var(--color-muted);
  font-size: 13px;
}

.ocean3d-hud__mastery,
.ocean3d-hud__all-mastered {
  margin: 4px 0 0;
  color: var(--color-ink);
  font-size: 13px;
  font-weight: 600;
}

.ocean3d-hud__legend {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 4px 12px;
  margin: 4px 0 0;
  color: var(--color-muted);
  font-size: 11px;
}

.ocean3d-hud__next {
  min-width: 44px;
  min-height: 44px;
  margin-top: 6px;
  padding: 6px 16px;
  border: none;
  border-radius: var(--radius-pill, 999px);
  background: var(--color-primary);
  color: var(--color-on-dark, #fff);
  font-size: 13px;
  cursor: pointer;
  pointer-events: auto;
}

.ocean3d-stage {
  position: relative;
  width: 100%;
  height: 100vh;
  overflow: hidden;
}

.ocean3d-topic-layer {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: var(--color-canvas);
}

.ocean3d-topic-layer__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border-bottom: 1px solid var(--color-hairline);
}

.ocean3d-topic-layer__back,
.ocean3d-zoom-out {
  min-height: 44px;
  padding: 6px 16px;
  border: 1px solid var(--color-hairline);
  border-radius: var(--radius-pill, 999px);
  background: var(--color-surface-card);
  color: var(--color-ink);
  font-size: 14px;
  cursor: pointer;
}

.ocean3d-topic-layer__count {
  color: var(--color-muted);
  font-size: 13px;
}

.ocean3d-topic-layer__canvas {
  flex: 1;
  width: 100%;
  min-height: 0;
}

.ocean3d-zoom-out {
  position: absolute;
  bottom: 72px;
  left: 16px;
  z-index: 2;
}

.ocean3d-message {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 48px 16px;
  color: var(--color-body);
  text-align: center;
}

.ocean3d-message__retry {
  min-height: 44px;
  padding: 0 24px;
  border: none;
  border-radius: var(--radius-pill, 999px);
  background: var(--color-primary);
  color: var(--color-on-dark, #fff);
  cursor: pointer;
}
</style>
