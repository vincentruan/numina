<template>
  <div class="knowledge-universe-page">
    <PageHeader :title="title" :show-back="true" />
    <main class="knowledge-universe-body">
      <RoleShimmer v-if="loading && !snapshot.nodes.length" variant="clay-pulse" />
      <div v-else-if="error && !snapshot.nodes.length" class="knowledge-universe-error" role="alert">
        <p>{{ error }}</p>
        <button type="button" @click="reload">{{ t('common.retry') }}</button>
      </div>
      <UniverseAtlas
        v-else
        :snapshot="snapshot"
        :force-web-gl="forceWebGL"
        :labels="atlasLabels"
        @activate="activate"
        @challenge="challenge"
        @retry="reload"
      />
    </main>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: 'KnowledgeUniverse3DPage' })

import { computed, onActivated, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useI18n } from 'vue-i18n'
import RoleShimmer from '@/components/RoleShimmer.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import UniverseAtlas from '@/features/knowledge-universe/UniverseAtlas.vue'
import { useKnowledgeUniverse } from '@/features/knowledge-universe/useKnowledgeUniverse'

const { t } = useI18n()
const route = useRoute()
const forceWebGL = new URLSearchParams(window.location.search).get('renderer') === 'webgl'
const {
  snapshot,
  loading,
  error,
  reload,
  syncFromQuery,
  activate,
  challenge,
} = useKnowledgeUniverse()

const title = computed(() => {
  if (snapshot.value.level === 'A') return t('knowledgeUniverse.title')
  return snapshot.value.title || t('knowledgeUniverse.title')
})

const atlasLabels = computed(() => ({
  loading: t('knowledgeUniverse.loading'),
  empty: t('knowledgeUniverse.empty'),
  gpuFallback: t('knowledgeUniverse.gpuFallback'),
  retry: t('knowledgeUniverse.retry'),
  practice: t('knowledgeUniverse.practice'),
  previous: t('knowledgeUniverse.previous'),
  next: t('knowledgeUniverse.next'),
  progress: t('knowledgeUniverse.progress'),
  page: t('knowledgeUniverse.page'),
}))

watch(
  () => route.query,
  (query) => syncFromQuery(query),
  { immediate: true, deep: true },
)

onMounted(() => void reload())
onActivated(() => void reload())
</script>

<style scoped>
.knowledge-universe-page {
  display: flex;
  flex-direction: column;
  height: 100dvh;
  min-height: 0;
  overflow: hidden;
  background: var(--color-canvas);
}

.knowledge-universe-body {
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.knowledge-universe-error {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--color-body);
}

.knowledge-universe-error button {
  min-height: 44px;
  padding: 0 24px;
  border: 0;
  border-radius: 999px;
  background: var(--color-primary);
  color: var(--color-on-dark, #fff);
}
</style>
