// Shared learning API types and functions for the parent (main) app.
// NOTE: Type definitions (TopicResponse, ProgressResponse, etc.) are duplicated
// in apps/child/src/api/learning.ts — extract to @numina/types when drift becomes painful.
import http from './index'

// --- Interfaces (IDs as string — Snowflake serialization) ---

export interface ChildLearningOverview {
  child_id: string
  child_name: string
  mastered_count: number
  learning_count: number
  available_count: number
  locked_count: number
  review_count: number
  total_study_minutes: number
  cumulative_xp: number
  level: number
  level_name_zh: string
  learning_streak_days: number
}

export interface CurriculumStandard {
  key: string
  name: string
  code: string | null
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

export interface ReviewItem {
  progress_id: string
  child_id: string
  child_name: string
  topic_id: string
  topic_name: string
  topic_description: string
  evidence: string[]
  evidence_zh: string[] | null
  attempts: number
  study_duration_seconds: number
  submitted_at: string
}

// Composite type: progress with topic detail for the map view
export interface ProgressWithTopic extends ProgressResponse {
  topic: TopicResponse
}

// --- API Functions ---

export async function getLearningChildren(): Promise<ChildLearningOverview[]> {
  const res = await http.get('/family/learning/children')
  return res.data
}

export async function getChildMap(childId: string): Promise<ProgressResponse[]> {
  const res = await http.get(`/family/learning/children/${childId}/map`)
  return res.data
}

export async function getChildProgress(childId: string): Promise<ProgressResponse[]> {
  const res = await http.get(`/family/learning/children/${childId}/progress`)
  return res.data
}

export async function createAssignment(req: {
  child_id: string
  topic_id: string
  due_date?: string
  priority?: number
}): Promise<AssignmentResponse> {
  const res = await http.post('/family/learning/assignments', req)
  return res.data
}

export async function getAssignments(childId?: string): Promise<AssignmentResponse[]> {
  const res = await http.get('/family/learning/assignments', {
    params: childId ? { child_id: childId } : {},
  })
  return res.data
}

export async function getReviews(): Promise<ReviewItem[]> {
  const res = await http.get('/family/learning/reviews')
  return res.data
}

export async function approveReview(progressId: string): Promise<ProgressResponse> {
  const res = await http.post(`/family/learning/reviews/${progressId}/approve`)
  return res.data
}

export async function rejectReview(progressId: string): Promise<ProgressResponse> {
  const res = await http.post(`/family/learning/reviews/${progressId}/reject`)
  return res.data
}

export async function getTopicDetail(topicId: string): Promise<TopicResponse> {
  const res = await http.get(`/family/learning/topics/${topicId}`)
  return res.data
}

export async function getTopicsBatch(ids: string[]): Promise<TopicResponse[]> {
  const res = await http.get(`/learning/topics/batch?ids=${ids.join(',')}`)
  return res.data
}

/** Lightweight topic index item for browse UI (index bar). */
export interface TopicIndexItem {
  id: string
  subject: string
  domain: string
  name: string | null
  name_zh: string | null
  age_group: string
}

export async function getTopicIndex(): Promise<TopicIndexItem[]> {
  const res = await http.get('/learning/topics/index')
  return res.data
}

export async function searchTopics(query: string): Promise<TopicResponse[]> {
  const res = await http.get('/learning/topics', { params: { search: query, limit: 50 } })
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

// --- Learning Path API ---

export interface PathCreateRequest {
  child_id: string
  name: string
  name_zh?: string
  description?: string
  topic_ids: string[]
  per_task_score?: number
  bonus_score?: number
  milestone_scores?: { threshold: number; bonus: number }[]
  due_date?: string
}

export interface PathResponse {
  id: string
  child_id: string
  name: string
  name_zh: string | null
  description: string | null
  description_zh: string | null
  status: string
  per_task_score: number
  bonus_score: number
  milestone_scores: { threshold: number; bonus: number }[]
  due_date: string | null
  completed_at: string | null
  next_milestone: { threshold: number; bonus: number; progress: string } | null
  completed_count: number
  total_count: number
  items: {
    id: string
    topic_id: string
    topic_name: string | null
    topic_name_zh: string | null
    status: string
    sort_order: number
    completed_at: string | null
  }[]
  created_at: string
}

export async function createPath(req: PathCreateRequest): Promise<PathResponse> {
  const res = await http.post('/family/learning/paths', req)
  return res.data
}

export async function getPaths(childId?: string): Promise<PathResponse[]> {
  const params = childId ? { child_id: childId } : {}
  const res = await http.get('/family/learning/paths', { params })
  return res.data
}

export async function getPath(pathId: string): Promise<PathResponse> {
  const res = await http.get(`/family/learning/paths/${pathId}`)
  return res.data
}

export async function archivePath(pathId: string): Promise<PathResponse> {
  const res = await http.post(`/family/learning/paths/${pathId}/archive`)
  return res.data
}

// --- Preset Paths & Recommendations (Task 4/5) ---

export interface PresetPathResponse {
  id: string
  name: string
  name_zh: string | null
  description: string | null
  description_zh: string | null
  grade: number
  semester: string
  subject: string
  topic_count: number
  created_at: string
}

export interface RecommendationTopicItem {
  topic_id: string
  topic_name: string
  reasons: string[]
}

export interface RecommendationPathResponse {
  path: {
    name: string
    topics: RecommendationTopicItem[]
    total_count: number
  }
}

export interface AiReviewStatusResponse {
  ai_auto_pass_paused: boolean
  consecutive_overrides: number
}

export async function getRecommendations(childId: string): Promise<RecommendationPathResponse> {
  const res = await http.get(`/family/learning/children/${childId}/recommendations`)
  return res.data
}

export async function getPresetPaths(params?: { grade?: number; semester?: string; subject?: string }): Promise<PresetPathResponse[]> {
  const res = await http.get('/family/learning/preset-paths', { params })
  return res.data
}

export async function assignPresetPath(presetId: string, childId: string): Promise<PathResponse> {
  const res = await http.post(`/family/learning/preset-paths/${presetId}/assign`, { child_id: childId })
  return res.data
}

export async function overrideReview(
  progressId: string,
  newDecision: string,
  reason?: string,
): Promise<ProgressResponse> {
  const res = await http.post(`/family/learning/reviews/${progressId}/override`, {
    new_decision: newDecision,
    reason,
  })
  return res.data
}

export async function getAiReviewStatus(childId: string): Promise<AiReviewStatusResponse> {
  const res = await http.get(`/family/learning/children/${childId}/ai-review-status`)
  return res.data
}

// --- Cluster Map types (parent view of child's cluster territories) ---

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

export async function getChildClusters(
  childId: string,
  subject?: string,
): Promise<ClusterResponse[]> {
  const res = await http.get(`/family/learning/children/${childId}/clusters`, {
    params: subject ? { subject } : {},
  })
  return res.data
}

export async function getChildBridges(
  childId: string,
  subject?: string,
): Promise<BridgeResponse[]> {
  const res = await http.get(`/family/learning/children/${childId}/bridges`, {
    params: subject ? { subject } : {},
  })
  return res.data
}

// --- Smart Tutor (Parent View, Issue #194) ---

export interface SmartTutorSessionResponse {
  session_id: string
  topic_id: string
  topic_name: string
  topic_name_zh: string | null
  subject: string
  started_at: string
  completed_at: string | null
  final_phase: string | null
  total_steps: number
  misconceptions_detected: Array<{
    misconception_id: string
    category: string
    description: string
  }>
  outcome: string | null
}

export interface SmartTutorSessionDetailResponse extends SmartTutorSessionResponse {
  steps: Array<{
    step: number
    phase: string
    quality: string
    next_phase: string | null
    strategy: string
    question_id: string
  }>
  ai_evaluation: Record<string, unknown> | null
}

export async function getChildSmartTutorSessions(
  childId: string,
  limit = 20,
): Promise<SmartTutorSessionResponse[]> {
  const res = await http.get(`/family/learning/children/${childId}/smart-tutor/sessions`, {
    params: { limit },
  })
  return res.data
}

export async function getChildSmartTutorSession(
  childId: string,
  sessionId: string,
): Promise<SmartTutorSessionDetailResponse> {
  const res = await http.get(
    `/family/learning/children/${childId}/smart-tutor/sessions/${sessionId}`,
  )
  return res.data
}

// --- Knowledge Castle (Parent View, Issue #235) ---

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

/** Closed set emitted by the backend (see castle_service). */
export type CastleWindowReason = '复习到期' | '推荐学习'

export interface CastleWindow {
  topic_id: string
  topic_name: string
  topic_name_zh: string
  reason: CastleWindowReason
  subject: string
  domain: string
}

export interface CastleIndex {
  towers: CastleTower[]
  windows: CastleWindow[]
  streak_days: number
}

export async function fetchChildCastle(childId: string): Promise<CastleIndex> {
  const res = await http.get(`/family/learning/children/${childId}/castle/index`)
  return res.data
}

// --- Progress Overview (Parent View, Issue #245) ---

export interface ParentChildLearningStats {
  child_id: string
  cumulative_xp: number
  level: number
  level_name_zh: string
  level_name_en: string
  level_emoji: string
  next_level_threshold: number | null
  next_level_name_zh: string | null
  next_level_name_en: string | null
  learning_streak_days: number
  total_study_minutes: number
  today_study_minutes: number
  mastered_count: number
  learning_count: number
  available_count: number
  review_count: number
}

export interface ParentWeakTopicItem {
  topic_id: string
  topic_name: string
  topic_name_zh: string | null
  total_attempts: number
  correct_attempts: number
  accuracy: number
  last_practice_at: string
  mastery_level: string
}

export interface ParentPracticeSessionItem {
  session_id: string
  topic_id: string
  topic_name: string
  topic_name_zh: string | null
  session_mode: string
  total_score: number | null
  completed_count: number
  total_count: number
  started_at: string
  ended_at: string | null
}

export async function getChildLearningStats(
  childId: string,
): Promise<ParentChildLearningStats> {
  const res = await http.get(`/family/learning/children/${childId}/learning-stats`)
  return res.data
}

export async function getChildWeakTopics(
  childId: string,
): Promise<ParentWeakTopicItem[]> {
  const res = await http.get(`/family/learning/children/${childId}/weak-topics`)
  return res.data
}

export async function getChildPracticeSessions(
  childId: string,
  limit = 10,
  offset = 0,
): Promise<ParentPracticeSessionItem[]> {
  const res = await http.get(`/family/learning/children/${childId}/practice-sessions`, {
    params: { limit, offset },
  })
  return res.data
}
