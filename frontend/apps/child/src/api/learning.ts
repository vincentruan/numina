// Shared learning API types and functions for the child app.
// NOTE: Type definitions (TopicResponse, ProgressResponse, etc.) are duplicated
// in apps/main/src/api/learning.ts — extract to @numina/types when drift becomes painful.
import http from './index'
import { useLocale } from '@/utils/locale'

export function sourceTaxonomyForLocale(locale: string): 'beijing' | 'os-taxonomy' {
  return locale === 'zh-CN' ? 'beijing' : 'os-taxonomy'
}

// --- Interfaces (IDs as string — Snowflake serialization) ---

export interface CurriculumStandard {
  key: string
  name: string
  code: string | null
}

export interface RealWorldConnection {
  context: string
  explanation: string
  icon?: string | null
  image_url?: string | null
}

export interface TopicResponse {
  id: string
  topic_key: string
  topic_type: string
  subject: string
  domain: string | null
  name: string | null
  name_zh: string | null
  description: string
  description_zh: string | null
  age_range_start: number | null
  age_range_end: number | null
  age_group: string
  centrality: number | null
  evidence: string[]
  evidence_zh: string[] | null
  assessment_prompt: string | null
  assessment_prompt_zh: string | null
  standards: string[]
  ability_dimensions: string[] | null
  deprecated: boolean
  source_taxonomy: string
  curriculum_standards: CurriculumStandard[] | null
  real_world_connections?: RealWorldConnection[] | null
  real_world_connections_zh?: RealWorldConnection[] | null
}

export interface ProgressResponse {
  id: string
  child_id: string
  topic_id: string
  mastery_level: string
  mastery_score: number | null
  completed_via: string | null
  attempts: number
  xp_earned: number
  last_practice_at: string | null
  first_mastered_at: string | null
  stability: number | null
  next_review_at: string | null
  ability_dimensions_score: Record<string, number> | null
  /** Navigation index from /child/learning/map — lets the cluster map build
   *  subject tabs and mastery nodes without fetching full topic detail. */
  subject?: string | null
  domain?: string | null
  age_group?: string | null
}

export interface HookQuestionResponse {
  id: string
  topic_id: string
  question_text: string
  question_text_zh: string | null
  age_group: string
  difficulty: string
  review_status: string
}

export interface AssignmentResponse {
  id: string
  family_id: string
  child_id: string
  topic_id: string
  path_id: string | null
  created_by: string
  assignment_type: string
  status: string
  priority: number
  due_date: string | null
  created_at: string
  completed_at: string | null
  topic?: TopicResponse | null
}

export interface SessionResponse {
  id: string
  assignment_id: string | null
  child_id: string
  topic_id: string
  thread_id: string | null
  session_type: string
  score: number | null
  duration_seconds: number | null
  started_at: string
  ended_at: string | null
  difficulty_warning?: {
    type: 'age' | 'prerequisite'
    level?: string
    child_level?: string
    suggested_topic_id?: string
    suggested_topic_name?: string
    suggested_topic_name_zh?: string
    unmet_count?: number
  } | null
}

export interface SessionCreate {
  topic_id: string
  assignment_id?: string
  session_type?: string
}

export interface ChildLearningOverview {
  child_id: string
  child_name: string
  mastered_count: number
  learning_count: number
  available_count: number
  locked_count: number
  review_count: number
  total_study_minutes: number
}

export interface ChildProgressOverview {
  mastered_count: number
  learning_count: number
  available_count: number
  locked_count: number
  review_count: number
  assessing_count: number
  parent_review_count: number
  total_study_minutes: number
  today_study_minutes: number
}

export interface TodayLearningResponse {
  current_topic: TopicResponse | null
  pending_assignment: AssignmentResponse | null
  review_due_topic: TopicResponse | null
  recommended_topic: TopicResponse | null
  study_minutes_today: number
  current_zone: string
  learning_streak_days: number
}

export interface LearningStatsResponse {
  child_id: string
  cumulative_xp: number
  level: number
  level_name_zh: string
  level_name_en: string
  level_emoji: string
  next_level_threshold: number | null
  learning_streak_days: number
  current_zone: string
  onboarding_completed: boolean
}

export interface TopicEdge {
  topic: TopicResponse
  review_status: string | null
}

export interface TopicGraphResponse {
  topic: TopicResponse
  prerequisites: TopicEdge[]
  dependents: TopicEdge[]
}

// Composite type: progress with topic detail for the map view
export interface ProgressWithTopic extends ProgressResponse {
  topic: TopicResponse
}

// --- API Functions ---

export async function getMyLearningMap(): Promise<ProgressResponse[]> {
  const res = await http.get('/child/learning/map')
  return res.data
}

/** Slim per-row index for the cluster map — only topic_id, mastery_level,
 *  next_review_at, subject, domain, age_group. */
export async function getMyLearningMapIndex(): Promise<
  Array<{
    topic_id: string
    mastery_level: string
    next_review_at: string | null
    subject?: string | null
    domain?: string | null
    age_group?: string | null
  }>
> {
  // Pin the taxonomy the map is rendering (UI locale), matching getTopicIndex
  // and getClusters. Deriving it from the stored child.language instead would
  // drop every progress row of a subject that only exists in the other taxonomy.
  const res = await http.get('/child/learning/map/index', {
    params: { source_taxonomy: sourceTaxonomyForLocale(useLocale().currentLocale.value) },
  })
  return res.data
}

export async function getMyAssignments(status?: string): Promise<AssignmentResponse[]> {
  const res = await http.get('/child/learning/assignments', {
    params: status ? { status } : {},
  })
  return res.data
}

export async function getTopicDetail(
  topicId: string,
  sourceTaxonomy?: 'beijing' | 'os-taxonomy',
): Promise<TopicResponse> {
  const res = await http.get(`/learning/topics/${topicId}`, {
    params: sourceTaxonomy ? { source_taxonomy: sourceTaxonomy } : {},
  })
  return res.data
}

export async function getTopicHook(topicId: string): Promise<HookQuestionResponse | null> {
  const res = await http.get(`/child/learning/topics/${topicId}/hook`)
  return res.data
}

export async function createSession(req: SessionCreate): Promise<SessionResponse> {
  const res = await http.post('/child/learning/sessions', req)
  return res.data
}

export async function getSession(sessionId: string): Promise<SessionResponse> {
  const res = await http.get(`/child/learning/sessions/${sessionId}`)
  return res.data
}

export async function startAssessment(sessionId: string): Promise<ProgressResponse> {
  const res = await http.post(`/child/learning/sessions/${sessionId}/start-assessment`)
  return res.data
}

export async function submitAssignment(assignmentId: string): Promise<ProgressResponse> {
  const res = await http.post(`/child/learning/assignments/${assignmentId}/submit`)
  return res.data
}

export async function getMyProgress(): Promise<ChildProgressOverview> {
  const res = await http.get('/child/learning/progress')
  return res.data
}

export async function getMyLearningStats(): Promise<LearningStatsResponse> {
  const res = await http.get('/child/learning/stats')
  return res.data
}

export async function completeOnboarding(): Promise<{ onboarding_completed: boolean }> {
  const res = await http.post('/child/learning/onboarding/complete')
  return res.data
}

export async function getTodayLearning(): Promise<TodayLearningResponse> {
  const res = await http.get('/child/learning/today')
  return res.data
}

export async function getTopicsBatch(
  ids: string[],
  sourceTaxonomy?: 'beijing' | 'os-taxonomy',
): Promise<TopicResponse[]> {
  const res = await http.get(`/learning/topics/batch?ids=${ids.join(',')}`, {
    params: sourceTaxonomy ? { source_taxonomy: sourceTaxonomy } : {},
  })
  return res.data
}

export async function endSession(sessionId: string): Promise<SessionResponse> {
  const res = await http.post(`/child/learning/sessions/${sessionId}/end`)
  return res.data
}

export async function getTopicGraph(topicId: string): Promise<TopicGraphResponse> {
  const res = await http.get(`/learning/topics/${topicId}/graph`)
  return res.data
}

export interface DependencyEdge {
  topic_id: string
  prerequisite_id: string
  strength: string | null
}

export async function getSubjectDependencies(
  subject: string,
  sourceTaxonomy?: 'beijing' | 'os-taxonomy',
): Promise<DependencyEdge[]> {
  const res = await http.get(`/learning/dependencies`, {
    params: sourceTaxonomy ? { subject, source_taxonomy: sourceTaxonomy } : { subject },
  })
  return res.data
}

/** Slim topic index row — GET /learning/topics/index (browse UI). */
export interface TopicIndexRow {
  id: string
  subject: string
  domain: string
  name: string | null
  name_zh: string | null
  age_group: string
}

/** Full subject → domain → topic index (lighter than full topic payloads).
 *
 *  #F14: the taxonomy is static reference data (~267 KB) that every map visit
 *  needs. Cache the in-flight promise at module level so concurrent and
 *  repeat calls share one request; `refreshTopicIndex()` drops it for
 *  pull-to-refresh. */
const topicIndexCache = new Map<string, Promise<TopicIndexRow[]>>()

export async function getTopicIndex(sourceTaxonomy?: 'beijing' | 'os-taxonomy'): Promise<TopicIndexRow[]> {
  const locale = sourceTaxonomy ? undefined : useLocale().currentLocale.value
  const taxonomy = sourceTaxonomy ?? sourceTaxonomyForLocale(locale ?? 'zh-CN')
  if (!topicIndexCache.has(taxonomy)) {
    topicIndexCache.set(
      taxonomy,
      http
        .get('/learning/topics/index', { params: { source_taxonomy: taxonomy } })
        .then((res) => res.data as TopicIndexRow[])
        .catch((err) => {
          topicIndexCache.delete(taxonomy) // don't cache a failure
          throw err
        }),
    )
  }
  return topicIndexCache.get(taxonomy)!
}


/** Drop the cached taxonomy index so the next call refetches. */
export function refreshTopicIndex(): void {
  topicIndexCache.clear()
}

// --- Knowledge Map Exploration (R11, R12) ---

export interface MapExplorationCreate {
  duration_ms: number
  max_zoom_level: number
  topic_selected: boolean
  interaction_count: number
  selected_topic_id?: string
}

export interface MapExplorationResponse {
  id: string
  duration_ms: number
  max_zoom_level: number
  topic_selected: boolean
  interaction_count: number
  selected_topic_id: string | null
  created_at: string
}

/** Record one completed map visit (posted when the child leaves the map).
 *  #11: the beacon is fire-and-forget telemetry, so opt out of the offline
 *  queue to avoid duplicate rows on replay and a spurious pending-sync badge. */
export async function recordMapExploration(
  payload: MapExplorationCreate,
): Promise<MapExplorationResponse> {
  const res = await http.post('/child/learning/map/explorations', payload, {
    _skipOfflineQueue: true,
  })
  return res.data
}

/** Translate a topic's content to Chinese. Returns translated fields. */
export async function translateTopic(topicId: string): Promise<{
  name_zh: string | null
  description_zh: string | null
  evidence_zh: string[] | null
  assessment_prompt_zh: string | null
}> {
  const res = await http.post(`/learning/topics/${topicId}/translate`)
  return res.data
}

// --- Path types ---

export interface PathItemResponse {
  id: string
  path_id: string
  topic_id: string
  sort_order: number
  status: string
  topic_name: string | null
  topic_name_zh: string | null
  completed_at: string | null
}

export interface PathResponse {
  id: string
  family_id: string
  child_id: string
  created_by: string
  name: string
  name_zh: string | null
  description: string
  status: string
  per_task_score: number
  bonus_score: number
  milestone_scores: { threshold: number; bonus: number }[]
  due_date: string | null
  created_at: string
  completed_at: string | null
  items: PathItemResponse[]
  completed_count: number
  total_count: number
  next_milestone: { threshold: number; bonus: number; progress: string } | null
}

export async function getMyPaths(): Promise<PathResponse[]> {
  const res = await http.get('/child/learning/paths')
  return res.data
}

export async function getMyPath(pathId: string): Promise<PathResponse> {
  const res = await http.get(`/child/learning/paths/${pathId}`)
  return res.data
}

// --- Cluster Map types (U2) ---

export interface ClusterResponse {
  id: string | null
  subject: string
  domain: string
  age_range_start: number | null
  age_group: string
  summary: string
  topic_count: number
}

export interface BridgeResponse {
  from_cluster_domain: string
  from_subject: string
  to_cluster_domain: string
  to_subject: string
  edge_count: number
  source_type: 'explicit' | 'inferred' | 'mixed'
  max_confidence: number
}

/** Clusters for the taxonomy the map is rendering.
 *
 *  The subject tabs come from `getTopicIndex`, which resolves the taxonomy from
 *  the UI locale. Clusters must resolve the same way: the child's stored
 *  `language` can differ from the locale they are browsing in, and every
 *  subject that exists only in the other taxonomy would read as empty. */
export async function getClusters(
  subject?: string,
  sourceTaxonomy?: 'beijing' | 'os-taxonomy',
): Promise<ClusterResponse[]> {
  const taxonomy =
    sourceTaxonomy ?? sourceTaxonomyForLocale(useLocale().currentLocale.value)
  const res = await http.get('/child/learning/clusters', {
    params: { ...(subject ? { subject } : {}), source_taxonomy: taxonomy },
  })
  return res.data
}

export async function getBridges(
  subject?: string,
  sourceTaxonomy?: 'beijing' | 'os-taxonomy',
): Promise<BridgeResponse[]> {
  const taxonomy =
    sourceTaxonomy ?? sourceTaxonomyForLocale(useLocale().currentLocale.value)
  const res = await http.get('/child/learning/bridges', {
    params: { ...(subject ? { subject } : {}), source_taxonomy: taxonomy },
  })
  return res.data
}

// --- Recommendation Path types ---

export interface RecommendedTopic {
  topic_id: string
  topic_name: string
  reasons: string[]
  centrality: number
  prerequisites_met: boolean
  suggested_position: number
}

export interface RecommendationPathDetail {
  name: string
  topics: RecommendedTopic[]
  total_count: number
}

export interface RecommendationPathResponse {
  path: RecommendationPathDetail
}

export async function fetchRecommendationPath(
  limit = 5,
): Promise<RecommendationPathResponse> {
  const res = await http.get('/child/learning/recommendations', {
    params: { limit },
  })
  return res.data
}



// --- Knowledge Castle (U4) ---

export interface CastleFloor {
  domain: string
  mastered_count: number
  learning_count: number
  review_due_count: number
  total_count: number
}

export interface CastleTower {
  subject: string
  mastered_count: number
  learning_count: number
  review_due_count: number
  total_count: number
  floors: CastleFloor[]
}

export interface CastleWindow {
  topic_id: string
  topic_name: string
  topic_name_zh: string
  /** Closed set: "复习到期" | "推荐学习" */
  reason: string
  subject: string
  domain: string
}

export interface CastleIndex {
  towers: CastleTower[]
  windows: CastleWindow[]
  streak_days: number
}

export async function fetchCastle(): Promise<CastleIndex> {
  const res = await http.get('/child/learning/castle/index')
  return res.data
}
