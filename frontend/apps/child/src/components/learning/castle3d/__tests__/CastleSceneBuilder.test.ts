/**
 * CastleSceneBuilder tests.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it, expect, vi } from 'vitest'
import { Object3D, Mesh, Vector3 } from 'three'
import type { CastleIndex, CastleTower, CastleFloor } from '@/api/learning'
import {
  buildCastleScene,
  buildTower,
  buildFloor,
  buildBrick,
  buildWindows,
  calcBrickCount,
  getTowerCenter,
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
    it('creates floor with correct brick count', () => {
      const floor = buildFloor(mockFloor, 0)
      const brickCount = calcBrickCount(mockFloor)
      expect(floor.children.length).toBe(brickCount)
    })

    it('stores floor data in userData', () => {
      const floor = buildFloor(mockFloor, 2)
      expect(floor.userData.floorIndex).toBe(2)
    })

    it('places progress bricks on the tower facade', () => {
      const floor = buildFloor(mockFloor, 0)
      expect(floor.children.length).toBeGreaterThan(0)
      for (const brick of floor.children as Mesh[]) {
        expect(brick.position.z).toBeGreaterThan(0)
      }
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
      // CONTINENT_THEMES colors are `var(--color-brand-*)`. three.js cannot
      // parse those and silently renders black, so the builder must resolve
      // them first. A raw `var(...)` in the material color means a black tower.
      const tower = buildTower(mockTower, 0)
      const body = tower.children.find(
        (c) => (c.userData as { type?: string }).type === 'tower',
      ) as { material?: { color?: { getHexString: () => string } } }

      expect(body).toBeTruthy()
      const hex = body.material?.color?.getHexString()
      expect(hex).toMatch(/^[0-9a-f]{6}$/)
      expect(hex).not.toBe('000000')
    })

    it('renders a castellated tower shell instead of a cylinder', () => {
      const tower = buildTower(mockTower, 0)
      const types = collectUserDataType(tower)
      expect(types).toContain('tower-shell')
      expect(types.filter((t) => t === 'battlement').length).toBeGreaterThanOrEqual(4)
      expect(types).toContain('tower-door')
      expect(types).toContain('banner')
    })
  })

  describe('buildCastleScene', () => {
    it('creates one tower per subject', () => {
      const scene = buildCastleScene(mockCastle)
      expect(scene.towers.size).toBe(1)
      expect(scene.towers.has('math')).toBe(true)
    })

    it('root group contains all towers', () => {
      const scene = buildCastleScene(mockCastle)
      expect(scene.root.children.length).toBe(1)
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

      expect(bounds.size.x).toBeLessThan(30)
      expect(bounds.size.z).toBeLessThan(30)
      expect(bounds.size.y).toBeGreaterThan(2)
    })

    it('keeps a compact castle footprint on a phone', () => {
      const towers = Array.from({ length: 21 }, (_, i) => ({ ...mockTower, subject: `subject-${i}` }))
      const scene = buildCastleScene({ towers, windows: [], streak_days: 0 })
      const bounds = getCastleBounds(scene)
      expect(bounds.size.x).toBeLessThan(30)
      expect(bounds.size.z).toBeLessThan(30)
      expect(bounds.size.y).toBeGreaterThan(2)
      expect(collectUserDataType(scene.root)).toContain('castle-gate')
    })
  })

  describe('review regressions', () => {
    it('centres the gatehouse between the leftmost and rightmost towers', () => {
      const towers = Array.from({ length: 21 }, (_, i) => ({
        ...mockTower,
        subject: `subject-${i}`,
      }))
      const scene = buildCastleScene({ towers, windows: [], streak_days: 0 })

      const towerXs = Array.from(scene.towers.values()).map((g) => g.position.x)
      const expectedMidX = (Math.min(...towerXs) + Math.max(...towerXs)) / 2
      const expectedMidZ =
        (Math.min(...Array.from(scene.towers.values()).map((g) => g.position.z)) +
          Math.max(...Array.from(scene.towers.values()).map((g) => g.position.z))) /
        2

      scene.root.updateMatrixWorld(true)
      const gateMeshes: Mesh[] = []
      scene.root.traverse((obj) => {
        if ((obj.userData as { type?: string }).type === 'castle-gate' && (obj as Mesh).isMesh) {
          gateMeshes.push(obj as Mesh)
        }
      })
      expect(gateMeshes.length).toBeGreaterThan(0)

      // The front-wall piers straddle the doorway at the midpoint. Their
      // average world x is the gatehouse centre; it must match the tower grid.
      const piers = gateMeshes.filter((m) => {
        const size = new Vector3()
        m.geometry.computeBoundingBox()
        m.geometry.boundingBox!.getSize(size)
        return size.x < 0.5 && size.y > 1
      })
      expect(piers.length).toBe(2)
      const worldXs = piers.map((m) => m.getWorldPosition(new Vector3()).x)
      const gateMidX = (worldXs[0] + worldXs[1]) / 2
      expect(gateMidX).toBeCloseTo(expectedMidX, 5)

      // The front wall must sit ahead of the front row, not inside it.
      const frontWalls = gateMeshes.filter((m) => {
        const size = new Vector3()
        m.geometry.computeBoundingBox()
        m.geometry.boundingBox!.getSize(size)
        return size.x > 1 && size.y < 1
      })
      expect(frontWalls.length).toBeGreaterThan(0)
      for (const wall of frontWalls) {
        expect(wall.getWorldPosition(new Vector3()).z).toBeLessThan(expectedMidZ - 1)
      }
    })

    it('derives the tower door colour from the resolved theme colour', () => {
      const tower = buildTower(mockTower, 0)
      const door = tower.children.find(
        (c) => (c.userData as { type?: string }).type === 'tower-door',
      ) as Mesh
      expect(door).toBeTruthy()

      const body = tower.children.find(
        (c) => (c.userData as { type?: string }).type === 'tower',
      ) as Mesh
      const bodyColor = (body.material as unknown as { color: { getHex(): number } }).color.getHex()
      const doorColor = (door.material as unknown as { color: { getHex(): number } }).color.getHex()
      expect(doorColor).not.toBe(bodyColor)

      // Theme-derived dark variant: every channel is lower than the body's.
      const bodyR = (bodyColor >> 16) & 0xff
      const bodyG = (bodyColor >> 8) & 0xff
      const bodyB = bodyColor & 0xff
      const doorR = (doorColor >> 16) & 0xff
      const doorG = (doorColor >> 8) & 0xff
      const doorB = doorColor & 0xff
      expect(doorR).toBeLessThan(bodyR)
      expect(doorG).toBeLessThan(bodyG)
      expect(doorB).toBeLessThan(bodyB)
    })
  })

  describe('source constraints', () => {
    it('never builds a cylinder tower', () => {
      const builderSource = readFileSync(
        path.resolve(process.cwd(), 'src/components/learning/castle3d/CastleSceneBuilder.ts'),
        'utf-8',
      )
      expect(builderSource).not.toContain('new CylinderGeometry')
    })
  })

  describe('getTowerCenter', () => {
    it('returns tower center position', () => {
      const tower = buildTower(mockTower, 3)
      const center = getTowerCenter(tower)
      expect(center.x).toBe(3)
    })
  })

  describe('disposeScene', () => {
    it('disposes every mesh geometry and material in the subtree', () => {
      const scene = buildCastleScene({
        ...mockCastle,
        towers: [mockTower, { ...mockTower, subject: 'science' }],
      })
      const geometrySpies: Array<{ mock: { calls: unknown[][] } }> = []
      const materialSpies: Array<{ mock: { calls: unknown[][] } }> = []
      scene.root.traverse((obj) => {
        if ((obj as Mesh).isMesh) {
          const mesh = obj as Mesh
          const geometry = mesh.geometry as unknown as { dispose: () => void }
          const material = mesh.material as unknown as { dispose: () => void }
          const gSpy = vi.spyOn(geometry, 'dispose')
          const mSpy = vi.spyOn(material, 'dispose')
          geometrySpies.push(gSpy as unknown as { mock: { calls: unknown[][] } })
          materialSpies.push(mSpy as unknown as { mock: { calls: unknown[][] } })
        }
      })

      expect(geometrySpies.length).toBeGreaterThan(0)
      disposeScene(scene)

      geometrySpies.forEach((spy) => expect(spy.mock.calls.length).toBe(1))
      materialSpies.forEach((spy) => expect(spy.mock.calls.length).toBe(1))
    })
  })
})
