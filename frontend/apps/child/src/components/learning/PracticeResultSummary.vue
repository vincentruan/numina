<template>
  <div class="practice-result-summary">
    <!-- Discovery statement — primary feedback (R6, R7) -->
    <div class="result-discovery">
      <div class="result-discovery__icon">{{ discoveryEmoji }}</div>
      <p class="result-discovery__text">{{ discoveryText }}</p>
    </div>

    <!-- Score — secondary, reduced visual weight -->
    <div class="result-score-section">
      <div class="result-score">{{ scorePercent }}%</div>
      <div class="result-count">
        {{ t('practice.result.correctOf', { correct: result.correct_count, total: result.total_count }) }}
      </div>
    </div>

    <!-- Rewards — subtle, background signals -->
    <div v-if="hasRewards" class="result-rewards">
      <div v-if="result.xp_earned > 0" class="reward-item">
        <span class="reward-text">+{{ result.xp_earned }} XP</span>
      </div>
      <div v-if="result.coins_earned > 0" class="reward-item">
        <span class="reward-text">+{{ result.coins_earned }}</span>
      </div>
      <div v-if="result.mastery_changed" class="reward-item reward-item--mastery">
        <span class="reward-text">{{ t(`learning.status.${result.new_mastery_level}`) }}</span>
      </div>
    </div>

    <!-- Teach-Back CTA — first mastery, before castle CTA (Task 3) -->
    <button
      v-if="showTeachBackCta"
      type="button"
      class="btn-teach-back"
      data-test="teach-back-cta"
      @click="goToTeachBack"
    >
      <span class="btn-teach-back__icon">🎓</span>
      <span class="btn-teach-back__text">
        {{ t('learning.teach_back.result_cta') }}
      </span>
    </button>

    <!-- First mastery: growth CTA returning to the unified learning entry. -->
    <button
      v-if="showCastleCta"
      type="button"
      class="btn-castle"
      data-test="castle-cta"
      @click="goToCastle"
    >
      {{ t('learning.castle.viewYourCastle') }}
    </button>

    <div class="result-actions">
      <button class="btn-secondary" @click="$emit('again')">
        {{ t('practice.result.again') }}
      </button>
      <button class="btn-primary" @click="$emit('back')">
        {{ t('practice.result.backToMap') }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import type { PracticeResultResponse } from '@/api/practice'

const props = defineProps<{
  result: PracticeResultResponse
  /** Discovery message from a completed hands-on challenge (R6). */
  challengeDiscovery?: string
  /** Topic just practiced — required for the growth CTA and teach-back. */
  topicId?: string
  /** True only when THIS session first pushed the topic to 'mastered'. */
  isFirstMastery?: boolean
  /** Topic subject — needed for teach-back route query. */
  topicSubject?: string
  /** Topic age_group — needed for teach-back route query. */
  topicAgeGroup?: string
}>()

defineEmits<{ again: []; back: [] }>()

const { t } = useI18n()
const router = useRouter()

const showCastleCta = computed(
  () => Boolean(props.isFirstMastery) && Boolean(props.topicId),
)

const showTeachBackCta = computed(
  () => Boolean(props.isFirstMastery) && Boolean(props.topicId),
)

function goToTeachBack(): void {
  if (!props.topicId) return
  const subject = props.topicSubject || 'mathematics'
  const ageGroup = props.topicAgeGroup || 'mid'
  router.push(
    `/learning/teach-back/${props.topicId}?subject=${subject}&ageGroup=${ageGroup}`,
  )
}

function goToCastle(): void {
  if (!props.topicId) return
  router.push({
    path: '/learning',
    query: {
      view: 'atlas',
      ...(props.topicSubject ? { subject: props.topicSubject } : {}),
      topic: props.topicId,
    },
  })
}

const scorePercent = computed(() => Math.round(props.result.total_score * 100))

const discoveryEmoji = computed(() => {
  if (props.result.mastery_changed) return '🌟'
  if (props.result.total_score >= 0.8) return '🎉'
  if (props.result.total_score >= 0.5) return '💪'
  return '🌱'
})

const discoveryText = computed(() => {
  // First mastery speaks in castle terms — the primary feedback (R5, AE2).
  if (showCastleCta.value) return t('learning.castle.brickDropped')
  // Challenge discovery message takes priority (R6 — concept-specific)
  if (props.challengeDiscovery) return props.challengeDiscovery
  if (props.result.mastery_changed) return t('practice.result.discoveryMastery')
  if (props.result.total_score >= 0.8) return t('practice.result.discoveryHighScore')
  return t('practice.result.discoveryKeepGoing')
})

const hasRewards = computed(() =>
  props.result.xp_earned > 0 || props.result.coins_earned > 0 || props.result.mastery_changed,
)
</script>

<style scoped>
.practice-result-summary {
  padding: 24px 16px;
  text-align: center;
}

/* Discovery — primary feedback, largest visual weight */
.result-discovery {
  margin-bottom: 20px;
}

.result-discovery__icon {
  font-size: 56px;
  margin-bottom: 12px;
}

.result-discovery__text {
  font-family: Inter, sans-serif;
  font-size: 18px;
  font-weight: 600;
  color: var(--color-ink);
  margin: 0;
  line-height: 1.5;
}

/* Score — secondary, muted */
.result-score-section {
  margin-bottom: 16px;
}

.result-score {
  font-size: 28px;
  font-weight: 600;
  color: var(--color-body);
}

.result-count {
  margin-top: 4px;
  font-size: 14px;
  color: var(--color-muted);
}

/* Rewards — subtle, small text */
.result-rewards {
  display: flex;
  justify-content: center;
  gap: 8px;
  margin: 12px 0;
  flex-wrap: wrap;
}

.reward-item {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 4px 10px;
  border-radius: 12px;
  background: var(--color-surface-soft);
  font-size: 12px;
  color: var(--color-muted);
}

.reward-item--mastery {
  background: rgba(var(--color-brand-ochre-rgb), 0.1);
  color: var(--color-body);
}

.result-actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 24px;
}

.btn-primary,
.btn-secondary {
  min-height: 48px;
  border-radius: 14px;
  border: none;
  font-size: 16px;
  font-weight: 600;
}

.btn-primary {
  background: var(--color-primary);
  color: var(--color-canvas);
}

/* Teach-Back CTA — warm ochre border, between castle CTA and ordinary buttons */
.btn-teach-back {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 52px;
  margin-bottom: 10px;
  border: 2px solid var(--color-brand-ochre, #e8b94a);
  border-radius: 14px;
  background: var(--color-surface-card);
  color: var(--color-ink);
  font-size: 16px;
  font-weight: 600;
  transition: transform 0.1s;
}
.btn-teach-back:active {
  transform: scale(0.97);
}
.btn-teach-back__icon {
  font-size: 22px;
}

/* Castle CTA — the primary action on first mastery (R5, F1) */
.btn-castle {
  width: 100%;
  min-height: 48px;
  margin-bottom: 10px;
  border: none;
  border-radius: 14px;
  background: var(--color-brand-ochre, #e8b94a);
  color: var(--color-ink);
  font-size: 16px;
  font-weight: 600;
}
.btn-castle:active {
  transform: scale(0.97);
}

.btn-secondary {
  background: var(--color-surface-card);
  color: var(--color-ink);
  border: 1px solid var(--color-border, #e5e0d5);
}
</style>
