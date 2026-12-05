<template>
  <div class="learning-castle-3d-page">
    <van-nav-bar
      :title="t('learning.castle3d.myKingdom')"
      left-arrow
      fixed
      @click-left="router.back()"
      placeholder
    />

    <main class="castle3d-main">
      <RoleShimmer v-if="state === 'loading'" variant="clay-pulse" data-test="castle3d-skeleton" />

      <div v-else-if="state === 'error'" class="castle3d-error" data-test="castle3d-error">
        <span class="castle3d-error__icon" aria-hidden="true">🏰</span>
        <p class="castle3d-error__title">{{ t('learning.castle.errorTitle') }}</p>
        <button type="button" class="castle3d-error__retry" data-test="castle3d-retry" @click="load">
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
        @window-select="onWindowSelect"
      />

      <div v-else-if="castle" class="castle3d-stage" data-test="castle3d-stage">
        <CastlePanorama
          ref="panoramaRef"
          :castle="castle"
          :new-topic-id="newTopicId"
          :new-subject="newSubject"
          :new-domain="newDomain"
          :preview-stage="previewStage || undefined"
          @tower-select="onTowerSelect"
          @window-select="onWindowSelect"
        />
      </div>
    </main>

    <CastleKnowledgePanel
      :open="panelOpen"
      :subject="selectedSubject ?? ''"
      :tower="selectedTower"
      :windows="towerWindows"
      @close="closePanel"
      @start-topic="onStartTopic"
    />
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'LearningCastle3DPage' })

import { ref, computed, onMounted, onActivated, onBeforeUnmount, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  fetchCastle,
  getTopicDetail,
  type CastleIndex,
  type CastleTower,
  type CastleWindow,
} from '@/api/learning'
import KnowledgeCastle from '@/components/learning/KnowledgeCastle.vue'
import RoleShimmer from '@/components/RoleShimmer.vue'
import CastlePanorama from '@/components/learning/castle3d/CastlePanorama.vue'
import CastleKnowledgePanel from '@/components/learning/castle3d/CastleKnowledgePanel.vue'
import { isWebGLAvailable } from '@/composables/useWebGLAvailable'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

// WebGPU and WebGL2 both support the panorama renderer; only downgrade to
// the 2D castle when neither rendering API is present.
const renderApiAvailable = ref(
  typeof navigator !== 'undefined' && 'gpu' in navigator
    ? true
    : isWebGLAvailable(),
)
const castle = ref<CastleIndex | null>(null)
const state = ref<'loading' | 'error' | 'content'>('loading')
const selectedSubject = ref<string | null>(null)
const newTopicId = ref<string | null>(null)
const newSubject = ref<string | null>(null)
const newDomain = ref<string | null>(null)

const previewStage = import.meta.env.DEV
  ? Math.min(5, Math.max(0, Math.round(Number(route.query.previewStage) || 0)))
  : 0

const panoramaRef = ref<InstanceType<typeof CastlePanorama> | null>(null)
const panelOpen = ref(false)

const selectedTower = computed<CastleTower | null>(() => {
  if (!selectedSubject.value || !castle.value) return null
  return castle.value.towers.find((tw) => tw.subject === selectedSubject.value) ?? null
})

const towerWindows = computed<CastleWindow[]>(() => {
  if (!selectedSubject.value || !castle.value) return []
  return castle.value.windows.filter((w) => w.subject === selectedSubject.value)
})

async function load(): Promise<void> {
  if (!castle.value) state.value = 'loading'
  try {
    castle.value = await fetchCastle()
    state.value = 'content'
  } catch {
    if (!castle.value) state.value = 'error'
  }
}

function onTowerSelect(subject: string): void {
  selectedSubject.value = subject
  panelOpen.value = true
  void panoramaRef.value?.focusTower(subject)
}

async function closePanel(): Promise<void> {
  panelOpen.value = false
  selectedSubject.value = null
  await nextTick()
  void panoramaRef.value?.resetCamera()
}

function onWindowSelect(win: CastleWindow): void {
  const mode = win.reason === '复习到期' ? 'review' : 'practice'
  router.push(`/learning/practice/${win.topic_id}?mode=${mode}`)
}

function onStartTopic(topicId: string, mode: 'practice' | 'review'): void {
  router.push(`/learning/practice/${topicId}?mode=${mode}`)
}

async function resolveNewTopicAnchor(topicId: string): Promise<void> {
  try {
    const topic = await getTopicDetail(topicId)
    newSubject.value = topic.subject
    newDomain.value = topic.domain
  } catch {
    // Ignore — the brick-drop animation just won't play.
  }
}

onMounted(() => {
  const q = route.query.new
  newTopicId.value = typeof q === 'string' && q.length > 0 ? q : null
  if (newTopicId.value) {
    router.replace({ query: { ...route.query, new: undefined } })
    void resolveNewTopicAnchor(newTopicId.value)
  }
  void load()
})

onActivated(() => {
  void load()
})

onBeforeUnmount(() => {
  panelOpen.value = false
  selectedSubject.value = null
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
