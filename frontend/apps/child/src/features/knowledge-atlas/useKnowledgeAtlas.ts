import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import {
  getMyLearningMapIndex,
  getSubjectDependencies,
  getTopicDetail,
  getTopicIndex,
  getTopicsBatch,
  sourceTaxonomyForLocale,
  type DependencyEdge,
  type TopicIndexRow,
  type TopicResponse,
} from '@/api/learning'
import { listPracticeQuestions, type QuestionResponse } from '@/api/practice'
import {
  MASTERED,
  REVIEW,
  buildDomainSnapshot,
  buildStageSnapshot,
  stageDifficulties,
  buildSubjectSnapshot,
  buildTopicSnapshot,
  resolveTopicKey,
  subjectKey,
  topicNodeId,
} from './adapter'
import type { AtlasLabels, AtlasSnapshot, Level } from './types'

type ProgressRow = Awaited<ReturnType<typeof getMyLearningMapIndex>>[number]

/** Keep query strings well below proxy header/URL limits for large real taxonomies. */
const TOPIC_BATCH_SIZE = 100

/** Bucket for real topics whose taxonomy row carries no domain; round-trips through the query. */
const OTHER_DOMAIN = '__other__'

type SourceTaxonomy = 'beijing' | 'os-taxonomy'

/** Taxonomy lists are stable enough to survive view switches within a session. */
type SharedIndex = {
  taxonomy: SourceTaxonomy
  rows: TopicIndexRow[]
  progressKey: string
}
let sharedTopicIndex: SharedIndex | undefined
const sharedDetails = new Map<string, TopicResponse>()
const sharedDependencies = new Map<string, DependencyEdge[]>()
const sharedQuestions = new Map<string, QuestionResponse[]>()

/** Test-only reset: each unit test starts from a clean session cache. */
export function resetKnowledgeAtlasCache(): void {
  sharedTopicIndex = undefined
  sharedDetails.clear()
  sharedDependencies.clear()
  sharedQuestions.clear()
}

async function loadTopicsByIds(
  ids: readonly string[],
  taxonomy?: SourceTaxonomy,
): Promise<TopicResponse[]> {
  const rows: TopicResponse[] = []
  for (let start = 0; start < ids.length; start += TOPIC_BATCH_SIZE) {
    rows.push(...(await getTopicsBatch(ids.slice(start, start + TOPIC_BATCH_SIZE), taxonomy)))
  }
  return rows
}

/** Number of progress rows whose topic ID is present in the index. */
function countOverlap(index: readonly TopicIndexRow[], progress: readonly ProgressRow[]): number {
  const ids = new Set(index.map((row) => row.id))
  let hits = 0
  for (const row of progress) if (ids.has(row.topic_id)) hits += 1
  return hits
}

/**
 * Business adapter for the Knowledge Atlas. Owns real requests, the route-driven
 * A → B → C location, request races and admission; it renders nothing itself.
 */
export function useKnowledgeAtlas() {
  const { t, te, locale } = useI18n()
  const router = useRouter()

  const topicIndex = ref<TopicIndexRow[]>(sharedTopicIndex?.rows ?? [])
  const progressRows = ref<ProgressRow[]>([])
  const detailCache = ref<Map<string, TopicResponse>>(new Map(sharedDetails))
  const dependencies = ref<DependencyEdge[]>([])
  const questions = ref<QuestionResponse[]>([])
  const currentSubject = ref('')
  const currentDomain = ref('')
  const currentTopicId = ref('')
  const selectedDifficulty = ref<number | null>(null)
  const loading = ref(false)
  const error = ref('')
  /** Late responses from a superseded location must never flip the atlas back. */
  let requestGeneration = 0
  /** Taxonomy the index actually came from — may differ from the locale default
   *  when the child's progress belongs to the other taxonomy (see ensureIndex). */
  const taxonomy = ref<SourceTaxonomy>(sharedTopicIndex?.taxonomy ?? sourceTaxonomyForLocale(locale.value))

  const progressByTopic = computed(
    () => new Map(progressRows.value.map((row) => [row.topic_id, row.mastery_level])),
  )

  function subjectName(subject: string): string {
    const key = `knowledgeAtlas.subject.${subject}`
    if (te(key)) return t(key)
    return subject
  }

  function topicName(
    row: { id: string; name: string | null; name_zh: string | null },
    detail?: TopicResponse | null,
  ): string {
    return detail?.name_zh || detail?.name || row.name_zh || row.name || row.id
  }

  const level = computed<Level>(() => {
    if (!currentSubject.value) return 'A'
    if (!currentDomain.value) return 'B'
    return currentTopicId.value ? 'D' : 'C'
  })

  const labels = computed<AtlasLabels>(() => ({
    loading: t('knowledgeAtlas.loading'),
    empty: t('knowledgeAtlas.empty'),
    retry: t('knowledgeAtlas.retry'),
    locked: t('knowledgeAtlas.locked'),
    complete: t('knowledgeAtlas.complete'),
    selected: t('knowledgeAtlas.selected'),
    progress: t('knowledgeAtlas.progress'),
    progressLabel: t('knowledgeAtlas.progressLabel'),
    challenge: t('knowledgeAtlas.challenge'),
    previous: t('knowledgeAtlas.previous'),
    next: t('knowledgeAtlas.next'),
    pages: t('knowledgeAtlas.pages'),
    nodeList: t('knowledgeAtlas.nodeList'),
    pageAnnouncement: (page, pages) => t('knowledgeAtlas.pageAnnouncement', { page, pages }),
  }))

  const subjectRows = computed(() => {
    const groups = new Map<string, { total: number; mastered: number }>()
    for (const row of topicIndex.value) {
      const entry = groups.get(row.subject) ?? { total: 0, mastered: 0 }
      entry.total += 1
      if (progressByTopic.value.get(row.id) === MASTERED) entry.mastered += 1
      groups.set(row.subject, entry)
    }
    return [...groups.entries()]
      .map(([subject, stats]) => ({
        subject,
        displayName: subjectName(subject),
        totalCount: stats.total,
        masteredCount: stats.mastered,
      }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, locale.value))
  })

  /** Every real topic of the current subject; B groups these into real domains.
   *  Curriculum order is preserved: the taxonomy index is the source of order. */
  const domainRows = computed(() =>
    topicIndex.value
      .filter((row) => row.subject === currentSubject.value)
      .map((row) => ({
        id: row.id,
        displayName: topicName(row, detailCache.value.get(row.id)),
        domain: row.domain,
        masteryLevel: progressByTopic.value.get(row.id) ?? 'available',
        topicKey: detailCache.value.get(row.id)?.topic_key ?? null,
      })))

  /** C and D see one real domain only; topics without a domain share `__other__`. */
  const topicRows = computed(() => {
    if (!currentDomain.value) return []
    return domainRows.value.filter((row) => (row.domain || OTHER_DOMAIN) === currentDomain.value)
  })

  const currentMastery = computed(() =>
    currentTopicId.value ? (progressByTopic.value.get(currentTopicId.value) ?? 'available') : 'available')

  const currentTitle = computed(() => {
    const row = topicRows.value.find((item) => item.id === currentTopicId.value)
    return row?.displayName ?? topicName({ id: currentTopicId.value, name: null, name_zh: null }, detailCache.value.get(currentTopicId.value))
  })

  /**
   * The stage the child has chosen: the query's stage when it names a real one,
   * otherwise the lowest available stage so C opens ready to start.
   */
  const effectiveDifficulty = computed<number | null>(() => {
    const available = stageDifficulties(questions.value)
    if (currentMastery.value === 'locked') return null
    if (selectedDifficulty.value !== null) {
      return available.includes(selectedDifficulty.value) ? selectedDifficulty.value : available[0] ?? null
    }
    return available[0] ?? null
  })

  const snapshot = computed<AtlasSnapshot>(() => {
    if (level.value === 'A') {
      return { ...buildSubjectSnapshot(subjectRows.value, t), labels: labels.value, loading: loading.value, error: error.value }
    }
    const subjectTitle = subjectName(currentSubject.value)
    const subjectArt = subjectKey(currentSubject.value, subjectTitle)
    if (level.value === 'B') {
      return {
        ...buildDomainSnapshot(currentSubject.value, subjectTitle, domainRows.value, t),
        labels: labels.value,
        loading: loading.value,
        error: error.value,
      }
    }
    if (level.value === 'C') {
      const rows = topicRows.value
      const visible = new Set(rows.map((row) => topicNodeId(row.id)))
      const edges = dependencies.value
        .filter((edge) => visible.has(topicNodeId(edge.topic_id)) && visible.has(topicNodeId(edge.prerequisite_id)))
        .map((edge) => ({ source: topicNodeId(edge.prerequisite_id), target: topicNodeId(edge.topic_id) }))
      return {
        ...buildTopicSnapshot(currentSubject.value, subjectTitle, rows, t, edges, currentDomain.value),
        labels: labels.value,
        loading: loading.value,
        error: error.value,
      }
    }
    const detail = currentTopicId.value ? detailCache.value.get(currentTopicId.value) : undefined
    const topic = resolveTopicKey(detail?.topic_key, currentTitle.value)
    return {
      ...buildStageSnapshot(
        currentTopicId.value,
        currentTitle.value,
        subjectArt,
        topic,
        questions.value,
        effectiveDifficulty.value,
        currentMastery.value,
        t,
      ),
      labels: labels.value,
      loading: loading.value,
      error: error.value,
    }
  })

  /**
   * Picks the taxonomy whose index actually contains the child's progress rows.
   * The child's profile language (which drives /child/learning/map/index) can
   * disagree with the UI locale (which drives the index default): progress rows
   * are then keyed by the other taxonomy and every mastered count reads 0.
   * When the locale default has no overlap, try the other taxonomy and use it
   * only if it does have progress, so a brand-new child still sees the locale
   * default.
   */
  async function ensureIndex(): Promise<void> {
    const progress = await getMyLearningMapIndex()
    progressRows.value = progress
    const preferred = sourceTaxonomyForLocale(locale.value)
    const progressKey = JSON.stringify(progress)
    if (
      sharedTopicIndex
      && sharedTopicIndex.taxonomy === preferred
      && sharedTopicIndex.progressKey === progressKey
      && countOverlap(sharedTopicIndex.rows, progress)
    ) {
      taxonomy.value = preferred
      topicIndex.value = sharedTopicIndex.rows
      return
    }
    let chosen = preferred
    let index = await getTopicIndex(preferred)
    if (!countOverlap(index, progress)) {
      const other: SourceTaxonomy = preferred === 'beijing' ? 'os-taxonomy' : 'beijing'
      const altIndex = await getTopicIndex(other).catch(() => [] as TopicIndexRow[])
      if (countOverlap(altIndex, progress) > 0) {
        chosen = other
        index = altIndex
      }
    }
    if (chosen !== taxonomy.value) detailCache.value = new Map()
    taxonomy.value = chosen
    topicIndex.value = index
    progressRows.value = progress
    sharedTopicIndex = { taxonomy: chosen, rows: index, progressKey }
  }

  async function loadSubject(subject: string, generation: number): Promise<void> {
    const ids = topicIndex.value.filter((row) => row.subject === subject).map((row) => row.id)
    const missing = ids.filter((id) => !detailCache.value.has(id))
    const [details, edges] = await Promise.all([
      missing.length ? loadTopicsByIds(missing, taxonomy.value) : Promise.resolve([] as TopicResponse[]),
      sharedDependencies.has(subject)
        ? Promise.resolve(sharedDependencies.get(subject)!)
        : getSubjectDependencies(subject, taxonomy.value).catch(() => [] as DependencyEdge[]),
    ])
    // A superseded response must not overwrite the current location's data.
    if (generation !== requestGeneration) return
    if (details.length) {
      const cache = new Map(detailCache.value)
      for (const detail of details) {
        cache.set(detail.id, detail)
        sharedDetails.set(detail.id, detail)
      }
      detailCache.value = cache
    }
    sharedDependencies.set(subject, edges)
    dependencies.value = edges
  }

  async function loadTopic(topicId: string, generation: number): Promise<void> {
    let detail = detailCache.value.get(topicId) ?? sharedDetails.get(topicId)
    if (!detail) {
      detail = await getTopicDetail(topicId, taxonomy.value)
      if (generation !== requestGeneration) return
      const cache = new Map(detailCache.value)
      cache.set(topicId, detail)
      detailCache.value = cache
      sharedDetails.set(topicId, detail)
    }
    const rows = sharedQuestions.get(topicId) ?? await listPracticeQuestions(topicId)
    // Late stage lists for a previous topic must never be shown.
    if (generation !== requestGeneration) return
    sharedQuestions.set(topicId, rows)
    questions.value = rows
  }

  async function reload(): Promise<void> {
    const generation = ++requestGeneration
    loading.value = true
    error.value = ''
    try {
      await ensureIndex()
      if (generation !== requestGeneration) return
      // A topic-only location (`?new=`, the practice result's way back) can only
      // be completed once the index is in hand.
      resolveTopicLocation()
      if (currentSubject.value) await loadSubject(currentSubject.value, generation)
      if (generation !== requestGeneration) return
      if (currentTopicId.value) await loadTopic(currentTopicId.value, generation)
    } catch (cause) {
      if (generation === requestGeneration) {
        error.value = t('knowledgeAtlas.loadError')
        console.warn('[KnowledgeAtlas] load failed', cause)
      }
    } finally {
      if (generation === requestGeneration) loading.value = false
    }
  }

  /**
   * The complete location of a topic query. A query may carry a topic without
   * its domain (`?new=<topicId>`, the practice result summary), without any
   * ancestor at all, or with stale ancestors from a hand-edited link; the
   * taxonomy index is the authority on where that topic lives, so fill in — or
   * correct — subject + domain (topics without a domain belong to `__other__`).
   * A query whose index has not loaded yet is left untouched.
   */
  function completeLocation(subject: string, domain: string, topicId: string): {
    subject: string
    domain: string
    topic: string
  } {
    if (!topicId) return { subject, domain, topic: topicId }
    const row = topicIndex.value.find((item) => item.id === topicId)
    if (!row) return { subject, domain, topic: topicId }
    return { subject: row.subject, domain: row.domain || OTHER_DOMAIN, topic: topicId }
  }

  /** Applies a route query; returns whether a reload is needed. The domain stays
   *  the raw taxonomy string so `Grammar & Punctuation` and `__other__` round-trip. */
  function syncFromQuery(query: {
    subject?: unknown
    domain?: unknown
    topic?: unknown
    stage?: unknown
  }): boolean {
    const subject = typeof query.subject === 'string' ? query.subject : ''
    const domain = typeof query.domain === 'string' ? query.domain : ''
    const topic = typeof query.topic === 'string' ? query.topic : ''
    const stage = typeof query.stage === 'string' ? Number(query.stage) : NaN
    // Compare against the *completed* location: a bare-topic query re-resolves to
    // the same subject/domain every time, so it must not look like a change.
    const location = completeLocation(subject, domain, topic)
    const changed = location.subject !== currentSubject.value
      || location.domain !== currentDomain.value
      || location.topic !== currentTopicId.value
    currentSubject.value = location.subject
    currentDomain.value = location.domain
    currentTopicId.value = location.topic
    selectedDifficulty.value = Number.isFinite(stage) && stage >= 1 ? stage : null
    return changed
  }

  /** Fills in a topic-only location once the taxonomy index is available. */
  function resolveTopicLocation(): void {
    if (!currentTopicId.value) return
    const location = completeLocation(currentSubject.value, currentDomain.value, currentTopicId.value)
    currentSubject.value = location.subject
    currentDomain.value = location.domain
  }

  /** The complete location of the current topic (subject + domain + topic), so
   *  the host can normalise a topic-only URL into one that round-trips. */
  function locationQuery(): { subject: string; domain: string; topic: string } {
    return {
      subject: currentSubject.value,
      domain: currentDomain.value,
      topic: currentTopicId.value,
    }
  }

  const ATLAS_PATH = '/learning'

  function pushLevel(subject: string, domain = '', topicId = '', stage: number | null = null): void {
    const query: Record<string, string> = { view: 'atlas' }
    if (subject) query.subject = subject
    if (domain) query.domain = domain
    if (topicId) query.topic = topicId
    if (stage !== null) query.stage = String(stage)
    void router.push({ path: ATLAS_PATH, query })
  }

  /** Host admission: re-checks layer, ID and lock state the visual gate already applied. */
  function activate(id: string): void {
    const current = snapshot.value
    if (current.loading || current.error || !current.nodes.some((node) => node.id === id && node.status !== 'locked')) return
    if (level.value === 'A' && id.startsWith('subject:')) {
      const subject = id.slice('subject:'.length)
      if (subject) pushLevel(subject)
      return
    }
    if (level.value === 'B' && id.startsWith('domain:')) {
      const domain = id.slice('domain:'.length)
      if (domain) pushLevel(currentSubject.value, domain)
      return
    }
    if (level.value === 'C' && id.startsWith('topic:')) {
      pushLevel(currentSubject.value, currentDomain.value, id.slice('topic:'.length))
      return
    }
    if (level.value === 'D') {
      const difficulty = difficultyOf(id)
      if (difficulty !== null) {
        selectedDifficulty.value = difficulty
        void router.replace({ path: ATLAS_PATH, query: { view: 'atlas', subject: currentSubject.value, domain: currentDomain.value, topic: currentTopicId.value, stage: String(difficulty) } })
      }
    }
  }

  function difficultyOf(id: string): number | null {
    const prefix = `stage:${currentTopicId.value}:`
    if (!id.startsWith(prefix)) return null
    const difficulty = Number(id.slice(prefix.length))
    return Number.isInteger(difficulty) && difficulty >= 1 ? difficulty : null
  }

  /** Starts the real practice session; the server remains the authority on admission. */
  function challenge(id: string): void {
    const current = snapshot.value
    if (current.level !== 'D' || current.loading || current.error || current.canChallenge !== true) return
    if (id !== current.selectedId || !currentTopicId.value) return
    const difficulty = difficultyOf(id)
    if (difficulty === null) return
    const mode = currentMastery.value === REVIEW ? 'review' : difficulty >= 4 ? 'challenge' : 'practice'
    void router.push({ name: 'PracticeSession', params: { topicId: currentTopicId.value }, query: { mode } })
  }

  return {
    snapshot,
    level,
    loading,
    error,
    currentSubject,
    currentDomain,
    currentTopicId,
    topicIndex,
    subjectName,
    reload,
    syncFromQuery,
    locationQuery,
    activate,
    challenge,
  }
}
