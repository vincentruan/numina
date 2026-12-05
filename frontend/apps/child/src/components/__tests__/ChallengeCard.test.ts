/** Regression: parent-created challenges are hidden when none are active. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const sourcePath = resolve(process.cwd(), 'src/components/ChallengeCard.vue')

describe('ChallengeCard empty state', () => {
  const source = readFileSync(sourcePath, 'utf8')

  it('renders nothing when loading is done and there are no challenges', () => {
    expect(source).toContain('v-if="loading || error || challenges.length > 0"')
    expect(source).not.toContain('challenge.emptyState')
  })
})
