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
    expect(source).toContain("path: 'learning/universe'")
    expect(source).toContain("path: '/learning', query: { ...to.query, view: 'atlas' }")
    // The retired ocean page is absorbed into the atlas view, so it reuses the
    // atlas query normalisation instead of redirecting to a map view.
    expect(source).toContain("path: '/learning', query: atlasRedirectQuery(to.query)")
  })
})

describe('child legacy deep-link normalisation', () => {
  it('maps castle-3d ?new= to atlas ?topic= and resolves /learning/universe independently', async () => {
    vi.resetModules()
    const { default: router } = await import('@/router')
    const all = router.getRoutes()

    expect(all.filter((route) => route.path === '/learning/universe')).toHaveLength(1)
    const redirectOf = (path: string) =>
      all.find((route) => route.path === path)?.redirect as
        | ((to: { query: Record<string, unknown> }) => unknown)
        | undefined
    expect(redirectOf('/learning/universe')?.({ query: {} })).toEqual({
      path: '/learning',
      query: { view: 'atlas' },
    })
    expect(redirectOf('/learning/castle-3d')?.({ query: { new: 'topic-42' } })).toEqual({
      path: '/learning',
      query: { view: 'atlas', topic: 'topic-42' },
    })
    expect(redirectOf('/learning/castle-3d')?.({ query: { new: 'topic-42', subject: 'math' } })).toEqual({
      path: '/learning',
      query: { view: 'atlas', subject: 'math', topic: 'topic-42' },
    })
    // The retired ocean page now lands on the atlas at the same depth.
    expect(redirectOf('/learning/ocean-3d')?.({ query: { new: 'topic-42' } })).toEqual({
      path: '/learning',
      query: { view: 'atlas', topic: 'topic-42' },
    })
  })
})

describe('child unified learning entry', () => {
  it('routes /learning through LearningMapPage so atlas and map views share one shell', () => {
    const source = readFileSync(sourcePath, 'utf8')
    expect(source).toContain("path: 'learning',\n          name: 'LearningMap',\n          component: () => import('@/pages/learning/LearningMapPage.vue')")
    expect(source).not.toContain("name: 'KnowledgeAtlas'")
  })
})
