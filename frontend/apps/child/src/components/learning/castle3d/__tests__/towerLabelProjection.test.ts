/** Pure projection contract for castle tower labels. */
import { BoxGeometry, Group, Mesh, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import {
  projectCastleTowerLabels,
  towerTopAnchor,
  TOWER_LABEL_HEIGHT,
  TOWER_LABEL_WIDTH,
} from '../towerLabelProjection'

const camera = new PerspectiveCamera(55, 390 / 844, 0.1, 200)
camera.position.set(0, 10, 20)
camera.lookAt(new Vector3(0, 0, 0))
camera.updateProjectionMatrix()
camera.updateMatrixWorld()

function anchor(
  id: string,
  x: number,
  z = 0,
): {
  subject: string
  worldPosition: Vector3
} {
  return { subject: id, worldPosition: new Vector3(x, 2, z) }
}

describe('towerTopAnchor', () => {
  it('sits just above the built tower top so the plaque stays on its roof', () => {
    const group = new Group()
    group.position.set(2, 0, 3)
    const body = new Mesh(new BoxGeometry(1, 4, 1))
    body.position.y = 2
    group.add(body)
    const anchor = towerTopAnchor(group, 'math')
    expect(anchor.subject).toBe('math')
    expect(anchor.worldPosition.x).toBe(2)
    expect(anchor.worldPosition.z).toBe(3)
    // Roofline is y=4; the plaque anchors within a small clearance band above
    // it rather than floating far up into the sky.
    expect(anchor.worldPosition.y).toBeGreaterThan(4)
    expect(anchor.worldPosition.y).toBeLessThanOrEqual(4.4)
  })
})

describe('projectCastleTowerLabels', () => {
  it('uses the bottom-anchor box: offscreen top and overlapping pills are rejected', () => {
    const projected = projectCastleTowerLabels(
      [anchor('center', 0), anchor('overlap', 0.1, 0.1), anchor('high', 0, 20)],
      camera,
      { width: 390, height: 844 },
      'center',
    )
    expect(projected.map((label) => label.id)).toEqual(['center'])
    expect(TOWER_LABEL_WIDTH).toBe(88)
    expect(TOWER_LABEL_HEIGHT).toBe(44)
  })

  it('caps labels at 8 on a narrow phone and 12 on a wide viewport', () => {
    const anchors = Array.from({ length: 16 }, (_, i) => anchor(`t${i}`, i * 8 - 60, -40))
    const narrow = projectCastleTowerLabels(anchors, camera, { width: 390, height: 844 }, null)
    const wide = projectCastleTowerLabels(anchors, camera, { width: 1024, height: 844 }, null)
    expect(narrow.length).toBeLessThanOrEqual(8)
    expect(wide.length).toBeLessThanOrEqual(12)
    expect(wide.length).toBeGreaterThan(narrow.length)
  })

  it('keeps the selected label when it collides with a closer one', () => {
    const projected = projectCastleTowerLabels(
      [anchor('math', 0), anchor('science', 0.05, 0.05)],
      camera,
      { width: 390, height: 844 },
      'math',
    )
    expect(projected.map((label) => label.id)).toEqual(['math'])
  })
})
