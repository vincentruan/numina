/**
 * Regression: a tap on the visible castle facade must select the tower.
 * The builder's front-most meshes are the ones a real raycaster hits first.
 */
import { describe, expect, it } from 'vitest'
import { Mesh, Raycaster, Vector3 } from 'three'
import {
  buildCastleScene,
  buildTower,
  type CastleScene,
} from '../CastleSceneBuilder'
import type { CastleFloor, CastleTower } from '@/api/learning'

const floor: CastleFloor = {
  domain: 'fractions',
  mastered_count: 4,
  learning_count: 0,
  review_due_count: 0,
  total_count: 10,
}

const tower: CastleTower = {
  subject: 'mathematics',
  mastered_count: 4,
  learning_count: 0,
  review_due_count: 0,
  total_count: 10,
  floors: [floor],
}

/** Same mesh collection and first-hit rule as CastlePanorama.handlePick. */
function pickFacade(scene: CastleScene, origin: Vector3): string | undefined {
  scene.root.updateMatrixWorld(true)
  const raycaster = new Raycaster(origin, new Vector3(0, 0, -1))
  const meshes: Mesh[] = []
  scene.towers.forEach((group) => {
    group.traverse((obj) => {
      if ((obj as { type?: string }).type === 'Mesh') meshes.push(obj as Mesh)
    })
  })
  const hit = raycaster.intersectObjects(meshes, false)[0]
  return (hit?.object.userData as { subject?: string } | undefined)?.subject
}

describe('castle facade picking', () => {
  it('tags the visible facade shell with its tower subject', () => {
    const group = buildTower(tower, 0)
    const shell = group.children.find(
      (child) => (child.userData as { type?: string }).type === 'tower-shell',
    )
    expect(shell?.userData.subject).toBe('mathematics')
  })

  it('tags every front-facing brick with its tower subject', () => {
    const group = buildTower(tower, 0)
    const bricks: unknown[] = []
    group.traverse((obj) => {
      if ((obj.userData as { type?: string }).type === 'brick') bricks.push(obj)
    })
    expect(bricks.length).toBeGreaterThan(0)
    bricks.forEach((brick) => {
      expect((brick as { userData: { subject?: string } }).userData.subject).toBe('mathematics')
    })
  })

  it('returns the tower subject when a ray hits the facade before the body', () => {
    const scene: CastleScene = buildCastleScene({
      towers: [tower],
      windows: [],
      streak_days: 0,
    })
    // z=5 fires straight at the front shell/door/bricks from outside the tower.
    expect(pickFacade(scene, new Vector3(0, 1, 5))).toBe('mathematics')
  })

  it('keeps windows first in priority and tags their subject', () => {
    const scene = buildCastleScene({
      towers: [tower],
      windows: [
        {
          topic_id: '42',
          topic_name: 'Fraction',
          topic_name_zh: '分数',
          reason: '推荐学习',
          subject: 'mathematics',
          domain: 'fractions',
        },
      ],
      streak_days: 0,
    })
    // handlePick raycasts scene.windows before any tower mesh; the mapping
    // that drives that branch must stay intact while subjects propagate.
    expect(scene.windowSubjects.get(scene.windows[0])).toBe('mathematics')
    expect(scene.windows[0].userData.window).toBeTruthy()
  })
})
