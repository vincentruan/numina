/** Shared projection and collision rules for screen-space 3D labels. */
import type { PerspectiveCamera, Vector3 } from 'three'

export interface SceneLabelInput<T> {
  id: string
  worldPosition: Vector3
  width: number
  height: number
  priority: number
  data?: T
}

export interface SceneProjectedLabel<T> extends SceneLabelInput<T> {
  x: number
  y: number
  visible: boolean
}

const COLLISION_GAP = 4

/** Project world anchors into viewport pixels, preserving caller metadata. */
export function projectSceneLabels<T>(
  items: SceneLabelInput<T>[],
  camera: PerspectiveCamera,
  viewport: { width: number; height: number },
): SceneProjectedLabel<T>[] {
  return items.map((item) => {
    const projected = item.worldPosition.clone().project(camera)
    return {
      ...item,
      x: (projected.x * 0.5 + 0.5) * viewport.width,
      y: (-projected.y * 0.5 + 0.5) * viewport.height,
      visible: projected.z >= -1 && projected.z <= 1,
    }
  })
}

/** Keep fitting labels in priority order, rejecting pills that overlap by >4px. */
export function resolveSceneLabelVisibility<T>(
  labels: SceneProjectedLabel<T>[],
  viewport: { width: number; height: number },
  maxVisible: number,
): Set<string> {
  const visible = new Set<string>()
  const placed: SceneProjectedLabel<T>[] = []
  const sorted = [...labels].sort((a, b) => a.priority - b.priority)

  for (const label of sorted) {
    if (visible.size >= maxVisible) break
    if (!label.visible) continue
    const halfWidth = label.width / 2
    const top = label.y - label.height
    if (
      label.x - halfWidth < 0 ||
      label.x + halfWidth > viewport.width ||
      top < 0 ||
      label.y > viewport.height
    ) {
      continue
    }
    const collides = placed.some((other) =>
      Math.abs(label.x - other.x) < (label.width + other.width) / 2 + COLLISION_GAP &&
      Math.abs((label.y - label.height / 2) - (other.y - other.height / 2)) <
        (label.height + other.height) / 2 + COLLISION_GAP,
    )
    if (collides) continue
    visible.add(label.id)
    placed.push(label)
  }

  return visible
}
