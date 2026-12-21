/** Host business contract; no dependency on a particular API or Pinia store. */
export type Level = 'A' | 'B' | 'C' | 'D'
export type SubjectKey = 'chinese'|'english'|'math'|'ethics'|'sports'|'art'|'social'|'science'
export type TopicKey = 'integer'|'decimal'|'fraction'|'percent'|'ratio'|'geometry'|'measurement'|'probability'|'reading'|'language'|'experiment'|'music'|'map'|'generic'
export type ArtworkKey = `subject-${SubjectKey}` | `topic-${TopicKey}`
export interface AtlasNode {
  id: string
  label: string
  /** Optional real detail such as Lv.5, never a generated score. */
  detail?: string
  artwork?: ArtworkKey
  status?: 'available'|'complete'|'locked'
  /** Real normalized progress 0..1, omit if unavailable. */
  progress?: number
}
export interface AtlasSnapshot {
  /** Identity of current level/parent; stable across progress updates. */
  key: string
  level: Level
  /** Parent AppShell is responsible for rendering this title. */
  title: string
  nodes: readonly AtlasNode[]
  edges?: readonly {source:string;target:string}[]
  selectedId?: string
  subject?: SubjectKey
  topic?: TopicKey
  /** Real taxonomy domain of the current parent; raw so the route round-trips. */
  domain?: string
  /** Use only real learning data. */
  progress?: {done:number; total:number; label?:string}
  /** Host decides real challenge eligibility; component checks again. */
  canChallenge?: boolean
  challengeLabel?: string
  loading?: boolean
  error?: string
  /** Localised UI strings. Omit to keep the built-in zh-CN defaults (the offline demo does). */
  labels?: AtlasLabels
}
export interface AtlasLabels {
  loading: string
  empty: string
  retry: string
  locked: string
  complete: string
  selected: string
  progress: string
  progressLabel: string
  challenge: string
  previous: string
  next: string
  pages: string
  pageAnnouncement: (page: number, pages: number) => string
  nodeList: string
}
export interface AtlasHandlers {
  activate: (id:string)=>void
  challenge: (id:string)=>void
  retry?: ()=>void
  /** Reports a zoom gesture or level descent (A=0, B=1, C/D=2). */
  onZoom?: (level:0|1|2)=>void
  /** Reports a completed pan drag. */
  onInteract?: ()=>void
  /** Requests ascending one level from a pinch-out below level A; the host owns the route. */
  ascend?: ()=>void
}
export interface AtlasController {
  update(snapshot:AtlasSnapshot):void
  destroy():void
  /** Zoom the A/B/C world canvas around the viewport centre. */
  zoomBy(factor:number):void
  /** Return the camera to its identity transform. */
  resetCamera():void
}
