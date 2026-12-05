<template>
  <van-popup
    v-if="open || stage === 'topic'"
    :show="open || stage === 'topic'"
    position="bottom"
    round
    teleport="body"
    class="castle-knowledge-popup"
    :style="{ height: panelHeight, bottom: panelBottomOffset }"
    safe-area-inset-bottom
    @update:show="onPopupUpdate"
  >
    <section class="castle-knowledge" data-test="castle-knowledge-panel">
      <header class="castle-knowledge__header">
        <button type="button" class="castle-knowledge__back" data-test="castle-knowledge-back" @click="backOrClose">
          {{ stage === 'topic' ? '‹ ' + t('learning.castle3d.back') : '✕' }}
        </button>
        <h2>{{ stage === 'subject' ? subjectName : topicTitle }}</h2>
        <span class="castle-knowledge__level">{{ t('learning.castle3d.levelBadge', { level: level }) }}</span>
      </header>

      <div v-if="loading" class="castle-knowledge__loading">{{ t('learning.castle3d.loading') }}</div>

      <div v-else-if="stage === 'subject' && tower" class="castle-knowledge__body">
        <p class="castle-knowledge__summary">
          {{ t('learning.castle.towers', { mastered: tower?.mastered_count ?? 0, total: tower?.total_count ?? 0 }) }}
          · {{ t('learning.castle3d.subjectDomains', { count: domains.length }) }}
        </p>
        <van-progress :percentage="progressPercent" :show-pivot="false" color="var(--color-primary)" />

        <div class="castle-knowledge__actions">
          <button type="button" class="castle-knowledge__btn" data-test="castle-knowledge-graph" @click="openFirstTopic">
            {{ t('learning.castle3d.knowledgeGraph') }}
          </button>
          <button type="button" class="castle-knowledge__btn castle-knowledge__btn--primary" data-test="castle-knowledge-continue" @click="startRecommended">
            {{ t('learning.castle3d.continueLearning') }}
          </button>
        </div>

        <h3>{{ t('learning.castle3d.knowledgeDomains') }}</h3>
        <div v-for="domain in domains" :key="domain.name" class="castle-knowledge__domain">
          <button
            type="button"
            class="castle-knowledge__domain-toggle"
            data-test="castle-knowledge-domain-toggle"
            :aria-expanded="expanded.has(domain.name)"
            @click="toggleDomain(domain.name)"
          >
            <span>{{ domain.label }}</span>
            <span>{{ t('learning.castle.towers', { mastered: domain.mastered, total: domain.topics.length }) }}</span>
          </button>
          <div v-if="expanded.has(domain.name)" class="castle-knowledge__topics">
            <button
              v-for="topic in domain.topics"
              :key="topic.id"
              type="button"
              class="castle-knowledge__topic"
              data-test="castle-knowledge-topic"
              @click="selectTopic(topic.id)"
            >
              <span>{{ topic.label }}</span>
              <span class="castle-knowledge__status">{{ statusLabel(statusOf(topic.id)) }}</span>
            </button>
          </div>
        </div>
      </div>

      <div v-else-if="stage === 'topic'" class="castle-knowledge__body">
        <p class="castle-knowledge__meta">{{ subjectName }} · {{ selectedTopicDomainLabel }}</p>
        <p class="castle-knowledge__description">{{ topicDescription }}</p>
        <p class="castle-knowledge__status">{{ statusLabel(statusOf(selectedTopicId ?? '')) }}</p>

        <div class="castle-knowledge__relations">
          <strong>{{ t('learning.prerequisites') }}</strong>
          <span v-if="!prerequisites.length">{{ t('learning.castle3d.noPrerequisites') }}</span>
          <button v-for="edge in prerequisites" :key="edge.topic.id" type="button" @click="selectTopic(edge.topic.id)">
            {{ localizedName(edge.topic) }}
          </button>
        </div>
        <div class="castle-knowledge__relations">
          <strong>{{ t('learning.castle3d.relatedTopics') }}</strong>
          <span v-if="!dependents.length">{{ t('learning.castle3d.noRelated') }}</span>
          <button v-for="edge in dependents" :key="edge.topic.id" type="button" @click="selectTopic(edge.topic.id)">
            {{ localizedName(edge.topic) }}
          </button>
        </div>

        <button
          type="button"
          class="castle-knowledge__btn castle-knowledge__btn--primary castle-knowledge__start"
          data-test="castle-knowledge-start"
          @click="startSelected"
        >
          {{ statusOf(selectedTopicId ?? '') === 'mastered' ? t('learning.startReview') : t('learning.startPractice') }}
        </button>
      </div>
    </section>
  </van-popup>
</template>

<script setup lang="ts">
defineOptions({ name: 'CastleKnowledgePanel' })

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  getTopicDetail,
  getTopicGraph,
  getTopicIndex,
  getMyLearningMap,
  type CastleTower,
  type CastleWindow,
  type ProgressResponse,
  type TopicGraphResponse,
  type TopicIndexRow,
  type TopicResponse,
} from '@/api/learning'
import { useLocalizedTopic } from '@/composables/useLocalizedTopic'
import { domainLabel } from '@/utils/domainLabel'

type Stage = 'subject' | 'topic'
type LearningMode = 'practice' | 'review'

const props = defineProps<{
  open: boolean
  subject: string
  tower: CastleTower | null
  windows: CastleWindow[]
}>()

const emit = defineEmits<{
  close: []
  'start-topic': [topicId: string, mode: LearningMode]
}>()

const { t, locale } = useI18n()
const route = useRoute()
const { topicDisplayName, topicDescription: localizedDescription } = useLocalizedTopic()

const stage = ref<Stage>('subject')
const loading = ref(false)
const rows = ref<TopicIndexRow[]>([])
const progress = ref<ProgressResponse[]>([])
const expanded = ref<Set<string>>(new Set())
const selectedTopicId = ref<string | null>(null)
const selectedTopic = ref<TopicResponse | null>(null)
const graph = ref<TopicGraphResponse | null>(null)

const TABBAR_CLEARANCE_PX = 8
const MAX_PANEL_HEIGHT_PX = 480

const viewportHeight = ref(typeof window === 'undefined' ? 900 : window.innerHeight)
const panelHeight = computed(() => `${Math.min(Math.round(viewportHeight.value * 0.52), MAX_PANEL_HEIGHT_PX, viewportHeight.value - TABBAR_CLEARANCE_PX)}px`)
const panelBottomOffset = computed(() => `calc(${TABBAR_CLEARANCE_PX}px + env(safe-area-inset-bottom))`)

function onViewportResize(): void {
  viewportHeight.value = window.innerHeight
}

onMounted(() => {
  onViewportResize()
  window.addEventListener('resize', onViewportResize)
})

const subjectName = computed(() => {
  const key = `learning.subject.${props.subject}`
  const translated = t(key)
  return translated === key ? t(`learning.castle3d.landmark.${props.subject}`, props.subject) : translated
})

const level = computed(() => {
  const ratio = props.tower && props.tower.total_count > 0
    ? props.tower.mastered_count / props.tower.total_count
    : 0
  return Math.min(5, Math.max(1, Math.floor(ratio * 5) + 1))
})

const progressPercent = computed(() => {
  if (!props.tower || props.tower.total_count === 0) return 0
  return Math.round((props.tower.mastered_count / props.tower.total_count) * 100)
})

const domains = computed(() => {
  const byDomain = new Map<string, TopicIndexRow[]>()
  for (const row of rows.value.filter((r) => r.subject === props.subject)) {
    const key = row.domain || '__other__'
    const list = byDomain.get(key) ?? []
    list.push(row)
    byDomain.set(key, list)
  }
  const floorDomains = new Set((props.tower?.floors ?? []).map((f) => f.domain))
  const keys = [...byDomain.keys()].sort((a, b) => {
    const ai = floorDomains.has(a) ? 0 : 1
    const bi = floorDomains.has(b) ? 0 : 1
    return ai - bi || a.localeCompare(b)
  })
  return keys.map((name) => ({
    name,
    label: domainLabel(t, name),
    topics: byDomain.get(name)!.map((row) => ({
      id: row.id,
      label: localizedName(row),
    })),
    mastered: (byDomain.get(name) ?? []).filter((row) => statusOf(row.id) === 'mastered').length,
  }))
})

const topicTitle = computed(() => (selectedTopic.value ? localizedName(selectedTopic.value) : ''))

const topicDescription = computed(() => {
  if (!selectedTopic.value) return ''
  return locale.value.startsWith('zh')
    ? selectedTopic.value.description_zh || selectedTopic.value.description
    : selectedTopic.value.description || selectedTopic.value.description_zh || ''
})

const selectedTopicDomainLabel = computed(() => {
  const domain = selectedTopic.value?.domain
  return domain ? domainLabel(t, domain) : ''
})

const prerequisites = computed(() => graph.value?.prerequisites ?? [])
const dependents = computed(() => graph.value?.dependents ?? [])

function localizedName(topic: TopicIndexRow | TopicResponse): string {
  if ('description' in topic) return topicDisplayName(topic)
  return ((locale.value.startsWith('zh') && topic.name_zh) || topic.name || topic.id) as string
}

function statusOf(topicId: string): string {
  return progress.value.find((row) => row.topic_id === topicId)?.mastery_level ?? 'available'
}

function statusLabel(status: string): string {
  if (status === 'mastered') return t('learning.castle3d.mastered')
  if (status === 'learning') return t('learning.castle3d.learning')
  if (status === 'review') return t('learning.castle.windowReview')
  return t('learning.castle3d.notStarted')
}

function modeFor(topicId: string): LearningMode {
  const window = props.windows.find((w) => w.topic_id === topicId)
  if (window?.reason === '复习到期') return 'review'
  const status = statusOf(topicId)
  return status === 'mastered' || status === 'review' ? 'review' : 'practice'
}

function toggleDomain(name: string): void {
  const next = new Set(expanded.value)
  if (next.has(name)) next.delete(name)
  else next.add(name)
  expanded.value = next
}

async function selectTopic(topicId: string): Promise<void> {
  stage.value = 'topic'
  selectedTopicId.value = topicId
  loading.value = true
  try {
    const [detail, topicGraph] = await Promise.all([
      getTopicDetail(topicId),
      getTopicGraph(topicId),
    ])
    selectedTopic.value = detail
    graph.value = topicGraph
  } finally {
    loading.value = false
  }
}

function openFirstTopic(): void {
  const first = domains.value.flatMap((d) => d.topics)[0]
  if (first) void selectTopic(first.id)
}

function startRecommended(): void {
  const window = props.windows[0]
  if (window) {
    emit('start-topic', window.topic_id, window.reason === '复习到期' ? 'review' : 'practice')
    return
  }
  const first = domains.value.flatMap((d) => d.topics).find((topic) => statusOf(topic.id) !== 'mastered')
  if (first) emit('start-topic', first.id, modeFor(first.id))
}

function startSelected(): void {
  if (!selectedTopicId.value) return
  emit('start-topic', selectedTopicId.value, modeFor(selectedTopicId.value))
  sessionStorage.setItem('castle3d:restoreTopic', selectedTopicId.value)
  sessionStorage.setItem('castle3d:restoreSubject', props.subject)
}

function onPopupUpdate(show: boolean): void {
  if (show) return
  if (stage.value === 'topic') {
    stage.value = 'subject'
    selectedTopic.value = null
    graph.value = null
    return
  }
  emit('close')
}

onBeforeUnmount(() => window.removeEventListener('resize', onViewportResize))

function backOrClose(): void {
  if (stage.value === 'topic') {
    stage.value = 'subject'
    selectedTopic.value = null
    graph.value = null
    return
  }
  emit('close')
}

watch(
  () => [props.open, props.subject] as const,
  async ([open, subject]) => {
    if (!open || !subject) {
      const restore = sessionStorage.getItem('castle3d:restoreTopic')
      if (route.path === '/learning/castle-3d' && restore) {
        sessionStorage.removeItem('castle3d:restoreTopic')
        sessionStorage.removeItem('castle3d:restoreSubject')
        void selectTopic(restore)
      }
      return
    }
    stage.value = 'subject'
    selectedTopic.value = null
    graph.value = null
    expanded.value = new Set((props.tower?.floors ?? []).map((f) => f.domain))
    loading.value = true
    try {
      const [index, map] = await Promise.all([getTopicIndex(), getMyLearningMap()])
      rows.value = index
      progress.value = map
    } finally {
      loading.value = false
    }
  },
  { immediate: true },
)
</script>

<style scoped>
.castle-knowledge-popup {
  max-width: none;
  --van-popup-background: transparent;
  background: linear-gradient(180deg, rgb(255 253 246 / 0%), rgb(255 253 246 / 96%) 14%);
  border-top: 1px solid rgb(255 255 255 / 90%);
  box-shadow: 0 -10px 30px rgb(28 48 42 / 18%);
}

.castle-knowledge-popup :deep(.van-popup__header) {
  padding-top: 4px;
}

.castle-knowledge {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
  background: var(--color-surface-card, #fffdf6);
  color: var(--color-ink);
}

.castle-knowledge__header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--color-hairline);
}

.castle-knowledge__header h2 {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  font-size: 18px;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.castle-knowledge__back,
.castle-knowledge__btn,
.castle-knowledge__domain-toggle,
.castle-knowledge__topic {
  min-height: 44px;
  border: 1px solid var(--color-hairline);
  border-radius: 12px;
  background: var(--color-surface-card);
  color: var(--color-ink);
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}

.castle-knowledge__back {
  min-width: 44px;
  padding: 0 10px;
}

.castle-knowledge__level {
  flex: none;
  color: var(--color-muted);
  font-size: 12px;
}

.castle-knowledge__body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 0;
}

.castle-knowledge__summary,
.castle-knowledge__meta,
.castle-knowledge__description,
.castle-knowledge__status {
  margin: 6px 0;
  color: var(--color-muted);
  font-size: 13px;
}

.castle-knowledge__actions {
  display: flex;
  gap: 8px;
  margin: 12px 0;
}

.castle-knowledge__btn {
  flex: 1;
  padding: 0 12px;
}

.castle-knowledge__btn--primary,
.castle-knowledge__start {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: var(--color-on-dark, #fff);
}

.castle-knowledge__start {
  width: 100%;
  margin-top: 12px;
}

.castle-knowledge__domain {
  margin: 8px 0;
  border: 1px solid var(--color-hairline);
  border-radius: 14px;
  overflow: hidden;
}

.castle-knowledge__domain-toggle {
  display: flex;
  justify-content: space-between;
  width: 100%;
  border: 0;
  border-radius: 0;
  text-align: left;
}

.castle-knowledge__topics {
  padding: 4px 8px 8px;
}

.castle-knowledge__topic {
  display: flex;
  justify-content: space-between;
  width: 100%;
  margin-top: 4px;
  min-height: 40px;
  padding: 0 10px;
  border-color: transparent;
  background: var(--color-canvas);
  font-size: 13px;
  text-align: left;
}

.castle-knowledge__status {
  flex: none;
}

.castle-knowledge__relations {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
  font-size: 13px;
}

.castle-knowledge__relations strong {
  width: 100%;
}

.castle-knowledge__relations button {
  min-height: 36px;
  padding: 0 10px;
  border: 1px solid var(--color-hairline);
  border-radius: 999px;
  background: var(--color-canvas);
  color: var(--color-ink);
  font: inherit;
  cursor: pointer;
}

@media (min-width: 701px) {
  .castle-knowledge-popup {
    left: auto;
    right: 0;
    transform: none;
  }
}
</style>
