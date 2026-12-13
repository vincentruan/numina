/** Clean-room presentation contract. No imports from old universe, HUD, store or router. */
export type Level = 'A' | 'B' | 'C'
export type SubjectKey = 'chinese'|'english'|'math'|'ethics'|'sports'|'art'|'social'|'science'
export type TopicKey = 'integer'|'decimal'|'fraction'|'percent'|'ratio'|'geometry'|'measurement'|'probability'|'generic'
export type AssetKey = `subject-${SubjectKey}` | `topic-${TopicKey}`
export interface LearningNode {
  id: string
  label: string
  detail?: string
  /** Must be derived from real subject/topic metadata; stage nodes may omit. */
  asset?: AssetKey
  locked?: boolean
  completed?: boolean
}
export interface LearningEdge { source: string; target: string }
export interface LearningSnapshot {
  /** Unique identity of current level + parent. Changes when navigating between layers. */
  key: string
  level: Level
  /** Host AppShell renders this title; feature never creates its own header. */
  title: string
  nodes: readonly LearningNode[]
  edges?: readonly LearningEdge[]
  /** Only real server/store state; never derive progression from visual indices. */
  selectedId?: string
  progress?: { done: number; total: number; label?: string }
  /** Current topic's semantic prop, for C only. */
  topic?: TopicKey
  /** The host alone decides whether a challenge is allowed. */
  canChallenge?: boolean
  challengeLabel?: string
}
export function validSelection(s:LearningSnapshot, id:string):boolean {
  return s.nodes.some(n=>n.id===id && !n.locked)
}
export function canLaunch(s:LearningSnapshot):boolean {
  return s.level==='C' && s.canChallenge===true && !!s.selectedId && validSelection(s,s.selectedId)
}
export function semanticAsset(level:Level,label:string):AssetKey {
  if(level==='A') {
    const pairs:[RegExp,SubjectKey][]=[
      [/语文|chinese/i,'chinese'],[/英语|english/i,'english'],[/数学|math/i,'math'],
      [/道法|道德|法治|ethics/i,'ethics'],[/体育|sport/i,'sports'],[/美术|艺术|art/i,'art'],
      [/社会|历史|地理|social/i,'social'],[/科技|科学|信息|science/i,'science'],
    ]
    for(const [re,k] of pairs)if(re.test(label))return `subject-${k}`
  }
  const pairs:[RegExp,TopicKey][]=[
    [/分数|fraction/i,'fraction'],[/百分|percent/i,'percent'],[/小数|decimal/i,'decimal'],
    [/比例|比与比|ratio|proportion/i,'ratio'],[/概率|统计|probability/i,'probability'],
    [/测量|单位|measurement/i,'measurement'],[/几何|形状|空间|变换|geometry/i,'geometry'],
    [/整数|乘除|位值|数与代数|数的表示|integer/i,'integer'],
  ]
  if(level==='B')for(const [re,k] of pairs)if(re.test(label))return `topic-${k}`
  return 'topic-generic'
}
