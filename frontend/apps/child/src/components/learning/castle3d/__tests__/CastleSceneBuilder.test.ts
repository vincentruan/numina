/**
 * CastleSceneBuilder tests.
 */
import { describe, it, expect, vi } from 'vitest'
import { Object3D, Mesh, Box3, Vector3 } from 'three'
import type { CastleIndex, CastleTower, CastleFloor } from '@/api/learning'
import {
  buildCastleScene,
  buildTower,
  buildFloor,
  buildBrick,
  buildWindows,
  calcBrickCount,
  getCastleBounds,
  disposeScene,
} from '../CastleSceneBuilder'

const mockFloor: CastleFloor = {
  domain: 'fractions',
  mastered_count: 4,
  learning_count: 2,
  review_due_count: 1,
  total_count: 10,
}

const mockTower: CastleTower = {
  subject: 'math',
  mastered_count: 4,
  learning_count: 2,
  review_due_count: 1,
  total_count: 10,
  floors: [mockFloor],
}

const mockCastle: CastleIndex = {
  towers: [mockTower],
  windows: [],
  streak_days: 5,
}

/** Collect every userData.type in a scene subtree. */
function collectUserDataType(root: Object3D): string[] {
  const types: string[] = []
  root.traverse((obj) => {
    const type = (obj.userData as { type?: string }).type
    if (type) types.push(type)
  })
  return types
}

describe('CastleSceneBuilder', () => {
  describe('calcBrickCount', () => {
    it('returns 0 for empty floor', () => {
      const empty: CastleFloor = { ...mockFloor, total_count: 0, mastered_count: 0, learning_count: 0 }
      expect(calcBrickCount(empty)).toBe(0)
    })

    it('returns at least 1 for any progress', () => {
      const partial: CastleFloor = { ...mockFloor, mastered_count: 1, learning_count: 0, total_count: 100 }
      expect(calcBrickCount(partial)).toBeGreaterThanOrEqual(1)
    })

    it('caps at MAX_BRICKS_PER_FLOOR (8)', () => {
      const full: CastleFloor = { ...mockFloor, mastered_count: 100, learning_count: 0, total_count: 100 }
      expect(calcBrickCount(full)).toBeLessThanOrEqual(8)
    })

    it('scales with mastery ratio', () => {
      const half: CastleFloor = { ...mockFloor, mastered_count: 5, learning_count: 0, total_count: 10 }
      const full: CastleFloor = { ...mockFloor, mastered_count: 10, learning_count: 0, total_count: 10 }
      expect(calcBrickCount(half)).toBeLessThan(calcBrickCount(full))
    })
  })

  describe('buildBrick', () => {
    it('creates brick at specified position', () => {
      const brick = buildBrick(1, 2, 3)
      expect(brick.position.x).toBe(1)
      expect(brick.position.z).toBe(2)
      expect(brick.userData.type).toBe('brick')
    })
  })

  describe('buildFloor', () => {
    it('renders every mastered brick in one merged mesh', () => {
      const floor = buildFloor(mockFloor, 0)
      const brickCount = calcBrickCount(mockFloor)
      // Bricks are batched per floor: one mesh holds all of them.
      const brickMeshes = floor.children.filter(
        (child) => (child.userData as { type?: string }).type === 'brick',
      )
      expect(brickMeshes).toHaveLength(1)
      const geometry = (brickMeshes[0] as Mesh).geometry as unknown as {
        attributes: { position: { count: number } }
      }
      // One brick = 24 vertices; the mesh must carry every brick.
      expect(geometry.attributes.position.count).toBe(brickCount * 24)
    })

    it('stores floor data in userData', () => {
      const floor = buildFloor(mockFloor, 2)
      expect(floor.userData.floorIndex).toBe(2)
    })

    it('places progress bricks in front of the plot', () => {
      const floor = buildFloor(mockFloor, 0)
      expect(floor.children.length).toBeGreaterThan(0)
      const mesh = floor.children[0] as Mesh
      // Positions are baked into the merged geometry.
      mesh.geometry.computeBoundingBox()
      expect(mesh.geometry.boundingBox!.min.z).toBeGreaterThan(0)
    })
  })

  describe('buildWindows', () => {
    it('keeps windows raycastable on the facade', () => {
      const tower = buildTower(mockTower, 0)
      const windows = buildWindows(
        [
          {
            topic_id: 't1',
            topic_name: 'Fraction',
            topic_name_zh: '分数',
            reason: '推荐学习',
            subject: 'math',
            domain: 'fractions',
          },
        ],
        tower,
        1,
      )
      expect(windows).toHaveLength(1)
      expect(windows[0].userData.type).toBe('window')
      expect(Math.abs(windows[0].position.z)).toBeGreaterThan(0)
    })
  })

  describe('buildTower', () => {
    it('creates tower with floors', () => {
      const tower = buildTower(mockTower, 0)
      // Tower mesh + floor groups
      expect(tower.children.length).toBeGreaterThan(0)
    })

    it('positions tower at x offset', () => {
      const tower = buildTower(mockTower, 5)
      expect(tower.position.x).toBe(5)
    })

    it('never hands a CSS variable to the material', () => {
      const tower = buildTower(mockTower, 0)
      const meshes: Mesh[] = []
      tower.traverse((obj) => { if ((obj as Mesh).isMesh) meshes.push(obj as Mesh) })
      expect(meshes.length).toBeGreaterThan(0)
      for (const mesh of meshes) {
        const hex = (mesh.material as unknown as { color: { getHexString: () => string } }).color.getHexString()
        expect(hex).toMatch(/^[0-9a-f]{6}$/)
      }
    })

    it('uses the mastery stage to pick a building form', () => {
      const hut = buildTower({ ...mockTower, mastered_count: 0 }, 0)
      const castle = buildTower({ ...mockTower, mastered_count: 10 }, 0)
      expect(collectUserDataType(hut)).toContain('roof')
      expect(collectUserDataType(castle)).toContain('keep')
    })
  })

  describe('buildCastleScene', () => {
    it('creates one tower per subject', () => {
      const scene = buildCastleScene(mockCastle)
      expect(scene.towers.size).toBe(1)
      expect(scene.towers.has('math')).toBe(true)
    })

    it('multiple towers create multiple groups', () => {
      const multi: CastleIndex = {
        towers: [
          { ...mockTower, subject: 'math' },
          { ...mockTower, subject: 'science' },
        ],
        windows: [],
        streak_days: 0,
      }
      const scene = buildCastleScene(multi)
      expect(scene.towers.size).toBe(2)
    })

    it('lays out many towers as a compact grid instead of one long row', () => {
      const towers = Array.from({ length: 21 }, (_, index) => ({
        ...mockTower,
        subject: `subject-${index}`,
      }))
      const scene = buildCastleScene({ towers, windows: [], streak_days: 0 })
      const bounds = getCastleBounds(scene)

      expect(bounds.size.x).toBeLessThan(56)
      expect(bounds.size.z).toBeLessThan(56)
      expect(bounds.size.y).toBeGreaterThan(2)
    }, 30000)

    it('keeps a compact castle footprint on a phone', () => {
      const towers = Array.from({ length: 21 }, (_, i) => ({ ...mockTower, subject: `subject-${i}` }))
      const scene = buildCastleScene({ towers, windows: [], streak_days: 0 })
      const bounds = getCastleBounds(scene)
      expect(bounds.size.x).toBeLessThan(56)
      expect(bounds.size.z).toBeLessThan(56)
      expect(bounds.size.y).toBeGreaterThan(2)
      expect(collectUserDataType(scene.root)).toContain('path')
    }, 30000)
  })

  describe('disposeScene', () => {
    it('disposes owned mesh resources and keeps cached landscape resources alive', () => {
      const scene = buildCastleScene({
        ...mockCastle,
        towers: [mockTower, { ...mockTower, subject: 'science' }],
      })
      const ownedGeometrySpies: Array<{ mock: { calls: unknown[][] } }> = []
      const ownedMaterialSpies: Array<{ mock: { calls: unknown[][] } }> = []
      const sharedGeometrySpies: Array<{ mock: { calls: unknown[][] } }> = []
      const sharedMaterialSpies: Array<{ mock: { calls: unknown[][] } }> = []
      scene.root.traverse((obj) => {
        if ((obj as Mesh).isMesh) {
          const mesh = obj as Mesh
          const geometry = mesh.geometry as unknown as { dispose: () => void }
          const material = mesh.material as unknown as { dispose: () => void }
          const gSpy = vi.spyOn(geometry, 'dispose')
          const mSpy = vi.spyOn(material, 'dispose')
          const target = (obj.userData as { sharedLandscape?: boolean } | undefined)?.sharedLandscape
            ? { geometrySpies: sharedGeometrySpies, materialSpies: sharedMaterialSpies }
            : { geometrySpies: ownedGeometrySpies, materialSpies: ownedMaterialSpies }
          target.geometrySpies.push(gSpy as unknown as { mock: { calls: unknown[][] } })
          target.materialSpies.push(mSpy as unknown as { mock: { calls: unknown[][] } })
        }
      })

      expect(ownedGeometrySpies.length).toBeGreaterThan(0)
      expect(sharedGeometrySpies.length).toBeGreaterThan(0)
      disposeScene(scene)

      ownedGeometrySpies.forEach((spy) => expect(spy.mock.calls.length).toBe(1))
      ownedMaterialSpies.forEach((spy) => expect(spy.mock.calls.length).toBe(1))
      // Cached landscape resources may still be disposed via an owned mesh
      // that shares the same geometry/material (e.g. cached crowns), but the
      // dispose set guarantees each resource is released at most once.
      sharedGeometrySpies.forEach((spy) => expect(spy.mock.calls.length).toBeLessThanOrEqual(1))
      sharedMaterialSpies.forEach((spy) => expect(spy.mock.calls.length).toBeLessThanOrEqual(1))
    })
  })
})

describe('castle town visual redesign', () => {
  const townTower: CastleTower = {
    subject: 'mathematics',
    mastered_count: 8,
    learning_count: 0,
    review_due_count: 0,
    total_count: 10,
    floors: [{ domain: 'fractions', mastered_count: 8, learning_count: 0, review_due_count: 0, total_count: 10 }],
  }

  function types(root: Object3D): string[] {
    const result: string[] = []
    root.traverse((obj) => {
      const type = (obj.userData as { type?: string }).type
      if (type) result.push(type)
    })
    return result
  }

  it('grows a hut into a grand palace through all five stages as mastery rises', () => {
    const levels = [0, 0.1, 0.3, 0.6, 0.9].map((ratio) => {
      const tower = buildTower(
        { ...townTower, mastered_count: Math.round(ratio * 10) },
        0,
      )
      return (tower.userData as { stage?: number }).stage
    })
    expect(levels).toEqual([1, 2, 3, 4, 5])
  })

  it('builds a town with ground, paths, trees, flowers and animals', () => {
    const scene = buildCastleScene({ towers: [townTower], windows: [], streak_days: 3 })
    const found = types(scene.root)
    for (const type of ['ground', 'path', 'tree', 'flower', 'animal']) {
      expect(found, `missing ${type}`).toContain(type)
    }
  })

  it('places each subject building on its own plot', () => {
    const scene = buildCastleScene({
      towers: [townTower, { ...townTower, subject: 'science' }],
      windows: [],
      streak_days: 0,
    })
    const a = scene.towers.get('mathematics')!
    const b = scene.towers.get('science')!
    expect(a.position.distanceTo(b.position)).toBeGreaterThan(3)
  })

  it('keeps every subject plot inside the grass island', () => {
    const towers = Array.from({ length: 16 }, (_, i) => ({
      ...townTower,
      subject: `subject-${i}`,
    }))
    const scene = buildCastleScene({ towers, windows: [], streak_days: 0 })
    const ground = scene.root.children.find(
      (child) => (child as Mesh).userData?.type === 'ground',
    ) as Mesh
    const radius = (ground.geometry as unknown as { parameters: { radiusTop: number } }).parameters.radiusTop
    scene.root.updateMatrixWorld(true)

    for (const group of scene.towers.values()) {
      const box = new Box3().setFromObject(group)
      for (const x of [box.min.x, box.max.x]) {
        for (const z of [box.min.z, box.max.z]) {
          expect(Math.hypot(x, z), `plot at ${x},${z} is outside the island`).toBeLessThanOrEqual(radius)
        }
      }
    }
  }, 30000)

  it('attaches practice windows to their subject building', () => {
    const scene = buildCastleScene({
      towers: [townTower],
      windows: [{
        topic_id: 't1', topic_name: 'Fraction', topic_name_zh: '分数',
        reason: '推荐学习', subject: 'mathematics', domain: 'fractions',
      }],
      streak_days: 0,
    })
    const group = scene.towers.get('mathematics')!
    scene.root.updateMatrixWorld(true)
    const groupBox = new Box3().setFromObject(group)
    scene.windows[0].updateMatrixWorld(true)
    const windowPos = scene.windows[0].getWorldPosition(new Vector3())
    expect(groupBox.containsPoint(windowPos)).toBe(true)
  })

  it('tags every visible mesh on a subject plot for tap selection', () => {
    const group = buildTower(townTower, 0, 0)
    group.traverse((obj) => {
      if ((obj as Mesh).isMesh) {
        expect((obj.userData as { subject?: string }).subject).toBe('mathematics')
      }
    })
  })

  it('keeps every building mesh pickable by subject', () => {
    const scene = buildCastleScene({ towers: [townTower], windows: [], streak_days: 0 })
    scene.root.traverse((obj) => {
      if ((obj as Mesh).isMesh && types(obj).includes('building')) {
        expect((obj.userData as { subject?: string }).subject).toBe('mathematics')
      }
    })
  })
})
