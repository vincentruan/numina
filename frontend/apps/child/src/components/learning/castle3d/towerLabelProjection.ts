/** Bounded, bottom-anchored projection for castle tower pills. */
import {
  Box3,
  Vector3,
  type Object3D,
  type PerspectiveCamera,
} from 'three'
import {
  projectSceneLabels,
  resolveSceneLabelVisibility,
} from '../scene3d/projectSceneLabels'

export const TOWER_LABEL_WIDTH = 120
export const TOWER_LABEL_HEIGHT = 44
const SMALL_VIEWPORT_WIDTH = 640
const MAX_VISIBLE_SMALL = 8
const MAX_VISIBLE_LARGE = 12

export interface TowerLabelAnchor {
  subject: string
  /** Bottom-center world anchor — the DOM pill uses translate(-50%, -100%). */
  worldPosition: Vector3
}

/** Real world-space top anchor of a built tower, with pill clearance. */
export function towerTopAnchor(group: Object3D, subject: string): TowerLabelAnchor {
  const box = new Box3().setFromObject(group)
  return {
    subject,
    worldPosition: new Vector3(
      group.position.x,
      box.max.y + 0.8,
      group.position.z,
    ),
  }
}

export interface ProjectedTowerLabel {
  id: string
  screenX: number
  screenY: number
}

/**
 * Project anchors whose y is the pill's bottom edge, then apply the shared
 * collision box (width x height) and viewport cap. The selected tower wins.
 */
export function projectCastleTowerLabels(
  anchors: TowerLabelAnchor[],
  camera: PerspectiveCamera,
  viewport: { width: number; height: number },
  selectedSubject: string | null,
): ProjectedTowerLabel[] {
  const projected = projectSceneLabels(
    anchors.map((anchor) => ({
      id: anchor.subject,
      worldPosition: anchor.worldPosition,
      width: TOWER_LABEL_WIDTH,
      height: TOWER_LABEL_HEIGHT,
      priority: anchor.subject === selectedSubject ? 0 : 1,
      data: { subject: anchor.subject },
    })),
    camera,
    viewport,
  )

  for (const label of projected) {
    if (label.id === selectedSubject) continue
    label.priority =
      1 + camera.position.distanceToSquared(label.worldPosition)
  }

  const visibleIds = resolveSceneLabelVisibility(
    projected,
    viewport,
    viewport.width < SMALL_VIEWPORT_WIDTH
      ? MAX_VISIBLE_SMALL
      : MAX_VISIBLE_LARGE,
  )

  return projected
    .filter((label) => visibleIds.has(label.id))
    .map((label) => ({ id: label.id, screenX: label.x, screenY: label.y }))
}
