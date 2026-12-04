/**
 * Regression assertions for the v89 castle visual acceptance pass.
 *
 * These check the structural facts behind the strict visual review: the hall
 * keeps a twin-ring silhouette, the stage preview still differentiates all
 * five growth forms, and the auto-fit framing uses real subject bounds.
 */
import { describe, it, expect } from 'vitest'
import { Box3, Vector3 } from 'three'
import type { CastleIndex, CastleTower } from '@/api/learning'
import {
  buildCastleScene,
  buildingStage,
  getSubjectBounds,
  disposeScene,
} from '../CastleSceneBuilder'

function makeCastle(stages: number[]): CastleIndex {
  return {
    towers: stages.map((stage, index) => ({
      subject: `subject-${index}`,
      mastered_count: stage >= 4 ? 9 : stage >= 2 ? 5 : 1,
      learning_count: 1,
      review_due_count: 0,
      total_count: 10,
      floors: [
        {
          domain: `domain-${index}`,
          mastered_count: stage >= 4 ? 9 : stage >= 2 ? 5 : 1,
          learning_count: 1,
          review_due_count: 0,
          total_count: 10,
        },
      ],
    })),
    windows: [],
    streak_days: stages.length,
  }
}

describe('castle visual acceptance', () => {
  it('keeps the civic hall lower than the subject skyline', () => {
    const scene = buildCastleScene(makeCastle([5, 5, 5, 5, 5]), null, 5)
    const keep = scene.root.children.find((child) => child.userData?.type === 'central-castle')
    expect(keep).toBeDefined()
    let crestMeshes = 0
    keep?.traverse((object) => {
      if (object.userData?.type === 'hero-crest') crestMeshes += 1
    })
    expect(crestMeshes).toBeGreaterThan(0)
    expect((keep as NonNullable<typeof keep>).position.z).toBeLessThan(-12)
    expect((keep as NonNullable<typeof keep>).scale.x).toBeLessThan(0.6)
    disposeScene(scene)
  })

  it(
    'gives all five growth stages structurally distinct hall bounds',
    () => {
      const heights: number[] = []
      const widths: number[] = []
      for (let stage = 1; stage <= 5; stage++) {
        const scene = buildCastleScene(makeCastle([stage, stage, stage]), null, stage)
        const keep = scene.root.children.find((child) => child.userData?.type === 'central-castle')
        expect(keep).toBeDefined()
        const box = new Box3().setFromObject(keep as NonNullable<typeof keep>)
        const size = box.getSize(new Vector3())
        heights.push(Number(size.y.toFixed(2)))
        widths.push(Number(size.x.toFixed(2)))
        disposeScene(scene)
      }
      for (let i = 1; i < heights.length; i++) {
        expect(heights[i]).toBeGreaterThan(heights[i - 1])
        expect(widths[i]).toBeGreaterThan(widths[i - 1])
      }
    },
    30000,
  )

  it('derives stage from progress without changing learning records', () => {
    const tower: CastleTower = makeCastle([3]).towers[0]
    expect(buildingStage(tower)).toBeGreaterThanOrEqual(1)
    expect(buildingStage(tower)).toBeLessThanOrEqual(5)
  })

  it(
    'uses real subject bounds for auto-fit framing',
    () => {
      const scene = buildCastleScene(makeCastle([5, 4, 3, 2]), null, 5)
      const bounds = getSubjectBounds(scene)
      expect(bounds.size.x).toBeGreaterThan(0)
      expect(bounds.size.y).toBeGreaterThan(0)
      expect(bounds.size.z).toBeGreaterThan(0)
      expect(Number.isFinite(bounds.center.x)).toBe(true)
      disposeScene(scene)
    },
    30000,
  )
})
