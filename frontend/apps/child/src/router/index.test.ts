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

describe('child legacy learning redirects', () => {
  it('keeps all retired 3D/2D learning URLs as redirects into the unified shell', () => {
    const source = readFileSync(sourcePath, 'utf8')
    for (const path of ['learning/castle', 'learning/castle-3d', 'learning/ocean-3d']) {
      expect(source).toContain(`path: '${path}'`)
    }
    expect(source).toContain("alias: 'learning/universe'")
    expect(source).toContain("path: '/learning', query: { ...to.query, view: 'atlas' }")
    expect(source).toContain("path: '/learning', query: { ...to.query, view: 'ocean' }")
  })
})

describe('child unified learning entry', () => {
  it('routes /learning through LearningMapPage so atlas and map views share one shell', () => {
    const source = readFileSync(sourcePath, 'utf8')
    expect(source).toContain("path: 'learning',\n          name: 'LearningMap',\n          component: () => import('@/pages/learning/LearningMapPage.vue')")
    expect(source).not.toContain("name: 'KnowledgeAtlas'")
    expect(source).not.toContain("name: 'KnowledgeOcean3D'")
  })
})
