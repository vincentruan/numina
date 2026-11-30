/** Regression: compact empty states and safe module expansion on mobile. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const sourcePath = resolve(process.cwd(), 'src/pages/BabyLearningPage.vue')
const source = readFileSync(sourcePath, 'utf8')

describe('BabyLearningPage mobile layout', () => {
  it('uses a compact empty-state block instead of a tall card', () => {
    const match = source.match(/\.module-empty\s*\{[^}]*padding:\s*(\d+)px/s)
    expect(match).not.toBeNull()
    expect(Number(match?.[1])).toBeLessThanOrEqual(12)
  })

  it('scrolls an expanded module to a header-safe position', () => {
    expect(source).toContain('scrollIntoView')
    expect(source).toMatch(/scroll-margin-top:\s*\d+px/)
  })
})

describe('BabyLearningPage expansion watcher', () => {
  it('scrolls only the newly expanded module, not the last remaining one', () => {
    expect(source).toMatch(/watch\(expandedModules,\s*\(modules,\s*previous\)/)
    expect(source).toMatch(/previous\?\.includes\(/)
  })
})
