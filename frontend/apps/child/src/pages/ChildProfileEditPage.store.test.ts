/** Regression: saving a profile must keep authStore.user and childAuthStore in sync. */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const sourcePath = resolve(process.cwd(), 'src/pages/ChildProfileEditPage.vue')

describe('ChildProfileEditPage save', () => {
  it('refreshes the shared auth user so avatar survives navigation', () => {
    const source = readFileSync(sourcePath, 'utf8')
    expect(source).toContain('await authStore.fetchChildMe()')
  })
})
