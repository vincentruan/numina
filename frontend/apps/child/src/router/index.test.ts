/** Regression: every child session path must hydrate the UI store with avatar_url. */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const sourcePath = resolve(process.cwd(), 'src/router/index.ts')

vi.mock('@/api/learning', () => ({
  getMyLearningMapIndex: vi.fn(),
  getMyLearningStats: vi.fn(),
}))

describe('child router session hydration', () => {
  it('hydrates childAuthStore from both cached and freshly verified sessions', () => {
    const source = readFileSync(sourcePath, 'utf8')
    expect(source).toContain('useChildAuthStore().childUser = toChildUser(cachedUser, language)')
    expect(source).toContain('childAuthStore.childUser = toChildUser(user, useLocale().currentLocale.value)')
  })
})
