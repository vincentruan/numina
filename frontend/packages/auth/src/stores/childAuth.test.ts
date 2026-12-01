/** Regression: child login must cache the avatar_url returned by /auth/child/me. */
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import axios from 'axios'
import { configureAuthHttp } from './http'
import { useChildAuthStore } from './childAuth'

vi.mock('axios', () => ({ default: { get: vi.fn(), post: vi.fn() } }))

describe('childAuth — childLoginStep2', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    configureAuthHttp(axios as any)
    localStorage.clear()
    vi.clearAllMocks()
  })

  it('stores avatar_url in both childUser and localStorage', async () => {
    vi.mocked(axios.post).mockResolvedValueOnce({ data: {} })
    vi.mocked(axios.get).mockResolvedValueOnce({
      data: {
        id: '42',
        username: 'kid01',
        display_name: '小宝',
        avatar_color: '#4F46E5',
        avatar_url: '/icons/3d/characters/cat.webp',
        role: 'child',
      },
    })

    const store = useChildAuthStore()
    await store.childLoginStep2('temp-token', [])

    expect(store.childUser?.avatar_url).toBe('/icons/3d/characters/cat.webp')
    expect(JSON.parse(localStorage.getItem('numina_user') ?? '{}').avatar_url).toBe('/icons/3d/characters/cat.webp')
  })
})
