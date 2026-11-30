import { PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { projectSceneLabels, resolveSceneLabelVisibility } from '../projectSceneLabels'

const camera = new PerspectiveCamera(55, 390 / 844, 0.1, 200)
camera.position.set(0, 10, 20)
camera.lookAt(new Vector3(0, 0, 0))
camera.updateProjectionMatrix()
camera.updateMatrixWorld()

function label(id: string, x: number, y: number, z: number, priority = 1, width = 120, height = 40) {
  return { id, worldPosition: new Vector3(x, y, z), width, height, priority }
}

describe('projectSceneLabels', () => {
  it('projects world positions into viewport pixels', () => {
    const projected = projectSceneLabels([label('center', 0, 2, 0)], camera, { width: 390, height: 844 })
    expect(projected[0].x).toBeGreaterThan(0)
    expect(projected[0].x).toBeLessThan(390)
    expect(projected[0].y).toBeGreaterThan(0)
    expect(projected[0].y).toBeLessThan(844)
  })

  it('hides labels whose full pill would leave the viewport', () => {
    const projected = projectSceneLabels(
      // Full 120px pills: the left pill crosses the viewport edge.
      [label('left', -100, 2, 0)],
      camera,
      { width: 390, height: 844 },
    )
    const visible = resolveSceneLabelVisibility(projected, { width: 390, height: 844 }, 10)
    expect(visible.has('left')).toBe(false)

    const fitted = projectSceneLabels([label('right', 2.9, 2, 0)], camera, { width: 390, height: 844 })
    expect(resolveSceneLabelVisibility(fitted, { width: 390, height: 844 }, 10).has('right')).toBe(true)
  })

  it('keeps the higher-priority label and hides colliding labels', () => {
    const projected = projectSceneLabels(
      [label('selected', 0, 2, 0, 0), label('other', 0.1, 2, 0.1, 5)],
      camera,
      { width: 390, height: 844 },
    )
    const visible = resolveSceneLabelVisibility(projected, { width: 390, height: 844 }, 10)
    expect([...visible]).toEqual(['selected'])
  })

  it('caps visible labels at the provided maximum', () => {
    const projected = projectSceneLabels(
      [0, 1, 2, 3].map((i) => label(`l${i}`, i - 2, 2, 0, i, 30, 10)),
      camera,
      { width: 390, height: 844 },
    )
    const visible = resolveSceneLabelVisibility(projected, { width: 390, height: 844 }, 2)
    expect(visible.size).toBe(2)
  })

  it('uses the CSS anchor rectangle (top = y - height) for 120x44 production pills', () => {
    const projected = projectSceneLabels(
      [label('center', 0, 2, 0, 0, 120, 44), label('edge', 0, 10, 0, 1, 120, 44)],
      camera,
      { width: 390, height: 844 },
    )
    const visible = resolveSceneLabelVisibility(projected, { width: 390, height: 844 }, 10)
    expect(visible.has('center')).toBe(true)
    expect(visible.has('edge')).toBe(false)
  })
})
