import { Box3, Mesh, PerspectiveCamera, Vector3, type Object3D } from 'three'

export interface UniverseFramingSafeArea {
  /** px reserved at the top for the HUD bar / breadcrumb */
  top: number
  /** px reserved at the bottom for the primary action button and the tabbar */
  bottom: number
  /** px of side air so label pills never touch the canvas edge */
  side: number
}

export interface UniverseFramingInput {
  targets: Object3D[]
  camera: PerspectiveCamera
  /** orbit centre the camera looks at */
  target: Vector3
  /** polar angle measured from +Y, matching CameraController */
  phi: number
  width: number
  height: number
  safe: UniverseFramingSafeArea
  minRadius: number
  /** radius from a whole-scene extent fit, used only when no target box is available */
  fallbackRadius: number
}

const CORNERS = 8

interface ScreenBox {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

function screenBounds(
  box: Box3,
  camera: PerspectiveCamera,
  width: number,
  height: number,
): ScreenBox | null {
  const corner = new Vector3()
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (let index = 0; index < CORNERS; index += 1) {
    corner.set(
      index & 1 ? box.max.x : box.min.x,
      index & 2 ? box.max.y : box.min.y,
      index & 4 ? box.max.z : box.min.z,
    ).project(camera)
    if (!Number.isFinite(corner.x) || !Number.isFinite(corner.y)) return null
    const x = (corner.x * 0.5 + 0.5) * width
    const y = (-corner.y * 0.5 + 0.5) * height
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  return { minX, maxX, minY, maxY }
}

/** Centre of the pick targets' own union box.
 *
 * The scene bounds also contain the starfield, decorative clouds and a background
 * planet, so aiming the camera at the scene centre left the worlds riding high with a
 * dead band underneath. Aiming at what the child is meant to see keeps the composition
 * optically centred instead.
 */
function framingBox(target: Object3D): Box3 {
  const box = new Box3()
  target.updateWorldMatrix(true, true)
  target.traverse((obj) => {
    if (obj.userData.type === 'spriteArt') return
    const mesh = obj as Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
    const local = mesh.geometry.boundingBox
    if (!local || local.isEmpty()) return
    const childBox = local.clone().applyMatrix4(mesh.matrixWorld)
    if (box.isEmpty()) box.copy(childBox)
    else box.union(childBox)
  })
  return box
}

export function resolveFocusCenter(
  targets: Object3D[],
  fallback: Vector3,
): Vector3 {
  const boxes = targets
    .map(framingBox)
    .filter((box) => !box.isEmpty())
  if (boxes.length === 0) return fallback.clone()
  const union = new Box3()
  for (const box of boxes) union.union(box)
  return union.getCenter(new Vector3())
}

/**
 * Smallest orbit radius at which every target's projected silhouette stays inside the
 * chrome-free part of the canvas.
 *
 * A world-axis-aligned extent fit assumes an orthographic camera: it treats every world
 * as equally far away. Under perspective the near row projects far larger than the far
 * row, so an extent fit still crops the closest worlds. This measures the real projected
 * silhouette at candidate radii and bisects for the tightest radius that fits, which is
 * what keeps worlds and their labels on screen without leaving a dead band around them.
 */
export function fitRadiusToTargets(input: UniverseFramingInput): number {
  const { targets, camera, target, phi, width, height, safe, minRadius, fallbackRadius } = input
  if (targets.length === 0) return Math.max(minRadius, fallbackRadius)

  const boxes = targets
    .map(framingBox)
    .filter((box) => !box.isEmpty())
  if (boxes.length === 0) return Math.max(minRadius, fallbackRadius)

  const usableWidth = Math.max(1, width - safe.side * 2)
  const usableHeight = Math.max(1, height - safe.top - safe.bottom)
  const probe = new PerspectiveCamera(camera.fov, camera.aspect, camera.near, camera.far)
  const direction = new Vector3(0, Math.cos(phi), Math.sin(phi))

  const place = (radius: number): void => {
    probe.position.copy(target).addScaledVector(direction, radius)
    probe.lookAt(target)
    probe.updateMatrixWorld(true)
    probe.updateProjectionMatrix()
  }

  /** Worst overflow as a ratio of the usable box: <= 1 means everything fits. */
  const worstRatio = (radius: number): number => {
    place(radius)
    let worst = 0
    for (const box of boxes) {
      const bounds = screenBounds(box, probe, width, height)
      if (!bounds) return Infinity
      const spanX = bounds.maxX - bounds.minX
      const spanY = bounds.maxY - bounds.minY
      // Off-centre targets must fit inside the asymmetric safe area, not just be narrower
      // than it, so measure the actual margins in pixels.
      const overflowX = Math.max(safe.side - bounds.minX, bounds.maxX - (width - safe.side), 0)
      const overflowY = Math.max(safe.top - bounds.minY, bounds.maxY - (height - safe.bottom), 0)
      worst = Math.max(
        worst,
        spanX / usableWidth,
        spanY / usableHeight,
        1 + overflowX / usableWidth,
        1 + overflowY / usableHeight,
      )
    }
    return worst
  }

  // Grow from the tightest plausible radius until everything fits, then bisect down to the
  // smallest fitting radius. Growing multiplicatively and keeping the last value (the
  // previous approach) overshot by a compounding factor and left a dead band.
  const union = new Box3()
  for (const box of boxes) union.union(box)
  const unionSize = union.getSize(new Vector3())
  const vFov = (camera.fov * Math.PI) / 180
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * Math.max(0.01, camera.aspect))
  const startRadius = Math.max(
    minRadius,
    1,
    (0.5 * Math.max(
      unionSize.x / Math.tan(hFov / 2),
      unionSize.y / Math.tan(vFov / 2),
    )),
  )

  let low = startRadius
  let high = startRadius
  let ratio = worstRatio(high)
  for (let guard = 0; ratio > 1 && guard < 12; guard += 1) {
    low = high
    high *= Math.min(4, Math.max(1.08, ratio))
    ratio = worstRatio(high)
  }
  if (ratio > 1) return Math.max(minRadius, high) // cannot fit; do not loop forever

  // Bisect between the last failing radius and the first fitting one.
  for (let guard = 0; guard < 24; guard += 1) {
    const mid = (low + high) / 2
    if (worstRatio(mid) <= 1) high = mid
    else low = mid
    if (high - low < 0.01) break
  }
  return Math.max(minRadius, high * 1.01)
}
