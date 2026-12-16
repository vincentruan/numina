<template>
  <div class="practice-session-page">
    <!-- Loading state -->
    <RoleShimmer v-if="loading" variant="clay-pulse" />

    <!-- Error state -->
    <div v-else-if="error" class="error-state">
      <p>{{ error }}</p>
      <button class="btn-secondary" @click="load">{{ t('common.retry') }}</button>
    </div>

    <!-- Phase 0: Discovery challenge intro (Issue #210 — try first, discover later) -->
    <div v-else-if="phase === 'discovery' && challengeConfig" class="discovery-phase">
      <DiscoveryChallengeIntro
        :config="challengeConfig"
        @complete="onDiscoveryComplete"
        @request-tutor="onRequestTutor"
      />
    </div>

    <!-- Phase 1: mode selection -->
    <div v-else-if="phase === 'mode'" class="mode-phase">
      <h1 class="page-title">{{ displayTopicName }}</h1>
      <!-- Diagnosis skeleton while loading (reserved height per R8). -->
      <div
        v-if="diagnosisLoading && !diagnosisDismissed && !hasFromDiagnosisMarker()"
        class="diagnosis-skeleton"
        aria-hidden="true"
        data-test="diagnosis-skeleton"
      />
      <!-- Diagnosis card (issue #213): inline above the CTA, dismissed per-mount. -->
      <DiagnosisCard
        v-else-if="
          !diagnosisDismissed &&
          !hasFromDiagnosisMarker() &&
          diagnosisCandidate
        "
        :candidate="diagnosisCandidate"
        :target-topic-name="targetTopicDetail?.name ?? null"
        :target-topic-name-zh="targetTopicDetail?.name_zh ?? null"
        data-test="diagnosis-card-wrapper"
        @practice-first="onPracticeFirst"
        @continue="onDiagnosisContinue"
      />
      <div class="mode-list">
        <button
          v-for="m in modes"
          :key="m.count"
          class="mode-btn"
          :disabled="starting"
          @click="startSession(m.count)"
        >
          <span class="mode-name">{{ m.label }}</span>
          <span class="mode-count">{{ m.count }}</span>
        </button>
        <!-- Rush entry — only when the child has mastered the topic (R11/R12) -->
        <button
          v-if="topicMastery === 'mastered'"
          class="mode-btn mode-btn--rush"
          @click="phase = 'rush'"
        >
          <span class="mode-name">{{ t('learning.rush.entry') }}</span>
          <span class="mode-count">{{ t('learning.rush.entryHint') }}</span>
        </button>
      </div>
    </div>

    <!-- Rush timed review (R11/R12) — independent non-scoring path -->
    <div v-else-if="phase === 'rush'" class="rush-phase">
      <RushMode
        :topic-id="topicId"
        :duration-seconds="60"
        @exit="phase = 'mode'"
        @retry="phase = 'mode'"
      />
    </div>

    <!-- Phase 2: answering -->
    <div v-else-if="phase === 'answering' && diagnosticQuestion" class="answer-phase">
      <PracticeQuestionCard :question="diagnosticQuestion" :index="currentIndex + 1" :total="totalQuestions + 1" />
      <PracticeAnswerInput
        :key="diagnosticQuestion.id"
        :question="diagnosticQuestion"
        :disabled="submitting"
        :show-feedback="false"
        :is-correct="false"
        @submit="onDiagnosticAnswerSubmit"
      />
      <button class="btn-secondary skip-diagnostic-btn" :disabled="submitting" @click="diagnosticQuestion = null; feedbackShown = true">
        {{ t('practice.misconception.notNow') }}
      </button>
    </div>

    <!-- Phase 2: answering (normal) -->
    <div v-else-if="phase === 'answering'" class="answer-phase">
      <van-progress
        :percentage="progressPercent"
        stroke-width="6"
        class="progress-bar"
      />

      <PracticeQuestionCard
        :question="currentQuestion"
        :index="currentIndex"
        :total="totalQuestions"
      />

      <PracticeAnswerInput
        :key="currentQuestion.id"
        ref="answerInputRef"
        :question="currentQuestion"
        :disabled="submitting || feedbackShown"
        :show-feedback="feedbackShown"
        :is-correct="lastAttempt?.is_correct ?? false"
        @submit="onAnswerSubmit"
      />

      <!-- Feedback section -->
      <div v-if="feedbackShown && lastAttempt" class="feedback-section">
        <!-- Misconception feedback card (issue #214): reframe BEFORE the error signal -->
        <MisconceptionFeedbackCard
          :feedback="lastAttempt?.misconception_feedback ?? null"
          @diagnostic-requested="onDiagnosticRequested"
          @dismissed="onMisconceptionDismissed"
        />
        <div class="feedback-banner" :class="lastAttempt?.is_correct ? 'feedback-banner--correct' : 'feedback-banner--wrong'">
          <span class="feedback-icon">{{ lastAttempt?.is_correct ? '✓' : '✗' }}</span>
          <span>{{ lastAttempt?.is_correct ? t('practice.feedback.correct') : t('practice.feedback.wrong') }}</span>
        </div>
        <div v-if="!lastAttempt?.is_correct && activeSolution" class="solution-box">
          <p class="solution-title">{{ t('practice.feedback.solution') }}</p>
          <p v-for="(step, i) in activeSolution.steps || []" :key="i" class="solution-step">
            {{ step }}
          </p>
        </div>
        <button class="btn-primary next-btn" @click="nextQuestion">
          {{ isLastQuestion ? t('practice.feedback.finish') : t('practice.feedback.next') }}
        </button>
      </div>
    </div>

    <!-- Phase 3: result -->
    <div v-else-if="phase === 'result'" class="result-phase">
      <PracticeResultSummary
        :result="sessionResult!"
        :challenge-discovery="challengeDiscoveryMessage || undefined"
        :topic-id="topicId"
        :is-first-mastery="isFirstMastery"
        :topic-subject="topicSubject"
        :topic-age-group="topicAgeGroup"
        @again="onAgain"
        @back="goBack"
      />
      <!-- Post-practice prerequisite recommendation -->
      <div v-if="sessionResult && sessionResult.total_score < 0.8 && recommendations.length > 0" class="prereq-recommend">
        <h3 class="prereq-recommend__title">{{ t('learning.practice.prereqReview') }}</h3>
        <div
          v-for="rec in recommendations"
          :key="rec.topic_id"
          class="prereq-card"
          @click="startPrereqPractice(rec.topic_id)"
        >
          <span class="prereq-card__name">{{ getRecDisplayName(rec) }}</span>
          <span class="prereq-card__reason">
            {{ t('learning.practice.prereqReason', { accuracy: Math.round(rec.accuracy * 100) }) }}
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { showFailToast } from 'vant'
import {
  batchGetQuestions,
  createPracticeSession,
  finishPracticeSession,
  getPracticeRecommendations,
  submitPracticeAnswer,
  type PracticeAttemptResponse,
  type PracticeResultResponse,
  type PracticeSessionResponse,
  type QuestionResponse,
  type RecommendResponse,
} from '@/api/practice'
import PracticeQuestionCard from '@/components/learning/PracticeQuestionCard.vue'
import PracticeAnswerInput from '@/components/learning/PracticeAnswerInput.vue'
import { isFirstMasteryResult, resolveSessionMode } from '@/composables/usePracticeRoute'
import PracticeResultSummary from '@/components/learning/PracticeResultSummary.vue'
import DiscoveryChallengeIntro from '@/components/learning/DiscoveryChallengeIntro.vue'
import RushMode from '@/components/learning/RushMode.vue'
import DiagnosisCard from '@/components/learning/DiagnosisCard.vue'
import MisconceptionFeedbackCard from '@/components/learning/MisconceptionFeedbackCard.vue'
import { createSession, getMyLearningMap, getTopicDetail } from '@/api/learning'
import { getChallengeForTopic } from '@/data/learning-challenge/fair-distribution'
import type { ChallengeConfig } from '@/types/learning-challenge'

defineOptions({ name: 'PracticeSessionPage' })

const route = useRoute()
const router = useRouter()
const { t, locale } = useI18n()

const topicId = computed(() => String(route.params.topicId))

/** Castle review windows pass ?mode=review (KTD7). */
const sessionMode = computed(() => resolveSessionMode(route.query.mode))

/** First time this topic reached 'mastered' — drives the castle CTA (U9). */
const isFirstMastery = computed(() => isFirstMasteryResult(sessionResult.value))

const loading = ref(false)
const error = ref('')
const starting = ref(false)
const submitting = ref(false)

const phase = ref<'discovery' | 'mode' | 'answering' | 'result' | 'rush'>('mode')
const session = ref<PracticeSessionResponse | null>(null)
const challengeConfig = ref<ChallengeConfig | null>(null)
const challengeDiscoveryMessage = ref('')
const questions = ref<QuestionResponse[]>([])
const currentIndex = ref(0)
const lastAttempt = ref<PracticeAttemptResponse | null>(null)
const feedbackShown = ref(false)
const sessionResult = ref<PracticeResultResponse | null>(null)
const recommendations = ref<RecommendResponse[]>([])
/** True when this topic has been mastered — drives the Rush entry button. */
const topicMastery = ref<string>('available')

/** Topic subject for teach-back route — sourced from the topic detail fetched
 * during fetchDiagnosisAndTarget. */
const topicSubject = computed(() => targetTopicDetail.value?.subject ?? 'mathematics')

/** Topic age_group for teach-back route. */
const topicAgeGroup = computed(() => targetTopicDetail.value?.age_group ?? 'mid')

// Diagnosis state (issue #213)
const diagnosisCandidate = ref<RecommendResponse | null>(null)
const diagnosisLoading = ref(false)
const diagnosisDismissed = ref(false)
const targetTopicDetail = ref<{ name: string | null; name_zh: string | null; subject?: string; age_group?: string } | null>(null)

const answerInputRef = ref<InstanceType<typeof PracticeAnswerInput> | null>(null)

const modes = computed(() => [
  { count: 5, label: t('practice.mode.quick') },
  { count: 10, label: t('practice.mode.standard') },
  { count: 5, label: t('practice.mode.challenge') },
])

const displayTopicName = computed(() => {
  // Use topic name from session if available, otherwise fall back to i18n title
  if (session.value) {
    return t('practice.sessionTitle', { id: session.value.topic_id.slice(-6) })
  }
  return t('practice.title')
})

const totalQuestions = computed(() => questions.value.length)
const currentQuestion = computed(() => questions.value[currentIndex.value])
const isLastQuestion = computed(() => currentIndex.value >= totalQuestions.value - 1)
/** Solution shown after answering: prefer the diagnostic question's solution
 *  (if one is still alive) over the regular question's. */
const activeSolution = computed(
  () => diagnosticQuestion.value?.solution ?? currentQuestion.value?.solution,
)
const progressPercent = computed(() =>
  Math.round(((currentIndex.value + (feedbackShown.value ? 1 : 0)) / totalQuestions.value) * 100),
)

async function startSession(count: number) {
  starting.value = true
  error.value = ''
  try {
    const resp = await createPracticeSession({
      topic_id: topicId.value,
      session_mode: sessionMode.value,
      count,
    })
    session.value = resp
    // Fetch specific questions by ID using batch endpoint
    const fetched = await batchGetQuestions(resp.question_ids)
    const byId = new Map(fetched.map((q) => [q.id, q]))
    questions.value = resp.question_ids
      .map((qid) => byId.get(qid))
      .filter((q): q is QuestionResponse => !!q)
    if (questions.value.length === 0) {
      error.value = t('practice.errors.noQuestions')
      return
    }
    // Challenge lookup has moved to page-entry time (resolveTopicChallenge on mount).
    // startSession is called only from mode selection, so the challenge (if any) has
    // already been completed — always advance directly to answering.
    phase.value = 'answering'
  } catch (errorFromApi: unknown) {
    const code = extractErrorCode(errorFromApi)
    error.value = mapPracticeErrorCode(code)
    if (code !== 'PRACTICE_NO_QUESTIONS_AVAILABLE') {
      console.error('[PracticeSession] startSession failed', code)
    }
  } finally {
    starting.value = false
  }
}

/** Extract backend error code from axios error response */
function extractErrorCode(e: unknown): string | null {
  const err = e as { response?: { data?: { code?: string } } }
  return err?.response?.data?.code ?? null
}

/**
 * Resolve the topic_key for the route's topic id.
 * Returns '' when the lookup fails — challenges are optional, so a failed
 * resolution must degrade to the plain answering flow, not break the session.
 */
async function resolveTopicKey(): Promise<string> {
  try {
    const topic = await getTopicDetail(topicId.value)
    return topic.topic_key
  } catch {
    return ''
  }
}

/**
 * KTD1: Resolve challenge on page entry (single-shot), before any session
 * exists. Challenge topics enter discovery; challenge-less topics enter mode
 * directly. This removes the challenge lookup from `startSession` which caused
 * the #210 infinite loop (discovery → mode → startSession re-resolved the
 * challenge → discovery again).
 *
 * Also fetches the topic's mastery level so the Rush entry button can render
 * only for mastered topics (R11).
 */
async function resolveTopicChallenge() {
  loading.value = true
  error.value = ''
  try {
    const [topicKey, progressList] = await Promise.all([
      resolveTopicKey(),
      getMyLearningMap().catch(() => []),
    ])
    const challenge = getChallengeForTopic(topicKey)
    if (challenge) {
      challengeConfig.value = challenge
      phase.value = 'discovery'
    } else {
      phase.value = 'mode'
    }
    const progress = progressList.find((p) => p.topic_id === topicId.value)
    topicMastery.value = progress?.mastery_level ?? 'available'
  } catch {
    phase.value = 'mode'
  } finally {
    loading.value = false
  }
}

// Resolve challenge and kick off diagnosis once on mount — the router renders
// no KeepAlive, so this is the single-shot entry point.
onMounted(() => {
  resolveTopicChallenge()
  startDiagnosis()
})

/** Map backend practice error codes to i18n keys */
function mapPracticeErrorCode(code: string | null): string {
  switch (code) {
    case 'PRACTICE_NO_QUESTIONS_AVAILABLE':
      return t('practice.errors.noQuestions')
    case 'PRACTICE_TOPIC_LOCKED':
      return t('practice.errors.topicLocked')
    case 'PRACTICE_TOPIC_NOT_FOUND':
      return t('practice.errors.topicNotFound')
    default:
      return t('practice.errors.startFailed')
  }
}

async function onAnswerSubmit(answer: Record<string, unknown>) {
  if (!session.value || submitting.value || feedbackShown.value) return
  submitting.value = true
  try {
    const attempt = await submitPracticeAnswer(session.value.id, {
      question_id: currentQuestion.value.id,
      user_answer: answer,
      time_spent_seconds: undefined,
    })
    lastAttempt.value = attempt
    feedbackShown.value = true
  } catch (e) {
    // duplicate attempt or session ended — show toast so user knows
    showFailToast(t('practice.errors.submitFailed'))
  } finally {
    submitting.value = false
  }
}

async function nextQuestion() {
  diagnosticQuestion.value = null
  if (isLastQuestion.value) {
    await doFinish()
    return
  }
  currentIndex.value += 1
  lastAttempt.value = null
  feedbackShown.value = false
}

// --- Misconception diagnostic question flow (issue #214) ---

/** The diagnostic question currently being offered/answered, if any. */
const diagnosticQuestion = ref<QuestionResponse | null>(null)

/** Child tapped "Try a practice problem" — load and show the diagnostic question. */
async function onDiagnosticRequested() {
  const feedback = lastAttempt.value?.misconception_feedback
  if (!feedback?.diagnostic_question_id || !session.value) return
  try {
    const [diagQ] = await batchGetQuestions([feedback.diagnostic_question_id])
    if (!diagQ) {
      showFailToast(t('practice.errors.submitFailed'))
      return
    }
    diagnosticQuestion.value = diagQ
    // Keep lastAttempt populated so the feedback section can restore correctly
    // if the child skips the diagnostic question (feedbackShown is re-enabled
    // by the skip handler with lastAttempt still pointing at the wrong answer).
    feedbackShown.value = false
  } catch {
    showFailToast(t('practice.errors.submitFailed'))
  }
}

/** Child declined the diagnostic question — continue normal flow. */
function onMisconceptionDismissed() {
  diagnosticQuestion.value = null
}

/** Submit the diagnostic question's answer with is_diagnostic=true. */
async function onDiagnosticAnswerSubmit(answer: Record<string, unknown>) {
  if (!session.value || !diagnosticQuestion.value) return
  submitting.value = true
  try {
    const attempt = await submitPracticeAnswer(session.value.id, {
      question_id: diagnosticQuestion.value.id,
      user_answer: answer,
      time_spent_seconds: undefined,
      is_diagnostic: true,
    })
    lastAttempt.value = attempt
    // Keep diagnosticQuestion alive so the solution section can display its steps.
    // It is cleared in nextQuestion() when advancing to the next regular question.
    feedbackShown.value = true
  } catch {
    showFailToast(t('practice.errors.submitFailed'))
  } finally {
    submitting.value = false
  }
}

async function doFinish() {
  if (!session.value) return
  try {
    sessionResult.value = await finishPracticeSession(session.value.id)
    phase.value = 'result'
    // Load prerequisite recommendations if score is low
    if (sessionResult.value.total_score < 0.8) {
      try {
        recommendations.value = await getPracticeRecommendations(topicId.value)
      } catch {
        // Non-critical — silently ignore
      }
    }
  } catch {
    error.value = t('practice.errors.finishFailed')
  }
}

/** Issue #210: After discovery challenge completes, move to mode selection */
function onDiscoveryComplete() {
  // Capture the challenge's discovery message for the result screen (R6)
  if (challengeConfig.value) {
    challengeDiscoveryMessage.value = locale.value.startsWith('zh')
      ? challengeConfig.value.discoveryMessageZh
      : challengeConfig.value.discoveryMessage
  }
  phase.value = 'mode'
}

/** After 2 failed attempts the child can ask the AI tutor (F3). The tutor
 *  route takes a session id, so create one for this topic first. */
async function onRequestTutor() {
  try {
    const tutorSession = await createSession({ topic_id: topicId.value })
    router.push(`/learning/session/${tutorSession.id}`)
  } catch {
    showFailToast(t('practice.errors.startFailed'))
  }
}

function onAgain() {
  phase.value = 'mode'
  session.value = null
  challengeConfig.value = null
  challengeDiscoveryMessage.value = ''
  questions.value = []
  currentIndex.value = 0
  lastAttempt.value = null
  feedbackShown.value = false
  sessionResult.value = null
  recommendations.value = []
}

function goBack() {
  router.back()
}

function getRecDisplayName(rec: { topic_name: string; topic_name_zh: string | null }): string {
  return locale.value === 'en-US' ? rec.topic_name : (rec.topic_name_zh || rec.topic_name)
}

function startPrereqPractice(prereqTopicId: string) {
  router.push(`/learning/practice/${prereqTopicId}`)
}

/** Retry from the error state. */
function load() {
  error.value = ''
  session.value = null
  questions.value = []
  challengeConfig.value = null
  challengeDiscoveryMessage.value = ''
  // Re-resolve challenge on retry — resets phase to discovery or mode
  resolveTopicChallenge()
  startDiagnosis()
}

function hasFromDiagnosisMarker(): boolean {
  const marker = route.query.fromDiagnosis
  return typeof marker === 'string' && marker.length > 0 && /^\d+$/.test(marker)
}

/** Fire the diagnosis request, unless this arrival was referred by the card itself. */
function startDiagnosis() {
  diagnosisDismissed.value = false
  diagnosisCandidate.value = null
  targetTopicDetail.value = null
  if (hasFromDiagnosisMarker()) {
    diagnosisLoading.value = false
    return
  }
  fetchDiagnosisAndTarget()
}

async function fetchDiagnosisAndTarget() {
  diagnosisLoading.value = true
  try {
    const [diagnosis, detail] = await Promise.all([
      getPracticeRecommendations(topicId.value, true),
      getTopicDetail(topicId.value),
    ])
    targetTopicDetail.value = { name: detail.name, name_zh: detail.name_zh, subject: detail.subject, age_group: detail.age_group }
    diagnosisCandidate.value = diagnosis.find((r) => r.is_diagnosis) ?? null
  } catch {
    // Per R8: silently omitted on failure (no retry, no error toast).
    diagnosisCandidate.value = null
  } finally {
    diagnosisLoading.value = false
  }
}

function onPracticeFirst() {
  const candidate = diagnosisCandidate.value
  if (!candidate) return
  const sourceTopicId = topicId.value
  router.push({
    name: route.name,
    params: { topicId: candidate.topic_id },
    query: { fromDiagnosis: sourceTopicId },
  })
}

function onDiagnosisContinue() {
  diagnosisDismissed.value = true
}

/** Clear the previous topic's session state — the same route is reused for the
 *  new topic, so without this the child lands mid-session on the new topic. */
function resetSessionStateForNavigation() {
  phase.value = 'mode'
  session.value = null
  questions.value = []
  currentIndex.value = 0
  lastAttempt.value = null
  feedbackShown.value = false
  sessionResult.value = null
  recommendations.value = []
  challengeConfig.value = null
  challengeDiscoveryMessage.value = ''
  error.value = ''
  startDiagnosis()
}

// The page loads via onMounted only (the router renders no KeepAlive), and a
// card referral reuses this component with a different topicId — watch-driven
// re-fetching would duplicate the mount-time request.
watch(
  () => route.params.topicId,
  (next, prev) => {
    if (next === prev) return
    resetSessionStateForNavigation()
  },
)

</script>

<style scoped>
.practice-session-page {
  min-height: 100%;
}

.page-title {
  margin: 16px;
  font-size: 20px;
  color: var(--color-ink);
}

/* Matches DiagnosisCard's box (12px vertical padding, 3 lines of copy, 44px
   action row) so swapping the skeleton for the card does not shift the CTA. */
.diagnosis-skeleton {
  margin: 12px 16px;
  height: 140px;
  border-radius: 12px;
  background: linear-gradient(
    90deg,
    var(--color-surface-card) 0%,
    var(--color-canvas) 50%,
    var(--color-surface-card) 100%
  );
  background-size: 200% 100%;
  animation: shimmer 1.2s infinite;
}

@media (prefers-reduced-motion: reduce) {
  .diagnosis-skeleton {
    animation: none;
    background: var(--color-canvas);
  }
}

@keyframes shimmer {
  0% {
    background-position: -200% 0;
  }
  100% {
    background-position: 200% 0;
  }
}

.mode-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 0 16px;
}

.mode-btn {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 56px;
  padding: 12px 16px;
  border: 1px solid var(--color-border, #e5e0d5);
  border-radius: 16px;
  background: var(--color-surface-card);
  color: var(--color-ink);
  font-size: 16px;
}

.progress-bar {
  margin: 12px 16px;
}

.feedback-section {
  padding: 0 16px;
}

.feedback-banner {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  border-radius: 12px;
  font-size: 15px;
  font-weight: 600;
}

.feedback-banner--correct {
  background: rgba(46, 158, 91, 0.12);
  color: #2e9e5b;
}

.feedback-banner--wrong {
  background: rgba(217, 83, 79, 0.12);
  color: #d9534f;
}

.solution-box {
  margin-top: 10px;
  padding: 12px;
  border-radius: 12px;
  background: var(--color-surface-card);
}

.solution-title {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--color-ink);
}

.solution-step {
  margin: 2px 0;
  font-size: 14px;
  color: var(--color-body);
}

.next-btn {
  margin-top: 14px;
  width: 100%;
  min-height: 48px;
  border-radius: 14px;
  border: none;
  background: var(--color-primary);
  color: var(--color-canvas);
  font-size: 16px;
  font-weight: 600;
}

.error-state {
  padding: 40px 16px;
  text-align: center;
}

.btn-secondary {
  margin-top: 12px;
  min-height: 44px;
  padding: 0 20px;
  border-radius: 12px;
  border: 1px solid var(--color-border, #e5e0d5);
  background: var(--color-surface-card);
  color: var(--color-ink);
}

/* Post-practice prerequisite recommendation */
.prereq-recommend {
  margin-top: 20px;
  padding: 16px;
  background: var(--color-surface-card);
  border-radius: var(--radius-lg);
}

.prereq-recommend__title {
  font-family: Inter, sans-serif;
  font-size: 15px;
  font-weight: 600;
  color: var(--color-ink);
  margin: 0 0 12px;
}

.prereq-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  background: var(--color-surface-soft);
  border-radius: var(--radius-md);
  cursor: pointer;
  margin-bottom: 8px;
}

.prereq-card:last-child {
  margin-bottom: 0;
}

.prereq-card__name {
  font-family: Inter, sans-serif;
  font-size: 14px;
  font-weight: 500;
  color: var(--color-ink);
}

.prereq-card__reason {
  font-family: Inter, sans-serif;
  font-size: 12px;
  color: var(--color-body);
}
</style>
