/** Regression: ocean labels must hide when offscreen or overlapping. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  projectedSpriteSize,
  resolveVisibleLabels,
  type ScreenLabel,
} from '../OceanLabels'

function label(id: string, x: number, y: number, priority = 0): ScreenLabel {
  return { id, x, y, width: 60, height: 20, priority }
}

describe('projectedSpriteSize', () => {
  it('scales sprite size by the projection and viewport', () => {
    expect(projectedSpriteSize(0.256, 4, 390)).toBeCloseTo(199.68)
  })
})

describe('OceanLabels camera-aware sizing', () => {
  it('derives sprite pixel size from the active camera projection', () => {
    const source = readFileSync(
      resolve(process.cwd(), 'src/components/learning/ocean3d/OceanLabels.ts'),
      'utf8',
    )
    expect(source).toContain('projectionMatrix.elements')
  })
})

describe('resolveVisibleLabels', () => {
  it('hides labels whose centers fall outside the viewport', () => {
    const visible = resolveVisibleLabels(
      [label('inside', 180, 400), label('left', 10, 400), label('right', 380, 400)],
      390,
      844,
    )
    expect([...visible]).toEqual(['inside'])
  })

  it('keeps the nearest label when two labels overlap', () => {
    const visible = resolveVisibleLabels(
      [label('near', 180, 400, 1), label('far', 185, 405, 2)],
      390,
      844,
    )
    expect([...visible]).toEqual(['near'])
  })
})
