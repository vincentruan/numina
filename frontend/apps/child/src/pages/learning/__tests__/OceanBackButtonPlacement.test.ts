/** Regression: the back-to-ocean action must clear the child tab bar. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const sourcePath = resolve(
  process.cwd(),
  'src/pages/learning/LearningOcean3DPage.vue',
)

describe('LearningOcean3DPage bottom action', () => {
  it('keeps the back-to-ocean action above the child tab bar', () => {
    const source = readFileSync(sourcePath, 'utf8')
    const match = source.match(/\.ocean3d-zoom-out\s*\{[^}]*bottom:\s*(\d+)px/s)
    expect(match).not.toBeNull()
    expect(Number(match?.[1])).toBeGreaterThanOrEqual(72)
  })
})
