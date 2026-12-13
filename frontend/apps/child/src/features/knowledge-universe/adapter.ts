import { semanticAsset, type AssetKey, type LearningNode, type LearningSnapshot, type SubjectKey, type TopicKey } from './contract'

export { semanticAsset } from './contract'

export const SUBJECT_ASSETS: Readonly<Record<string, SubjectKey>> = {
  chinese: 'chinese',
  mathematics: 'math',
  math: 'math',
  english: 'english',
  ethics_law: 'ethics',
  politics: 'ethics',
  pe_health: 'sports',
  physical_education: 'sports',
  art: 'art',
  personal_social: 'social',
  social: 'social',
  history: 'social',
  geography: 'social',
  science: 'science',
  physics: 'science',
  chemistry: 'science',
  biology: 'science',
  information_technology: 'science',
  computing: 'science',
}

export const TOPIC_ASSETS: Readonly<Record<string, TopicKey>> = {
  integer: 'integer',
  decimal: 'decimal',
  fraction: 'fraction',
  percent: 'percent',
  ratio: 'ratio',
  geometry: 'geometry',
  measurement: 'measurement',
  probability: 'probability',
}

export interface AtlasSubjectRow {
  subject: string
  displayName: string
  totalCount: number
  masteredCount: number
  learningCount?: number
}

export interface AtlasTopicRow {
  id: string
  subject: string
  domain: string
  displayName: string
  masteryLevel: string
  /** Optional stable topic key from real taxonomy metadata. */
  topicKey?: string | null
}

export interface AtlasQuestionRow {
  id: string
  difficulty: number
}

export interface AtlasTopicDetail {
  id: string
  subject: string
  domain: string | null
  displayName: string
  topicKey?: string | null
  description?: string | null
}

/** Real taxonomy subject key first; display name is only a last-resort fallback. */
export function subjectAsset(subject: string, displayName: string): AssetKey {
  const key = SUBJECT_ASSETS[subject.trim().toLowerCase()]
  if (key) return `subject-${key}`
  return subjectAssetFromName(displayName)
}

function subjectAssetFromName(label: string): AssetKey {
  if (/语文|chinese/i.test(label)) return 'subject-chinese'
  if (/英语|english/i.test(label)) return 'subject-english'
  if (/数学|math/i.test(label)) return 'subject-math'
  if (/道法|道德|法治|ethics/i.test(label)) return 'subject-ethics'
  if (/体育|sport/i.test(label)) return 'subject-sports'
  if (/美术|艺术|art/i.test(label)) return 'subject-art'
  if (/社会|历史|地理|social/i.test(label)) return 'subject-social'
  if (/科技|科学|信息|science/i.test(label)) return 'subject-science'
  return 'subject-math'
}

export function topicAsset(row: Pick<AtlasTopicRow, 'topicKey' | 'displayName'>): AssetKey {
  const key = resolveTopicKey(row)
  return `topic-${key}`
}

/** Map a real topic key/name onto a V4 semantic prop without inventing data. */
export function resolveTopicKey(row: { topicKey?: string | null; displayName: string }): TopicKey {
  const key = row.topicKey ? TOPIC_ASSETS[row.topicKey.trim().toLowerCase()] : undefined
  if (key) return key
  return topicAssetFromName(row.displayName)
}

function topicAssetFromName(label: string): TopicKey {
  if (/分数|fraction/i.test(label)) return 'fraction'
  if (/百分|percent/i.test(label)) return 'percent'
  if (/小数|decimal/i.test(label)) return 'decimal'
  if (/比例|比与比|ratio|proportion/i.test(label)) return 'ratio'
  if (/概率|统计|probability/i.test(label)) return 'probability'
  if (/测量|单位|measurement/i.test(label)) return 'measurement'
  if (/几何|形状|空间|变换|geometry/i.test(label)) return 'geometry'
  if (/整数|乘除|位值|数与代数|数的表示|integer/i.test(label)) return 'integer'
  return 'generic'
}

function isUnlocked(masteryLevel: string): boolean {
  return masteryLevel !== 'locked'
}

function progressOf(rows: readonly { masteryLevel: string }[]): { done: number; total: number } {
  return {
    done: rows.filter((row) => row.masteryLevel === 'mastered').length,
    total: rows.length,
  }
}

/** Layer A — exactly the real top-level subjects, never flattened descendants. */
export function buildSubjectSnapshot(
  rows: readonly AtlasSubjectRow[],
  t: (key: string, params?: Record<string, unknown>) => string,
): LearningSnapshot {
  const nodes: LearningNode[] = rows.map((row) => ({
    id: `subject:${row.subject}`,
    label: row.displayName,
    detail: t('knowledgeUniverse.subjectDetail', {
      mastered: row.masteredCount,
      total: row.totalCount,
    }),
    asset: subjectAsset(row.subject, row.displayName),
    locked: row.totalCount === 0,
    completed: row.totalCount > 0 && row.masteredCount === row.totalCount,
  }))
  const progress = progressOf(
    rows.map((row) => ({
      masteryLevel:
        row.totalCount > 0 && row.masteredCount === row.totalCount
          ? 'mastered'
          : row.learningCount ? 'learning' : 'available',
    })),
  )
  return {
    key: 'universe:A',
    level: 'A',
    title: t('knowledgeUniverse.title'),
    nodes,
    progress: { ...progress, label: t('knowledgeUniverse.subjectProgress') },
  }
}

/** Layer B — one real topic level of one real subject, with only visible edges. */
export function buildTopicSnapshot(
  subject: string,
  subjectName: string,
  rows: readonly AtlasTopicRow[],
  t: (key: string, params?: Record<string, unknown>) => string,
  selectedId?: string,
): LearningSnapshot {
  const nodes: LearningNode[] = rows.map((row) => ({
    id: `topic:${row.id}`,
    label: row.displayName,
    detail: row.domain ? t('knowledgeUniverse.domainDetail', { domain: row.domain }) : undefined,
    asset: topicAsset(row),
    locked: !isUnlocked(row.masteryLevel),
    completed: row.masteryLevel === 'mastered',
  }))
  const progress = progressOf(rows.map((row) => ({ masteryLevel: row.masteryLevel })))
  return {
    key: `universe:B:${subject}`,
    level: 'B',
    title: subjectName,
    nodes,
    selectedId: nodes.some((node) => node.id === selectedId && !node.locked)
      ? selectedId
      : undefined,
    progress: { ...progress, label: t('knowledgeUniverse.topicProgress') },
  }
}

/**
 * Layer C — one island plus one building per distinct difficulty that actually
 * exists in the approved question bank. A single difficulty yields one building.
 */
export function buildStageSnapshot(
  topic: AtlasTopicDetail,
  questions: readonly AtlasQuestionRow[],
  t: (key: string, params?: Record<string, unknown>) => string,
): LearningSnapshot {
  const difficulties = [...new Set(questions.map((q) => q.difficulty))]
    .filter((value) => Number.isInteger(value) && value >= 1 && value <= 5)
    .sort((a, b) => a - b)
  const nodes: LearningNode[] = difficulties.map((difficulty) => ({
    id: `stage:${topic.id}:${difficulty}`,
    label: t('knowledgeUniverse.difficulty', { level: difficulty }),
    detail: t('knowledgeUniverse.questionCount', {
      count: questions.filter((q) => q.difficulty === difficulty).length,
    }),
    locked: false,
  }))
  return {
    key: `universe:C:${topic.id}`,
    level: 'C',
    title: topic.displayName,
    nodes,
    topic: resolveTopicKey(topic),
    selectedId: nodes[0]?.id,
    canChallenge: nodes.length > 0,
    challengeLabel: t('knowledgeUniverse.startChallenge'),
  }
}

/** Host-side gate: the visual component's gate is advisory only. */
export function canActivate(
  snapshot: LearningSnapshot,
  id: string,
  layerId: string,
): boolean {
  const node = snapshot.nodes.find((item) => item.id === id)
  if (!node || node.locked) return false
  return id.startsWith(`${layerId}:`)
}

export function canChallengeStage(snapshot: LearningSnapshot, id: string): boolean {
  if (snapshot.level !== 'C' || !snapshot.canChallenge) return false
  return canActivate(snapshot, id, 'stage')
}
