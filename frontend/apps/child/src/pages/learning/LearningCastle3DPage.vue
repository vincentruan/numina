<template>
  <div class="learning-castle-3d-page">
    <van-nav-bar
      left-arrow
      fixed
      @click-left="router.back()"
      placeholder
    ></van-nav-bar>

    <main class="castle3d-main">
      <RoleShimmer v-if="state === 'loading'" variant="clay-pulse" data-test="castle3d-skeleton"></RoleShimmer>

      <div v-else-if="state === 'error'" class="castle3d-error" data-test="castle3d-error">
        <span class="castle3d-error__icon" aria-hidden="true">🏰</span>
        <p class="castle3d-error__title">{{ t('learning.castle.errorTitle') }}</p>
        <button type="button" class="castle3d-error__retry" data-test="castle3d-retry" @click="retryLoad">
          {{ t('learning.castle.errorRetry') }}
        </button>
      </div>

      <KnowledgeCastle
        v-else-if="!renderApiAvailable"
        :castle="castle"
        :state="state"
        :new-topic-id="newTopicId"
        :new-subject="newSubject"
        :new-domain="newDomain"
        @retry="load"
      />

      <UniverseScene
        v-else-if="model"
        ref="sceneRef"
        class="castle3d-stage"
        :model="model"
        :level="level"
        :focus-id="focusId"
        :title="sceneTitle"
        :progress-text="progressText"
        :progress-ratio="progressRatio"
        :breadcrumb="breadcrumb"
        :stage-statuses="stageStatuses"
        :action-label="actionLabel"
        :current-topic-id="currentTopicId ?? undefined"
        @select-subject="onSelectSubject"
        @select-island="onSelectIsland"
        @select-stage="onSelectStage"
        @start-topic="onStartTopic"
        @back="onBack"
        @renderer-state="onRendererState"
      ></UniverseScene>
    </main>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'LearningCastle3DPage' })

import { ref, computed, onMounted, onActivated, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  fetchCastle,
  getTopicDetail,
  type CastleIndex,
} from '@/api/learning'
import KnowledgeCastle from '@/components/learning/KnowledgeCastle.vue'
import RoleShimmer from '@/components/RoleShimmer.vue'
import UniverseScene from '@/components/learning/knowledgeUniverse/UniverseScene.vue'
import {
  buildUniverseModel,
  loadIsland,
  loadUniverseSummary,
  refreshUniverseSummary,
} from '@/components/learning/knowledgeUniverse/universeData'
import { isWebGLAvailable } from '@/composables/useWebGLAvailable'
import type { UniverseSceneLevel } from '@/components/learning/knowledgeUniverse/UniverseSceneBuilder'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const renderApiAvailable = ref(
  typeof navigator !== 'undefined' && 'gpu' in navigator
    ? true
    : isWebGLAvailable(),
)
const castle = ref<CastleIndex | null>(null)
const model = ref<ReturnType<typeof buildUniverseModel> | null>(null)
const state = ref<'loading' | 'error' | 'content'>('loading')
const level = ref<UniverseSceneLevel>('universe')
const selectedSubject = ref<string | null>(null)
const selectedFamily = ref<string | null>(null)
const selectedStage = ref<string | null>(null)
const currentTopicId = ref<string | null>(null)
const newTopicId = ref<string | null>(null)
const newSubject = ref<string | null>(null)
const newDomain = ref<string | null>(null)

const sceneRef = ref<InstanceType<typeof UniverseScene> | null>(null)
const focusId = computed(() => level.value === 'planet'
  ? selectedSubject.value ?? undefined
  : level.value === 'island' ? selectedFamily.value ?? undefined : undefined)

const subjectNode = computed(() => model.value?.subjects.find((s) => s.subject === selectedSubject.value) ?? null)
const familyNode = computed(() => subjectNode.value?.families.find((f) => f.id === selectedFamily.value) ?? null)
const stageNode = computed(() => familyNode.value?.stages.find((s) => s.id === selectedStage.value) ?? null)

function landmarkTitle(kind: 'subject' | 'domain', value: string | undefined): string {
  if (!value) return t('learning.universe.universeTitle')
  const key = kind === 'domain' ? `learning.domains.${value}` : `learning.castle3d.landmark.${value}`
  const translated = t(key)
  return translated === key ? value : translated
}

const sceneTitle = computed(() => {
  if (level.value === 'planet') return landmarkTitle('subject', subjectNode.value?.subject)
  if (level.value === 'island') return landmarkTitle('domain', familyNode.value?.label)
  return t('learning.universe.universeTitle')
})

// Universe shows whole-tree mastery, planet shows the focused subject, island shows the
// selected domain. Previously planet and island both read familyNode, which is null on the
// planet level (no domain is selected yet), so panel B always rendered a meaningless 0/0.
const progressCounts = computed(() => {
  if (level.value === 'universe') {
    const mastered = model.value?.subjects.reduce((sum, s) => sum + s.masteredCount, 0) ?? 0
    const total = model.value?.subjects.reduce((sum, s) => sum + s.totalCount, 0) ?? 0
    return { mastered, total }
  }
  if (level.value === 'planet') {
    return { mastered: subjectNode.value?.masteredCount ?? 0, total: subjectNode.value?.totalCount ?? 0 }
  }
  const node = familyNode.value
  const mastered = node?.stages.filter((s) => s.status === 'mastered').length ?? 0
  return { mastered, total: node?.stages.length ?? 0 }
})

const progressText = computed(() => `${progressCounts.value.mastered}/${progressCounts.value.total}`)

const progressRatio = computed(() => {
  const { mastered, total } = progressCounts.value
  return total > 0 ? mastered / total : 0
})

const breadcrumb = computed(() => landmarkTitle('subject', subjectNode.value?.subject))

const stageStatuses = computed(() => (familyNode.value?.stages ?? []).map((stage) => stage.status))

const actionLabel = computed(() => {
  if (level.value === 'island' && !currentTopicId.value) return t('learning.universe.universeChoose')
  if (!currentTopicId.value) return t('learning.universe.universeExplore')
  return stageNode.value?.status === 'review' || stageNode.value?.status === 'mastered'
    ? t('learning.universe.universeReview')
    : t('learning.universe.universeStart')
})

function onRendererState(backend: 'webgpu' | 'webgl2' | 'unavailable'): void {
  if (backend === 'unavailable') renderApiAvailable.value = false
}

async function retryLoad(): Promise<void> {
  await load(false)
}

async function load(refresh = false): Promise<void> {
  if (!castle.value) state.value = 'loading'
  try {
    if (refresh) refreshUniverseSummary()
    castle.value = await fetchCastle()
    model.value = buildUniverseModel(await loadUniverseSummary())
    state.value = 'content'
    if (newTopicId.value) restoreNewTopic(newTopicId.value)
  } catch {
    if (!castle.value) state.value = 'error'
  }
}

function restoreNewTopic(topicId: string): void {
  const found = (model.value?.subjects ?? []).flatMap((subject) =>
    subject.families.flatMap((family) =>
      family.stages
        .filter((stage) => stage.topicIds.includes(topicId))
        .map((stage) => ({ subject, family, stage })),
    ),
  )[0]
  if (!found) return
  selectedSubject.value = found.subject.subject
  selectedFamily.value = found.family.id
  selectedStage.value = found.stage.id
  currentTopicId.value = topicId
  level.value = 'island'
  void sceneRef.value?.restore?.()
}

function onSelectSubject(subject: string): void {
  selectedSubject.value = subject
  selectedFamily.value = null
  selectedStage.value = null
  level.value = 'planet'
}

async function onSelectIsland(familyId: string): Promise<void> {
  selectedFamily.value = familyId
  level.value = 'island'
  try {
    const input = await loadIsland(familyId)
    model.value = buildUniverseModel(input)
  } catch {
    // Keep the summary model; stages remain in the single fallback station.
  }
  const stages = familyNode.value?.stages ?? []
  const preferred = stages.find((stage) => stage.status === 'review' || stage.status === 'learning') ?? stages[0]
  selectedStage.value = preferred?.id ?? null
  currentTopicId.value = preferred?.topicIds[0] ?? null
}

function onSelectStage(stageId: string): void {
  selectedStage.value = stageId
  const stage = stageNode.value
  if (stage?.topicIds[0]) currentTopicId.value = stage.topicIds[0]
}

function onBack(): void {
  if (level.value === 'island') {
    level.value = 'planet'
    selectedStage.value = null
  } else if (level.value === 'planet') {
    level.value = 'universe'
    selectedSubject.value = null
    selectedFamily.value = null
  }
}

function onStartTopic(topicId: string): void {
  if (!topicId) return
  const stage = stageNode.value
  const mode = stage?.status === 'review' || stage?.status === 'mastered' ? 'review' : 'practice'
  router.push(`/learning/practice/${topicId}?mode=${mode}`)
}

async function resolveNewTopicAnchor(topicId: string): Promise<void> {
  try {
    const topic = await getTopicDetail(topicId)
    newSubject.value = topic.subject
    newDomain.value = topic.domain
  } catch {
    // Celebration is optional; learning remains available.
  }
}

onMounted(() => {
  refreshUniverseSummary()
  const q = route.query.new
  newTopicId.value = typeof q === 'string' && q.length > 0 ? q : null
  if (newTopicId.value) {
    router.replace({ query: { ...route.query, new: undefined } })
    void resolveNewTopicAnchor(newTopicId.value)
  }
  void load()
})

onActivated(() => {
  void load(true)
})

onBeforeUnmount(() => {
  level.value = 'universe'
  selectedSubject.value = null
  selectedFamily.value = null
  selectedStage.value = null
})
</script>

<style scoped>
.learning-castle-3d-page {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  min-height: 0;
  overflow: hidden;
  background: var(--color-canvas);
}

.castle3d-main {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.castle3d-stage {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.castle3d-stage :deep(.castle-toolbar) {
  top: 12px;
  right: 10px;
  bottom: auto;
  gap: 4px;
  padding: 5px;
  border: 1px solid rgb(255 255 255 / 60%);
  border-radius: 12px;
  background: rgb(255 252 241 / 78%);
  box-shadow: 0 4px 14px rgb(24 48 36 / 14%);
  transform: none;
  backdrop-filter: blur(8px);
}

.castle3d-stage :deep(.castle-toolbar__btn) {
  width: 36px;
  height: 36px;
  border-color: rgb(110 134 112 / 22%);
  border-radius: 9px;
  background: rgb(255 255 255 / 82%);
  color: #40544a;
  box-shadow: none;
  font-size: 15px;
}

.castle3d-stage :deep(.castle-toolbar__zoom) {
  min-width: 36px;
  background: rgb(91 110 96 / 9%);
  color: #607166;
  font-size: 9px;
}

.castle3d-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  padding: 24px;
  text-align: center;
}

.castle3d-error__icon {
  font-size: 40px;
}

.castle3d-error__title {
  margin: 8px 0;
  color: var(--color-body);
}

.castle3d-error__retry {
  min-height: 44px;
  padding: 0 24px;
  border: none;
  border-radius: 999px;
  background: var(--color-primary);
  color: var(--color-on-dark, #fff);
  cursor: pointer;
}

@media (max-width: 700px) {
  .castle3d-stage :deep(.castle-toolbar) {
    top: 8px;
    right: 8px;
    left: 8px;
    width: auto;
    max-width: calc(100% - 16px);
    flex-wrap: nowrap;
    justify-content: flex-end;
    overflow-x: auto;
  }
  .castle3d-stage :deep(.castle-toolbar__btn) {
    width: 32px;
    height: 32px;
    font-size: 13px;
  }
  .castle3d-stage :deep(.castle-toolbar__zoom) {
    min-width: 30px;
    font-size: 8px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .castle3d-stage :deep(.castle-toolbar__btn) {
    transition: none;
  }
}
</style>
