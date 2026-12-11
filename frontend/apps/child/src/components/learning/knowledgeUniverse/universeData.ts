/**
 * Pure adapter from existing learning APIs to the Universe/Domain/Family/Stage
 * model. No title similarity, age grouping or invented difficulty: family is
 * the taxonomy domain, and a stage exists only for a real question difficulty.
 */
import {
  fetchCastle,
  getBridges,
  getClusters,
  getMyLearningMapIndex,
  getSubjectDependencies,
  getTopicIndex,
  type BridgeResponse,
  type CastleIndex,
  type ClusterResponse,
  type DependencyEdge,
  type TopicIndexRow,
} from '@/api/learning'
import { fetchRecommendationPath } from '@/api/learning'
import { listPracticeQuestions } from '@/api/practice'
import { landmarkFor } from './subjectLandmarks'

export type UniverseStatus = 'mastered' | 'learning' | 'available' | 'review' | 'locked'

export interface ProgressRow {
  topic_id: string
  mastery_level: string
  next_review_at: string | null
  subject?: string | null
  domain?: string | null
}

export interface QuestionDifficultyRow {
  topic_id: string
  difficulty: number
}

export interface UniverseInput {
  castle: CastleIndex
  topics: TopicIndexRow[]
  progress: ProgressRow[]
  dependencies: DependencyEdge[]
  bridges: BridgeResponse[]
  clusters: ClusterResponse[]
  questions: QuestionDifficultyRow[]
  recommendations: string[]
}

export interface StageNode {
  id: string
  difficulty: number
  topicIds: string[]
  status: UniverseStatus
}

export interface FamilyNode {
  id: string
  domain: string
  label: string
  stages: StageNode[]
  status: UniverseStatus
}

export interface DomainNode {
  domain: string
  families: FamilyNode[]
}

export interface SubjectNode {
  id: string
  subject: string
  level: number
  totalCount: number
  masteredCount: number
  domains: DomainNode[]
  families: FamilyNode[]
  landmark: string
  accent: string
}

export interface UniverseModel {
  subjects: SubjectNode[]
  bridges: BridgeResponse[]
  dependencies: DependencyEdge[]
}

export function statusFor(topicId: string, input: UniverseInput): UniverseStatus {
  const progress = input.progress.find((row) => row.topic_id === topicId)
  const topic = input.topics.find((row) => row.id === topicId)
  const missing = input.dependencies.some((edge) => {
    if (edge.topic_id !== topicId) return false
    const prerequisite = input.topics.find((row) => row.id === edge.prerequisite_id)
    if (!topic || !prerequisite || prerequisite.subject !== topic.subject) return true
    return !input.progress.some(
      (candidate) => candidate.topic_id === edge.prerequisite_id
        && candidate.mastery_level === 'mastered',
    )
  })
  if (missing) return 'locked'
  if (progress?.next_review_at && Date.parse(progress.next_review_at) <= Date.now()) return 'review'
  if (progress?.mastery_level === 'mastered') return 'mastered'
  if (progress?.mastery_level === 'learning') return 'learning'
  return 'available'
}

function statusRank(status: UniverseStatus): number {
  return { locked: 0, review: 1, learning: 2, available: 3, mastered: 4 }[status]
}

export function buildUniverseModel(input: UniverseInput): UniverseModel {
  const subjects = input.castle.towers.map((tower): SubjectNode => {
    const landmark = landmarkFor(tower.subject)
    const towerTopics = input.topics.filter((row) => row.subject === tower.subject)
    const domains = tower.floors.map((floor): DomainNode => {
      const rows = towerTopics.filter((row) => (row.domain || '__other__') === floor.domain)
      const families = [newFamily(tower.subject, floor.domain, rows, input)]
      return { domain: floor.domain, families }
    })
    return {
      id: tower.subject,
      subject: tower.subject,
      level: tower.total_count > 0
        ? Math.min(5, Math.floor((tower.mastered_count / tower.total_count) * 5) + 1)
        : 1,
      totalCount: tower.total_count,
      masteredCount: tower.mastered_count,
      domains,
      families: domains.flatMap((domain) => domain.families),
      landmark: landmark.landmark,
      accent: landmark.accent,
    }
  })
  return { subjects, bridges: input.bridges, dependencies: input.dependencies }
}

function newFamily(subject: string, domain: string, rows: TopicIndexRow[], input: UniverseInput): FamilyNode {
  const questionByTopic = new Map<string, Set<number>>()
  for (const question of input.questions) {
    if (!rows.some((row) => row.id === question.topic_id)) continue
    const levels = questionByTopic.get(question.topic_id) ?? new Set<number>()
    levels.add(question.difficulty)
    questionByTopic.set(question.topic_id, levels)
  }
  const allLevels = new Set([...questionByTopic.values()].flatMap((levels) => [...levels]))
  const levels = allLevels.size > 0 ? [...allLevels].sort((a, b) => a - b) : [0]
  const stages = levels.map((difficulty): StageNode => {
    const candidates = rows
      .filter((row) => difficulty === 0
        ? questionByTopic.get(row.id) === undefined
        : questionByTopic.get(row.id)?.has(difficulty) === true)
      .map((row) => row.id)
    const topicIds = [...new Set(candidates)]
    const statuses = topicIds.map((id) => statusFor(id, input))
    const status = statuses.reduce<UniverseStatus>(
      (best, current) => statusRank(current) < statusRank(best) ? current : best,
      'mastered',
    )
    return {
      id: `${subject}:${domain}:${difficulty}`,
      difficulty,
      topicIds,
      status: statuses.length === 0 ? 'locked' : status,
    }
  })
  const familyStatus = stages.reduce<UniverseStatus>(
    (best, stage) => statusRank(stage.status) < statusRank(best) ? stage.status : best,
    'mastered',
  )
  return {
    id: `${subject}:${domain}`,
    domain,
    label: domain,
    stages,
    status: stages.length === 0 ? 'locked' : familyStatus,
  }
}

async function loadInput(withDifficulties = true): Promise<UniverseInput> {
  const injected = import.meta.env.DEV
    ? (window as unknown as { __universeFixture?: () => UniverseInput | Promise<UniverseInput> }).__universeFixture
    : undefined
  const base = injected ? await injected() : await loadBaseInput()
  if (!withDifficulties || base.questions.length > 0) return base
  if (import.meta.env.DEV
    && (window as unknown as { __universeFixture?: unknown }).__universeFixture) return base
  return { ...base, questions: await loadDifficulties(base.topics) }
}

async function loadBaseInput(): Promise<UniverseInput> {
  const [castle, topics, progress, clusters, bridges, recommendation] = await Promise.all([
    fetchCastle(),
    getTopicIndex(),
    getMyLearningMapIndex(),
    getClusters(),
    getBridges(),
    fetchRecommendationPath(12),
  ])
  const deps = await Promise.all(castle.towers.map((tower) => getSubjectDependencies(tower.subject)))
  return {
    castle,
    topics,
    progress,
    dependencies: deps.flat(),
    bridges,
    clusters,
    questions: [],
    recommendations: recommendation.path.topics.map((topic) => topic.topic_id),
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await worker(items[index])
    }
  })
  await Promise.all(runners)
  return results
}

export async function loadDifficulties(topics: TopicIndexRow[]): Promise<QuestionDifficultyRow[]> {
  const rows = await mapWithConcurrency(topics, 8, async (topic) => {
    try {
      const questions = await listPracticeQuestions(topic.id)
      return questions.map((question) => ({ topic_id: topic.id, difficulty: question.difficulty }))
    } catch {
      return [] as QuestionDifficultyRow[]
    }
  })
  return rows.flat()
}

type InputLoader = () => Promise<UniverseInput>

let summaryRequest: Promise<UniverseInput> | null = null
let planetRequest: Promise<UniverseInput> | null = null
let islandRequest: Promise<UniverseInput> | null = null
let activeGeneration = 0

export function resetUniverseLoaders(): void {
  summaryRequest = null
  planetRequest = null
  islandRequest = null
  activeGeneration += 1
}

/** Invalidate cached summary data after learning progress changes. */
export function refreshUniverseSummary(): void {
  summaryRequest = null
  activeGeneration += 1
}

function withGeneration(signal: AbortSignal | undefined, loader: InputLoader): Promise<UniverseInput> {
  const generation = activeGeneration
  if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'))
  return Promise.resolve(loader()).then((input) => {
    if (generation !== activeGeneration) throw new DOMException('Stale universe request', 'AbortError')
    return input
  })
}

export function loadUniverseSummary(signal?: AbortSignal): Promise<UniverseInput> {
  if (!summaryRequest) {
    summaryRequest = withGeneration(signal, () => loadInput(false))
  }
  return summaryRequest
}

const islandRequests = new Map<string, Promise<UniverseInput>>()

export function loadPlanet(subject: string, signal?: AbortSignal, loader?: InputLoader): Promise<UniverseInput> {
  void subject
  void signal
  if (loader) {
    if (!planetRequest) planetRequest = loader()
    return planetRequest
  }
  if (!planetRequest) planetRequest = loadInput()
  return planetRequest
}

export function loadIsland(familyId: string, signal?: AbortSignal, loader?: InputLoader): Promise<UniverseInput> {
  void signal
  const existing = islandRequests.get(familyId)
  if (existing) return existing
  const request = withGeneration(undefined, loader ?? (() => loadInput()))
  void request.catch(() => undefined)
  islandRequests.set(familyId, request)
  void request.finally(() => islandRequests.delete(familyId))
  return request
}
