<script setup lang="ts">
import { ref, computed, onMounted, onActivated, onDeactivated, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { streamFinanceCoach, type FinanceCoachStreamHandle } from '@/api/ai'
import { useFamilyStore } from '@/stores/family'
import { useAuthStore } from '@/stores/auth'
import type { FinanceSuggestion } from '@/types'
import { useI18n } from 'vue-i18n'
import { showToast, showFailToast } from 'vant'
import { parseApiDate } from '@/utils/format'
import { useTaskResume } from '@/composables/useTaskResume'
import { getTaskById, getAITasks, type AITask } from '@/api/ai-tasks'
import IIcon from '@/components/IIcon.vue'
import AiGatedInline from '@/components/ai/AiGatedInline.vue'

const { t, locale } = useI18n()
const router = useRouter()
const familyStore = useFamilyStore()
const authStore = useAuthStore()
const isOwner = computed(() => authStore.user?.role === 'owner')
const suggestions = ref<FinanceSuggestion[]>([])
const loading = ref(true)
const loaded = ref(false)
const visible = ref(false)
const refreshing = ref(false)
const expanded = ref<string[]>([])
const cancelling = ref(false)
const generatedAt = ref<string | null>(null)
let streamHandle: FinanceCoachStreamHandle | null = null

const count = computed(() => suggestions.value.length)

// v3: useTaskResume replaces inline resumeIfRunning + useTaskPolling
// No onError handler — when resume() finds a failed/timeout task, load(false)
// always runs next and checks the cache endpoint. The backend returns cached
// data (200) if a valid result exists within TTL, or triggers regeneration
// otherwise. This prevents abnormal tasks from blocking the cache display.
const resumeHandle = useTaskResume('finance-coach', {
  onComplete: async () => {
    // Skip redundant API call when suggestions are already loaded
    // (KeepAlive re-activation with completed task). On initial mount,
    // loaded=false so load(false) still runs to fetch the data.
    if (!loaded.value || suggestions.value.length === 0) {
      await load(false)
    }
  },
  onError: async () => {
    // SSE failed or task errored — fall back to cache check.
    // Only reload if we don't have data yet (avoid overwriting existing cache).
    if (!loaded.value || suggestions.value.length === 0) {
      await load(false)
    }
  },
})

async function load(force = false, _retryCount = 0) {
  // Abort any previous stream before starting a new one
  streamHandle?.abort()
  streamHandle = null

  try {
    refreshing.value = force
    loading.value = true
    if (force) try { sessionStorage.removeItem(_SS_KEY) } catch { /* ignore */ }
    // Clear stale taskId from any previous task
    resumeHandle.taskId.value = null

    streamHandle = await streamFinanceCoach(
      {
        onDone: (suggestionsRaw) => {
          // Advice baseline gate (spec §7.1): schema-validate before display.
          // target_id is optional — when absent the backend has sanitised a
          // hallucinated ID; the suggestion text is still shown and the CTA
          // navigates to the list tab for target_type.
          const valid = (suggestionsRaw || []).filter(
            (s) =>
              s &&
              s.id &&
              ['high', 'medium', 'low'].includes(s.severity) &&
              s.title &&
              s.action &&
              s.target_type &&
              s.cta_label,
          )
          if (valid.length === 0) {
            visible.value = false
          } else {
            suggestions.value = valid.slice(0, 3)
            visible.value = true
            _writeCache(suggestions.value)
          }
          resumeHandle.taskId.value = null
          loading.value = false
          loaded.value = true
          refreshing.value = false
        },
        onError: () => {
          visible.value = false // silent hide on failure (spec §7.2)
          resumeHandle.taskId.value = null
          loading.value = false
          loaded.value = true
          refreshing.value = false
        },
        onTaskId: (taskId) => {
          resumeHandle.taskId.value = taskId
        },
        onQueued: async (info) => {
          resumeHandle.taskId.value = info.taskId
          const task = await pollTask(info.taskId, 30_000)
          if (task?.status === 'completed') {
            // Task completed — reload from cache to display the fresh suggestions.
            await load(false, _retryCount)
          } else if (task?.status === 'interrupted' && _retryCount < 1) {
            // Zombie / orphan-recovered task — auto-retry with force=true.
            await load(true, _retryCount + 1)
          } else if (task?.status === 'failed' || task?.status === 'timeout') {
            resumeHandle.status.value = 'failed'
            resumeHandle.task.value = task
            loading.value = false
            loaded.value = true
            refreshing.value = false
          }
        },
        onBlocked: () => {
          visible.value = false
          loading.value = false
          loaded.value = true
          refreshing.value = false
        },
      },
      force,
    )
  } catch {
    visible.value = false // silent hide on failure (spec §7.2)
    resumeHandle.taskId.value = null
    loading.value = false
    loaded.value = true
    refreshing.value = false
  }
}

// v3: resume replaced by useTaskResume

async function onCancel() {
  if (!resumeHandle.taskId.value || cancelling.value) return
  cancelling.value = true
  try {
    await resumeHandle.cancel()
    resumeHandle.taskId.value = null
    loading.value = false
    loaded.value = true
    showToast(t('aiTask.cancelled'))
  } catch {
    showFailToast(t('toast.operationFailed'))
  } finally {
    cancelling.value = false
  }
}

/** Poll a task until it reaches a terminal state or timeout expires. */
async function pollTask(taskId: string, timeoutMs: number): Promise<AITask | null> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 3000))
    try {
      const task = await getTaskById(taskId)
      if (['completed', 'failed', 'timeout', 'cancelled', 'interrupted'].includes(task.status)) {
        return task
      }
    } catch {
      // network blip — keep polling
    }
  }
  return null
}

function formatTime(iso: string | null): string {
  if (!iso) return ''
  try {
    const d = parseApiDate(iso)
    return d.toLocaleString(locale.value, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  } catch {
    return iso
  }
}

async function onRetry() {
  await load(true)
}

function onCta(s: FinanceSuggestion) {
  // When target_id is present → navigate to the entity detail page.
  // When target_id was sanitised (hallucinated by LLM) → fall back to the
  // list tab for target_type so the user can locate the entity manually.
  const typeToListTab: Record<string, string> = {
    liability: 'liabilities',
    asset: 'assets',
    wish: 'wishes',
  }
  if (s.target_type === 'liability' && s.target_id) {
    router.push(`/liabilities/${s.target_id}`)
  } else if (s.target_type === 'asset' && s.target_id) {
    router.push(`/assets/${s.target_id}`)
  } else if (s.target_type === 'wish' && s.target_id) {
    router.push(`/wishes/${s.target_id}`)
  } else {
    const tab = typeToListTab[s.target_type]
    if (tab) router.push({ path: '/finance', query: { tab } })
  }
}

async function onToggle(names: string[]) {
  if (names.includes('coach') && !loaded.value) {
    await load(false)
  }
}

// Always attempt cache-first load regardless of aiEnabled.
// When AI is disabled and no valid cache exists, the backend returns 403
// on the generation path → load() catch block hides the card silently.
// When valid cache exists, the backend returns it even if AI is off.
// ── Session-storage cache (avoids skeleton flash on page reload) ──────────
// Backend cache is DB-level (AIReport + TTL), but every component mount still
// fires a POST and shows loading=true until the response arrives.  Caching
// the validated suggestions in sessionStorage lets us skip the API call and
// render instantly on subsequent mounts within the same tab session.
const _SS_KEY = `coach_cache_v1`

function _readCache(): { suggestions: FinanceSuggestion[]; ts: number } | null {
  try {
    const raw = sessionStorage.getItem(_SS_KEY)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

function _writeCache(data: FinanceSuggestion[]) {
  try {
    sessionStorage.setItem(_SS_KEY, JSON.stringify({ suggestions: data, ts: Date.now() }))
  } catch { /* quota / private mode — ignore */ }
}

let hasStarted = false
function startLoad() {
  if (hasStarted) return
  hasStarted = true
  // Try browser cache first — skip API call and skeleton entirely.
  const cached = _readCache()
  if (cached?.suggestions?.length) {
    suggestions.value = cached.suggestions
    visible.value = true
    loaded.value = true
    loading.value = false
    return
  }
  load(false)
}

onMounted(() => {
  startLoad()
})

// Dashboard is KeepAlive-cached; onActivated only reconnects SSE for running
// tasks. Does NOT reload from cache when data is already present — this avoids
// unnecessary API calls on every tab switch when cache is still valid.
let hasActivated = false
onActivated(async () => {
  if (!hasActivated) { hasActivated = true; return }
  // If data is already displayed, only resume a running task (SSE reconnect).
  // Skip reload when no task is active — cache is already in the component.
  const tasks = await getAITasks('finance-coach', undefined, 1)
  const latest = tasks[0]
  if (latest?.id && ['running', 'queued', 'post_processing'].includes(latest.status)) {
    resumeHandle.taskId.value = latest.id
    resumeHandle.status.value = 'connecting'
  }
})

// Dashboard is KeepAlive-cached — disconnect on deactivate, cleanup on unmount.
onDeactivated(() => {
  resumeHandle.disconnect()
  streamHandle?.abort()
  streamHandle = null
})

onUnmounted(() => {
  resumeHandle.cleanup()
  streamHandle?.abort()
  streamHandle = null
})
</script>

<template>
  <div class="finance-coach-card" data-test="finance-coach-card">
    <van-collapse v-model="expanded" @change="onToggle">
      <van-collapse-item name="coach">
        <template #title>
          <div class="coach-header">
            <span class="coach-title">
              <span class="coach-icon">
                <van-loading v-if="loading" size="16px" type="spinner" color="#1989fa" />
                <IIcon v-else :icon="'lucide:lightbulb'" size="18" class="coach-icon__svg" />
              </span>
              <span class="coach-title__text">{{ t('dashboard.financeCoach.title') }}</span>
            </span>
            <span v-if="loading" class="coach-summary coach-summary--loading">
              <!-- U21: cancel button visible when AITask is running -->
              <van-button
                v-if="resumeHandle.taskId"
                plain
                type="default"
                size="mini"
                :loading="cancelling"
                :disabled="cancelling"
                class="coach-cancel-btn"
                @click.stop="onCancel"
              >
                {{ t('aiTask.cancelBtn') }}
              </van-button>
              <van-loading v-else size="12px" type="spinner" />
            </span>
            <span v-else-if="count > 0" class="coach-summary">
              {{ t('dashboard.financeCoach.count', { count }) }}
            </span>
            <span v-else class="coach-summary coach-summary--empty">
              {{ t('dashboard.financeCoach.empty') }}
            </span>
          </div>
        </template>

        <!-- Loading skeleton inside expanded area -->
        <template v-if="loading">
          <div v-for="i in 3" :key="i" class="fc-skeleton-item">
            <div class="fc-skeleton-bar" />
            <div class="fc-skeleton-body">
              <van-skeleton title :row="2" animate />
            </div>
          </div>
        </template>

        <!-- AI disabled teaser — only when no cached data to display -->
        <div v-else-if="!familyStore.aiEnabled && suggestions.length === 0" class="fc-ai-gated">
          <AiGatedInline
            :title="t('dashboard.financeCoach.title')"
            :is-owner="isOwner"
          />
        </div>

        <!-- Loaded suggestions -->
        <template v-else-if="visible">
          <div
            v-for="s in suggestions"
            :key="s.id"
            :class="['fc-suggestion', `severity-${s.severity}`]"
            :data-test="`suggestion-${s.id}`"
          >
            <div class="fc-severity-bar" />
            <div class="fc-body">
              <div class="fc-s-title">{{ s.title }}</div>
              <div class="fc-s-action">{{ s.action }}</div>
            </div>
            <van-button size="small" type="primary" @click="onCta(s)">{{ s.cta_label }}</van-button>
          </div>
          <div class="fc-footer">
            <span class="fc-disclaimer">
              {{ t('dashboard.financeCoach.disclaimer') }}
              <template v-if="generatedAt"> · {{ formatTime(generatedAt) }}</template>
            </span>
            <van-button size="mini" plain icon="replay" :aria-label="t('dashboard.financeCoach.retry')" :loading="refreshing" @click.stop="load(true)" />
          </div>
        </template>

        <!-- Empty / error state inside expanded area -->
        <template v-else-if="loaded">
          <div v-if="resumeHandle.status.value === 'failed'" class="fc-error-state">
            <p class="fc-error-text">
              {{ resumeHandle.task.value?.error_message || t('aiTask.error.generic') }}
            </p>
            <van-button size="small" type="primary" plain @click.stop="onRetry">
              {{ t('aiTask.retry') }}
            </van-button>
          </div>
          <div v-else class="fc-empty-state">
            <van-empty
              :description="t('dashboard.financeCoach.empty')"
              image-size="60"
              class="section-empty"
            />
            <van-button size="mini" plain icon="replay" :aria-label="t('dashboard.financeCoach.retry')" :loading="loading" @click.stop="load(true)" />
          </div>
        </template>
      </van-collapse-item>
    </van-collapse>
  </div>
</template>

<style scoped>
.finance-coach-card {
  margin: 12px;
  background: var(--card-bg);
  border-radius: 12px;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.06);
  overflow: hidden;
}
.finance-coach-card :deep(.van-collapse-item__title) {
  justify-content: flex-start;
}
.finance-coach-card :deep(.van-cell__title) {
  flex: 1;
  display: flex;
  min-width: 0;
}
.finance-coach-card :deep(.van-cell__value) {
  flex: none;
  width: 0;
}
.coach-header {
  display: flex;
  align-items: center;
  width: 100%;
  min-width: 0;
  gap: 8px;
}
.coach-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
}
.coach-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.4em;
  height: 1.4em;
  flex-shrink: 0;
}
.coach-icon__svg {
  color: #1989fa;
}
.coach-title__text {
  font-weight: 600;
}
.coach-summary {
  margin-left: 8px;
  font-size: 12px;
  color: var(--van-text-color-2);
}
.coach-summary--loading {
  display: inline-flex;
  align-items: center;
}
/* U21: cancel button inside coach header */
.coach-cancel-btn {
  margin-left: 4px;
}
.coach-summary--empty {
  color: var(--van-text-color-3);
}

/* Skeleton items inside expanded area */
.fc-skeleton-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  border-top: 1px solid var(--separator, #eee);
}
.fc-skeleton-bar {
  width: 4px;
  align-self: stretch;
  border-radius: 2px;
  background: var(--van-skeleton-row-background, #f2f3f5);
}
.fc-skeleton-body {
  flex: 1;
}
.fc-skeleton-body :deep(.van-skeleton) {
  padding: 0;
}

/* Loaded suggestion items */
.fc-suggestion {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
  border-top: 1px solid var(--separator, #eee);
}
.fc-severity-bar {
  width: 4px;
  align-self: stretch;
  border-radius: 2px;
}
.severity-high .fc-severity-bar {
  background: #ee0a24;
}
.severity-medium .fc-severity-bar {
  background: #ff976a;
}
.severity-low .fc-severity-bar {
  background: #1989fa;
}
.fc-body {
  flex: 1;
}
.fc-s-title {
  font-weight: 500;
}
.fc-s-action {
  font-size: 12px;
  color: var(--text-secondary, #969799);
}
.fc-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 8px;
}
.fc-disclaimer {
  font-size: 11px;
  color: var(--van-text-color-3, #c8c9cc);
}
.section-empty {
  padding: 12px 0;
}
.fc-empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 8px 0;
}
.fc-error-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 16px 0;
}
.fc-error-text {
  font-size: 13px;
  color: var(--van-danger-color, #ee0a24);
  margin: 0;
  text-align: center;
}
</style>
