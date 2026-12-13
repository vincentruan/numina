import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  getMyLearningMapIndex,
  getSubjectDependencies,
  getTopicDetail,
  getTopicIndex,
  getTopicsBatch,
  type DependencyEdge,
  type TopicIndexRow,
  type TopicResponse,
} from '@/api/learning'
import { listPracticeQuestions, type QuestionResponse } from '@/api/practice'
import { getContinentTheme } from '@/data/continentThemes'
import { domainLabel } from '@/utils/domainLabel'
import type { LearningSnapshot, TopicKey } from './contract'
import {
  buildSubjectSnapshot,
  canChallengeStage,
  resolveTopicKey,
  subjectAsset,
  topicAsset,
  type AtlasQuestionRow,
  type AtlasSubjectRow,
  type AtlasTopicRow,
} from './adapter'

type ProgressRow = Awaited<ReturnType<typeof getMyLearningMapIndex>>[number]

const MASTERED = 'mastered'
const LOCKED = 'locked'
const REVIEW = 'review'

export function useKnowledgeUniverse() {
  const { t, te, locale } = useI18n()
  const router = useRouter()

  const topicIndex = ref<TopicIndexRow[]>([])
  const progressRows = ref<ProgressRow[]>([])
  const detailCache = ref<Map<string, TopicResponse>>(new Map())
  const dependencies = ref<DependencyEdge[]>([])
  const questions = ref<QuestionResponse[]>([])
  const currentSubject = ref('')
  const currentTopicId = ref('')
  const selectedDifficulty = ref<number | null>(null)
  const loading = ref(false)
  const error = ref('')
  let requestGeneration = 0

  const progressByTopic = computed(
    () => new Map(progressRows.value.map((row) => [row.topic_id, row.mastery_level])),
  )
  function subjectName(subject: string): string {
    const key = `learning.subject.${subject}`
    if (te(key)) return t(key)
    const theme = getContinentTheme(subject)
    if (theme && te(theme.nameKey)) return t(theme.nameKey)
    return subject
  }

  function topicName(
    row: { id?: string; name: string | null; name_zh: string | null },
    detail?: TopicResponse | null,
  ): string {
    return detail?.name_zh || detail?.name || row.name_zh || row.name || row.id || ''
  }

  const subjectRows = computed<AtlasSubjectRow[]>(() => {
    const groups = new Map<string, { total: number; mastered: number; learning: number }>()
    for (const row of topicIndex.value) {
      const entry = groups.get(row.subject) ?? { total: 0, mastered: 0, learning: 0 }
      const level = progressByTopic.value.get(row.id)
      entry.total += 1
      if (level === MASTERED) entry.mastered += 1
      if (level === 'learning') entry.learning += 1
      groups.set(row.subject, entry)
    }
    return Array.from(groups.entries())
      .map(([subject, stats]) => ({
        subject,
        displayName: subjectName(subject),
        totalCount: stats.total,
        masteredCount: stats.mastered,
        learningCount: stats.learning,
      }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, locale.value))
  })

  const topicRows = computed<AtlasTopicRow[]>(() =>
    topicIndex.value
      .filter((row) => row.subject === currentSubject.value)
      .map((row) => {
        const detail = detailCache.value.get(row.id)
        return {
          id: row.id,
          subject: row.subject,
          domain: row.domain,
          displayName: topicName(row, detail),
          masteryLevel: progressByTopic.value.get(row.id) ?? 'available',
          topicKey: detail?.topic_key,
        }
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, locale.value)))

  const currentDetail = computed(() =>
    currentTopicId.value ? detailCache.value.get(currentTopicId.value) ?? null : null)

  const currentRow = computed(() =>
    topicRows.value.find((row) => row.id === currentTopicId.value) ?? null)

  const level = computed(() =>
    currentSubject.value ? (currentTopicId.value ? 'C' : 'B') : 'A')

  const snapshot = computed<LearningSnapshot>(() => {
    if (level.value === 'A') {
      return buildSubjectSnapshot(subjectRows.value, (key, params) => t(key, params ?? {}))
    }
    if (level.value === 'B') {
      const rows = topicRows.value
      const byId = new Map(rows.map((row) => [`topic:${row.id}`, row.id]))
      return {
        key: `B:${currentSubject.value}`,
        level: 'B',
        title: subjectName(currentSubject.value),
        nodes: rows.map((row) => ({
          id: `topic:${row.id}`,
          label: row.displayName,
          detail: domainLabel(t, row.domain),
          asset: topicAsset(row),
          locked: row.masteryLevel === LOCKED,
          completed: row.masteryLevel === MASTERED,
        })),
        edges: dependencies.value
          .filter((edge) => byId.has(`topic:${edge.topic_id}`) && byId.has(`topic:${edge.prerequisite_id}`))
          .map((edge) => ({ source: `topic:${edge.prerequisite_id}`, target: `topic:${edge.topic_id}` })),
        selectedId: currentTopicId.value ? `topic:${currentTopicId.value}` : undefined,
        progress: {
          done: rows.filter((row) => row.masteryLevel === MASTERED).length,
          total: rows.length,
          label: t('knowledgeUniverse.progress'),
        },
      }
    }
    const row = currentRow.value
    const detail = currentDetail.value
    const label = row?.displayName ?? (detail ? topicName({ id: detail.id, name: detail.name, name_zh: detail.name_zh }, detail) : '')
    const mastery = row?.masteryLevel ?? 'available'
    const groups = new Map<number, AtlasQuestionRow[]>()
    for (const question of questions.value) {
      const list = groups.get(question.difficulty) ?? []
      list.push({ id: question.id, difficulty: question.difficulty })
      groups.set(question.difficulty, list)
    }
    const difficulties = Array.from(groups.keys()).sort((a, b) => a - b)
    const selected = selectedDifficulty.value ?? difficulties[0] ?? null
    const topicKey: TopicKey = resolveTopicKey({
      topicKey: detail?.topic_key ?? null,
      displayName: label,
    })
    return {
      key: `C:${currentTopicId.value}`,
      level: 'C',
      title: label,
      topic: topicKey,
      nodes: difficulties.map((difficulty) => ({
        id: `stage:${currentTopicId.value}:${difficulty}`,
        label: t('knowledgeUniverse.difficulty', { level: difficulty }),
        detail: t('knowledgeUniverse.questionCount', { count: groups.get(difficulty)?.length ?? 0 }),
        locked: mastery === LOCKED,
        completed: mastery === MASTERED,
      })),
      selectedId: selected === null ? undefined : `stage:${currentTopicId.value}:${selected}`,
      canChallenge: mastery !== LOCKED && difficulties.length > 0 && selected !== null,
      challengeLabel: t('knowledgeUniverse.startPractice'),
    }
  })

  async function ensureIndex(): Promise<void> {
    const [index, progress] = await Promise.all([getTopicIndex(), getMyLearningMapIndex()])
    topicIndex.value = index
    progressRows.value = progress
  }

  async function loadSubject(subject: string): Promise<void> {
    if (!subject) return
    const ids = topicIndex.value.filter((row) => row.subject === subject).map((row) => row.id)
    const [details, edges] = await Promise.all([
      ids.length ? getTopicsBatch(ids) : Promise.resolve([] as TopicResponse[]),
      getSubjectDependencies(subject).catch(() => [] as DependencyEdge[]),
    ])
    const cache = new Map(detailCache.value)
    for (const detail of details) cache.set(detail.id, detail)
    detailCache.value = cache
    dependencies.value = edges
  }

  async function loadTopic(topicId: string): Promise<void> {
    if (!topicId) return
    let detail = detailCache.value.get(topicId)
    if (!detail) {
      detail = await getTopicDetail(topicId)
      const cache = new Map(detailCache.value)
      cache.set(topicId, detail)
      detailCache.value = cache
    }
    const rows = await listPracticeQuestions(topicId)
    questions.value = rows
  }

  async function reload(): Promise<void> {
    const generation = ++requestGeneration
    loading.value = true
    error.value = ''
    try {
      await ensureIndex()
      if (generation !== requestGeneration) return
      if (currentSubject.value) await loadSubject(currentSubject.value)
      if (generation !== requestGeneration) return
      if (currentTopicId.value) await loadTopic(currentTopicId.value)
    } catch (cause) {
      if (generation === requestGeneration) {
        error.value = t('knowledgeUniverse.loadError')
        console.warn('[KnowledgeUniverse] load failed', cause)
      }
    } finally {
      if (generation === requestGeneration) loading.value = false
    }
  }

  function syncFromQuery(query: {
    subject?: unknown
    topic?: unknown
    stage?: unknown
  }): void {
    const subject = typeof query.subject === 'string' ? query.subject : ''
    const topic = typeof query.topic === 'string' ? query.topic : ''
    const stage = typeof query.stage === 'string' ? Number(query.stage) : NaN
    const subjectChanged = subject !== currentSubject.value
    const topicChanged = topic !== currentTopicId.value
    currentSubject.value = subject
    currentTopicId.value = topic
    selectedDifficulty.value = Number.isFinite(stage) && stage > 0 ? stage : null
    if (subjectChanged || topicChanged) void reload()
  }

  function pushLevel(subject: string, topicId = '', stage: number | null = null): void {
    const query: Record<string, string> = {}
    if (subject) query.subject = subject
    if (topicId) query.topic = topicId
    if (stage !== null) query.stage = String(stage)
    void router.push({ path: '/learning/castle-3d', query })
  }

  function activate(id: string): void {
    const current = snapshot.value
    if (!current.nodes.some((node) => node.id === id && !node.locked)) return
    if (id.startsWith('subject:')) {
      const subject = id.slice('subject:'.length)
      if (subject) pushLevel(subject)
      return
    }
    if (id.startsWith('topic:')) {
      pushLevel(currentSubject.value, id.slice('topic:'.length))
      return
    }
    const match = /^stage:(.+):(\d+)$/.exec(id)
    if (match && match[1] === currentTopicId.value) {
      selectedDifficulty.value = Number(match[2])
      void router.replace({
        path: '/learning/castle-3d',
        query: {
          subject: currentSubject.value,
          topic: currentTopicId.value,
          stage: match[2],
        },
      })
    }
  }

  function challenge(id: string): void {
    const current = snapshot.value
    if (!canChallengeStage(current, id) || !currentTopicId.value) return
    const match = /^stage:(.+):(\d+)$/.exec(id)
    if (!match || match[1] !== currentTopicId.value) return
    const difficulty = Number(match[2])
    const mastery = progressByTopic.value.get(currentTopicId.value)
    const mode = mastery === REVIEW ? 'review' : difficulty >= 4 ? 'challenge' : 'practice'
    void router.push({
      name: 'PracticeSession',
      params: { topicId: currentTopicId.value },
      query: { mode },
    })
  }

  return {
    snapshot,
    loading,
    error,
    currentSubject,
    currentTopicId,
    subjectName,
    reload,
    syncFromQuery,
    activate,
    challenge,
    level,
  }
}
