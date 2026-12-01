/** Regression: avatar_url must survive localStorage caching so refresh keeps the avatar. */
import { describe, expect, it, beforeEach } from 'vitest'
import { getUser, setUser } from './storage'

describe('auth storage', () => {
  beforeEach(() => localStorage.clear())

  it('keeps avatar_url when caching a user', () => {
    setUser({
      id: '42',
      display_name: '小宝',
      avatar_color: '#4F46E5',
      avatar_url: '/icons/3d/characters/cat.webp',
      role: 'child',
    })

    expect(getUser()?.avatar_url).toBe('/icons/3d/characters/cat.webp')
  })
})
