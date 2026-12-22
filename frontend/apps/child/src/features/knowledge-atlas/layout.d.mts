import type { AtlasSnapshot } from './types'

export interface Camera { x: number; y: number; scale: number }
export interface AtlasLayoutSlot {
  index: number; x: number; y: number; w: number; h: number
  artH: number; labelH: number; depth: number; hero?: boolean
}
export interface AtlasLayout {
  level: 'A' | 'B' | 'C' | 'D'
  w: number; h: number
  safe: { x: number; y: number; w: number; h: number }
  page: number; pages: number; start: number; count: number; capacity: number
  slots: AtlasLayoutSlot[]
  world?: { x: number; y: number; w: number; h: number }
  compact: boolean
  /** Screen-pixel band at the top the pan/zoom world must stay clear of. */
  inset: number
}
export interface AtlasEdge { source: string; target: string }
export interface StageAnchor { x: number; y: number; kind: string }

export const MIN_SCALE: number
export const MAX_SCALE: number
export function clampScale(value: number): number
export function zoomAt(camera: Camera, factor: number, cx: number, cy: number): Camera
export function atlasLayout(
  level: 'A' | 'B' | 'C' | 'D',
  width: number,
  height: number,
  total: number,
  requestedPage?: number,
  progress?: boolean,
): AtlasLayout
export function stageAnchors(count: number): StageAnchor[]
export function visibleEdges(edges: readonly AtlasEdge[] | undefined, ids: readonly string[]): AtlasEdge[]
export function canActivate(snapshot: AtlasSnapshot, id: string): boolean
export function canLaunch(snapshot: AtlasSnapshot, ids: readonly string[]): boolean
