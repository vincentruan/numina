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

  it('keeps page height and bottom padding inside the .baby-learning-page rule', () => {
    const pageRule = source.match(/\.baby-learning-page\s*\{([\s\S]*?)\}/)?.[1] ?? ''
    expect(pageRule).toMatch(/min-height:\s*100vh\s*;/)
    expect(pageRule).toMatch(/padding-bottom:\s*20px\s*;/)
    expect(pageRule).toMatch(/scroll-padding-top:\s*64px\s*;/)

    // Anchors use their own rule — no orphaned declarations after it.
    const anchorRule = source.match(/\[data-module-anchor\]\s*\{([\s\S]*?)\}/)?.[1] ?? ''
    expect(anchorRule).toMatch(/scroll-margin-top:\s*\d+px\s*;/)
    const styleBlock = source.slice(source.indexOf('<style'))
    const orphan = /\}\s*\n\s*(min-height|padding-bottom)\s*:/.exec(styleBlock)
    expect(orphan).toBeNull()
  })
})

describe('BabyLearningPage expansion watcher', () => {
  it('scrolls only the newly expanded module, not the last remaining one', () => {
    expect(source).toMatch(/watch\(expandedModules,\s*\(modules,\s*previous\)/)
    expect(source).toMatch(/previous\?\.includes\(/)
  })
})
