import type { ArtworkKey, AtlasNode, AtlasSnapshot, SubjectKey, TopicKey } from './types'

export const MASTERED = 'mastered'
export const LOCKED = 'locked'
export const REVIEW = 'review'

/** Real taxonomy subject key → artwork. Stable keys win; display names are only a fallback. */
const SUBJECT_KEYS: Readonly<Record<string, SubjectKey>> = {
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

const SUBJECT_NAME_KEYS: Readonly<Record<string, SubjectKey>> = {
  chinese: 'chinese',
  english: 'english',
  math: 'math',
  ethics: 'ethics',
  sports: 'sports',
  art: 'art',
  social: 'social',
  science: 'science',
}

const SUBJECT_PATTERNS: readonly (readonly [RegExp, SubjectKey])[] = [
  [/语文|chinese/i, 'chinese'],
  [/英语|english/i, 'english'],
  [/数学|math/i, 'math'],
  [/道法|道德|法治|ethics/i, 'ethics'],
  [/体育|sport|pe_health/i, 'sports'],
  [/美术|艺术|art/i, 'art'],
  [/社会|历史|地理|social/i, 'social'],
  [/科技|科学|信息|science/i, 'science'],
]

const TOPIC_PATTERNS: readonly (readonly [RegExp, TopicKey])[] = [
  // 百分 is tested before 分数: the real name "百分数" contains the substring "分数".
  [/百分|percent/i, 'percent'],
  [/分数|fraction/i, 'fraction'],
  [/小数|decimal/i, 'decimal'],
  [/比例|比与比|ratio|proportion/i, 'ratio'],
  [/概率|统计|probability/i, 'probability'],
  [/测量|单位|measurement/i, 'measurement'],
  [/几何|形状|空间|变换|geometry/i, 'geometry'],
  // Real topic names write the operation out ("乘法和除法", "加法和减法").
  [/整数|加减|乘除|加法|减法|乘法|除法|位值|数与代数|数的表示|运算|integer|arithmetic/i, 'integer'],
  [/阅读|古诗|识字|写作|reading/i, 'reading'],
  [/词汇|语法|口语|vocabulary|grammar/i, 'language'],
  [/实验|物理|化学|experiment/i, 'experiment'],
  [/音乐|节奏|music/i, 'music'],
  [/地图|地理|map/i, 'map'],
]

function match<T>(patterns: readonly (readonly [RegExp, T])[], text: string): T | undefined {
  return patterns.find(([pattern]) => pattern.test(text))?.[1]
}

export interface AtlasSubjectRow {
  /** Real taxonomy subject key. */
  subject: string
  displayName: string
  totalCount: number
  masteredCount: number
}

export interface AtlasTopicRow {
  /** Real topic ID, already a string. */
  id: string
  displayName: string
  /** Real taxonomy domain, or null when the topic has no domain. */
  domain: string | null
  masteryLevel: string
  topicKey: string | null
}

export interface AtlasQuestionRow {
  id: string
  difficulty: number
}

export type Translate = (key: string, params?: Record<string, unknown>) => string

/** Stable subject key first; the localized display name is the last resort. */
export function subjectKey(subject: string, displayName: string): SubjectKey | undefined {
  const key = SUBJECT_KEYS[subject.trim().toLowerCase()] ?? SUBJECT_NAME_KEYS[subject.trim().toLowerCase()]
  if (key) return key
  return match(SUBJECT_PATTERNS, displayName)
}

/** Only the approved question-bank difficulties become stages. */
export function stageDifficulties(questions: readonly AtlasQuestionRow[]): number[] {
  return [...new Set(questions.map((question) => question.difficulty))]
    .filter((value): value is number => Number.isInteger(value) && value >= 1 && value <= 5)
    .sort((a, b) => a - b)
}

export const subjectNodeId = (subject: string): string => `subject:${subject}`
export const topicNodeId = (topicId: string): string => `topic:${topicId}`
export const stageNodeId = (topicId: string, difficulty: number): string => `stage:${topicId}:${difficulty}`

/** Layer A — exactly the real top-level subjects; descendants are never flattened in. */
export function buildSubjectSnapshot(
  rows: readonly AtlasSubjectRow[],
  t: Translate,
): AtlasSnapshot {
  const nodes: AtlasNode[] = rows.map((row) => {
    const key = subjectKey(row.subject, row.displayName)
    return {
      id: subjectNodeId(row.subject),
      label: row.displayName,
      // An unrecognised subject keeps its real label and falls back to the
      // runtime's discovery island rather than claiming another subject's art.
      ...(key ? { artwork: `subject-${key}` as ArtworkKey } : {}),
      status: row.totalCount === 0 ? 'locked' : row.masteredCount === row.totalCount ? 'complete' : 'available',
      // Real mastery ratio drawn as the chip's mini bar. The long "x/y" text
      // starves the label on a narrow chip, so it lives in aria/progress only.
      ...(row.totalCount > 0 ? { progress: row.masteredCount / row.totalCount } : {}),
    }
  })
  return {
    key: 'atlas:A',
    level: 'A',
    title: t('knowledgeAtlas.title'),
    nodes,
  }
}

/** Layer B — one real topic level of one real subject, in curriculum order. */
export function buildTopicSnapshot(
  subject: string,
  title: string,
  rows: readonly AtlasTopicRow[],
  t: Translate,
  edges?: readonly { source: string; target: string }[],
): AtlasSnapshot {
  const key = subjectKey(subject, title)
  const nodes: AtlasNode[] = rows.map((row) => ({
    id: topicNodeId(row.id),
    label: row.displayName,
    artwork: `topic-${topicArtKey(row)}` as ArtworkKey,
    status: row.masteryLevel === LOCKED ? 'locked' : row.masteryLevel === MASTERED ? 'complete' : 'available',
  }))
  return {
    key: `atlas:B:${subject}`,
    level: 'B',
    title,
    subject: key,
    nodes,
    edges,
    progress: {
      done: rows.filter((row) => row.masteryLevel === MASTERED).length,
      total: rows.length,
      label: t('knowledgeAtlas.topicProgress'),
    },
  }
}

/** Layer C — one building per difficulty that really exists in the question bank. */
export function buildStageSnapshot(
  topicId: string,
  title: string,
  subject: SubjectKey | undefined,
  topic: TopicKey | undefined,
  questions: readonly AtlasQuestionRow[],
  selectedDifficulty: number | null,
  masteryLevel: string,
  t: Translate,
): AtlasSnapshot {
  const difficulties = stageDifficulties(questions)
  const locked = masteryLevel === LOCKED
  const nodes: AtlasNode[] = difficulties.map((difficulty) => ({
    id: stageNodeId(topicId, difficulty),
    label: t('knowledgeAtlas.difficulty', { level: difficulty }),
    status: masteryLevel === MASTERED ? 'complete' : locked ? 'locked' : 'available',
  }))
  const selectedId = selectedDifficulty === null ? undefined : stageNodeId(topicId, selectedDifficulty)
  return {
    key: `atlas:C:${topicId}`,
    level: 'C',
    title,
    subject,
    topic,
    nodes,
    selectedId: nodes.some((node) => node.id === selectedId && node.status !== 'locked') ? selectedId : undefined,
    canChallenge: !locked && difficulties.length > 0,
    challengeLabel: t('knowledgeAtlas.startPractice'),
  }
}

/** Real topic metadata first; the display name is only used when it carries no key. */
export function resolveTopicKey(topicKey: string | null | undefined, displayName: string): TopicKey | undefined {
  const keyed = topicKey?.trim() ? match(TOPIC_PATTERNS, topicKey) : undefined
  return keyed ?? match(TOPIC_PATTERNS, displayName)
}

function topicArtKey(row: Pick<AtlasTopicRow, 'topicKey' | 'displayName'>): TopicKey {
  return resolveTopicKey(row.topicKey, row.displayName) ?? 'generic'
}
