import { describe, expect, it } from 'vitest'
import { BoxGeometry, Box3, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three'
import { fitRadiusToTargets } from '../universeFraming'

/**
 * Guards the perspective-aware framing. An extent-only fit assumes an orthographic
 * camera and treats the near and far rows as equally far away; that is what pushed
 * the closest worlds (and their labels) outside the safe area at 390×844.
 */

const VIEW_WIDTH = 390
const VIEW_HEIGHT = 798
const SAFE = { top: 148, bottom: 104, side: 18 }

function targetAt(x: number, y: number, z: number, half = 1.2): Mesh {
  const mesh = new Mesh(new BoxGeometry(half * 2, half * 2, half * 2), new MeshBasicMaterial())
  mesh.position.set(x, y, z)
  mesh.updateMatrixWorld(true)
  return mesh
}

function screenBounds(box: Box3, camera: PerspectiveCamera) {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (let index = 0; index < 8; index += 1) {
    const point = new Vector3(
      index & 1 ? box.max.x : box.min.x,
      index & 2 ? box.max.y : box.min.y,
      index & 4 ? box.max.z : box.min.z,
    ).project(camera)
    const x = (point.x * 0.5 + 0.5) * VIEW_WIDTH
    const y = (-point.y * 0.5 + 0.5) * VIEW_HEIGHT
    minX = Math.min(minX, x)
    maxX = Math.max(maxX, x)
    minY = Math.min(minY, y)
    maxY = Math.max(maxY, y)
  }
  return { minX, maxX, minY, maxY }
}

const NEAR = [2.2, 3.2, 0.9] as const
const FAR = [-2.0, -2.4, -1.4] as const

describe('fitRadiusToTargets', () => {
  it('never fits closer than the extent-only radius', () => {
    const radius = fitRadiusToTargets({
      targets: [targetAt(...NEAR), targetAt(...FAR)],
      camera: new PerspectiveCamera(62, VIEW_WIDTH / VIEW_HEIGHT, 0.1, 300),
      target: new Vector3(0, 0, 0),
      phi: Math.PI / 4.4,
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      safe: SAFE,
      minRadius: 2,
      fallbackRadius: 9,
    })
    expect(radius).toBeGreaterThanOrEqual(9)
  })

  it('keeps every projected target inside the safe area at the returned radius', () => {
    const targets = [targetAt(...NEAR), targetAt(...FAR)]
    const phi = Math.PI / 4.4
    const target = new Vector3(0, 0, 0)
    const radius = fitRadiusToTargets({
      targets,
      camera: new PerspectiveCamera(62, VIEW_WIDTH / VIEW_HEIGHT, 0.1, 300),
      target,
      phi,
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      safe: SAFE,
      minRadius: 2,
      fallbackRadius: 6,
    })

    const probe = new PerspectiveCamera(62, VIEW_WIDTH / VIEW_HEIGHT, 0.1, 300)
    probe.position.copy(target).add(new Vector3(0, Math.cos(phi), Math.sin(phi)).multiplyScalar(radius))
    probe.lookAt(target)
    probe.updateMatrixWorld(true)
    probe.updateProjectionMatrix()

    for (const item of targets) {
      const bounds = screenBounds(new Box3().setFromObject(item), probe)
      expect(bounds!.minY).toBeGreaterThanOrEqual(SAFE.top - 1)
      expect(bounds!.maxY).toBeLessThanOrEqual(VIEW_HEIGHT - SAFE.bottom + 1)
      expect(bounds!.minX).toBeGreaterThanOrEqual(SAFE.side - 1)
      expect(bounds!.maxX).toBeLessThanOrEqual(VIEW_WIDTH - SAFE.side + 1)
    }
  })

  it('ignores decorative spriteArt planes when fitting the camera', () => {
    const base = targetAt(0, 0, 0, 1)
    const withSprite = targetAt(0, 0, 0, 1)
    const sprite = new Mesh(new BoxGeometry(100, 100, 0.01), new MeshBasicMaterial())
    sprite.userData.type = 'spriteArt'
    withSprite.add(sprite)
    // Reproduce the scene graph used by fitRadiusToTargets: the framing target itself
    // is only a Group, while sprite planes are its visual children.
    const withSpriteGroup = new Group()
    withSpriteGroup.add(withSprite)
    withSpriteGroup.updateMatrixWorld(true)

    const input = {
      camera: new PerspectiveCamera(62, VIEW_WIDTH / VIEW_HEIGHT, 0.1, 300),
      target: new Vector3(0, 0, 0),
      phi: Math.PI / 3.6,
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      safe: SAFE,
      minRadius: 2,
      fallbackRadius: 5,
    }
    const withoutSpriteRadius = fitRadiusToTargets({ ...input, targets: [base] })
    const withSpriteRadius = fitRadiusToTargets({ ...input, targets: [withSpriteGroup] })
    expect(withSpriteRadius).toBe(withoutSpriteRadius)
  })

  it('never returns a radius below the profile minimum', () => {
    const radius = fitRadiusToTargets({
      targets: [targetAt(0, 0, 0, 0.1)],
      camera: new PerspectiveCamera(62, VIEW_WIDTH / VIEW_HEIGHT, 0.1, 300),
      target: new Vector3(0, 0, 0),
      phi: Math.PI / 3.6,
      width: VIEW_WIDTH,
      height: VIEW_HEIGHT,
      safe: SAFE,
      minRadius: 12.5,
      fallbackRadius: 1,
    })
    expect(radius).toBeGreaterThanOrEqual(12.5)
  })
})
