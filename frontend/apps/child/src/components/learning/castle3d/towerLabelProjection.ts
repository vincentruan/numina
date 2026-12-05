/** Bounded, bottom-anchored projection for castle tower pills. */
import { Box3, Vector3, type Object3D, type PerspectiveCamera } from 'three'
import { projectSceneLabels, resolveSceneLabelVisibility } from '../scene3d/projectSceneLabels'

export const TOWER_LABEL_WIDTH = 96
export const TOWER_LABEL_HEIGHT = 44
const SMALL_VIEWPORT_WIDTH = 640
const MAX_VISIBLE_SMALL = 8
const MAX_VISIBLE_LARGE = 12
/** The eight subjects explicitly called out in the reference illustration. */
export const FEATURED_LABEL_ORDER = [
  'chinese',
  'mathematics',
  'english',
  'ethics_law',
  'art',
  'pe_health',
  'personal_social',
  'information_technology',
] as const
const FEATURED_LABEL_SUBJECTS = new Set<string>(FEATURED_LABEL_ORDER)
const FEATURED_LABEL_TARGET = 8

export interface TowerLabelAnchor {
  subject: string
  /** Bottom-center world anchor — the DOM pill uses translate(-50%, -100%). */
  worldPosition: Vector3
}

/** Real world-space top anchor of a built tower, with pill clearance. */
export function towerTopAnchor(group: Object3D, subject: string): TowerLabelAnchor {
  const box = new Box3().setFromObject(group)
  // Stagger the world anchors by row so the eight subject plaques read like
  // the reference signposts instead of stacking on the central keep.
  // Plaques sit just above each roofline. Large manual lifts used to fan the
  // labels made them float far away from their buildings and cover the sky.
  // Labels sit at the roofline; extra lift used to float the plaque into the
  // sky and made the architecture underneath harder to read.
  const lift = group.position.z < -5 ? 0.22 : 0.12
  return {
    subject,
    worldPosition: new Vector3(
      group.position.x,
      box.max.y + lift,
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
      priority:
        anchor.subject === selectedSubject
          ? 0
          : FEATURED_LABEL_SUBJECTS.has(anchor.subject)
            ? 1
            : 3,
      data: { subject: anchor.subject },
    })),
    camera,
    viewport,
  )

  for (const label of projected) {
    if (label.id === selectedSubject) continue
    const distance = camera.position.distanceToSquared(label.worldPosition)
    label.priority =
      label.id === selectedSubject
        ? 0
        : FEATURED_LABEL_SUBJECTS.has(label.id)
          ? 1 + distance * 0.001
          : 3 + distance * 0.001
  }

  const smallViewport = viewport.width < SMALL_VIEWPORT_WIDTH
  const featured = projected.filter((label) => FEATURED_LABEL_SUBJECTS.has(label.id))
  if (smallViewport && featured.length === FEATURED_LABEL_TARGET) {
    // Eight 100px plaques cannot fit on one phone-width row. Fan them into
    // two staggered rows so every subject stays reachable without covering
    // the castle silhouette.
    // The compact HUD only occupies the top-left corner. Four columns across
    // two rows leave the middle of the landscape visible on a narrow screen.
    // Cap the right edge before the 56px vertical toolbar.
    const toolbarSafeRight = viewport.width - 72
    const columns = [0.16, 0.44, 0.72]
    const rows = [viewport.height * 0.42, viewport.height * 0.55, viewport.height * 0.68]
    const labelsBySubject = new Map(featured.map((label) => [label.id, label]))
    FEATURED_LABEL_ORDER.forEach((subject, index) => {
      const label = labelsBySubject.get(subject)
      if (!label) return
      const column = index % 3
      const row = Math.floor(index / 3)
      label.x = Math.min(viewport.width * columns[column], toolbarSafeRight - TOWER_LABEL_WIDTH / 2)
      label.y = rows[row] + (column === 1 ? 8 : 0)
    })
  }
  const cap = smallViewport
    ? Math.min(MAX_VISIBLE_SMALL, FEATURED_LABEL_TARGET)
    : MAX_VISIBLE_LARGE
  // On a phone the eight scored subjects own the label layer; unrelated
  // subjects must not displace them. A selected non-featured tower still wins.
  const candidates = smallViewport
    ? projected.filter(
        (label) => label.id === selectedSubject || FEATURED_LABEL_SUBJECTS.has(label.id),
      )
    : projected
  const visibleIds = resolveSceneLabelVisibility(candidates, viewport, cap)
  if (!smallViewport && featured.length > 0) {
    const featuredVisible = resolveSceneLabelVisibility(featured, viewport, FEATURED_LABEL_TARGET)
    featuredVisible.forEach((id) => visibleIds.add(id))
  }

  return projected
    .filter((label) => visibleIds.has(label.id))
    .sort((a, b) => {
      if (!smallViewport) return 0
      const aIndex = FEATURED_LABEL_ORDER.indexOf(a.id as (typeof FEATURED_LABEL_ORDER)[number])
      const bIndex = FEATURED_LABEL_ORDER.indexOf(b.id as (typeof FEATURED_LABEL_ORDER)[number])
      return (aIndex < 0 ? 99 : aIndex) - (bIndex < 0 ? 99 : bIndex)
    })
    .map((label) => {
      return {
        id: label.id,
        screenX: label.x,
        screenY: label.y,
      }
    })
}
