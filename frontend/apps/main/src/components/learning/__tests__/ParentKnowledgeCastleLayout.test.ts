/** Regression: parent castle must render an in-view skyline, not a clipped strip. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const source = readFileSync(
  resolve(process.cwd(), 'src/components/learning/ParentKnowledgeCastle.vue'),
  'utf8',
)

describe('ParentKnowledgeCastle layout', () => {
  it('uses a wrapping responsive grid instead of a horizontal scroll strip', () => {
    expect(source).not.toMatch(/\.castle-strip\s*\{[^}]*overflow-x:\s*auto/s)
    expect(source).toMatch(/\.castle-strip\s*\{[^}]*grid-template-columns:/s)
    expect(source).toMatch(/@media[^{]*max-width:\s*\d+px[^{]*\{[\s\S]*\.castle-strip\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*1fr\)/s)
  })

  it('labels each tower with its localized subject name', () => {
    expect(source).toContain('tower__subject')
    expect(source).toContain('subjectLabel(t, tower.subject)')
  })

  it('renders localized floor names and castle battlements', () => {
    expect(source).toContain('domainLabel(t,')
    expect(source).toContain('tower__battlement')
    expect(source).not.toMatch(/\.castle-strip\s*\{[^}]*overflow-x:\s*auto/s)
  })
})
