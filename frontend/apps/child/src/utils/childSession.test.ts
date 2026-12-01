/** Regression: cached child session must hydrate childAuthStore with the avatar. */
import { describe, expect, it } from 'vitest'
import { toChildUser } from './childSession'
import type { User } from '@numina/auth'

const cachedUser = {
  id: '42',
  username: 'kid01',
  display_name: '小宝',
  avatar_color: '#4F46E5',
  avatar_url: '/icons/3d/characters/cat.webp',
  is_active: true,
} as User

describe('toChildUser', () => {
  it('carries avatar_url from the cached auth user', () => {
    expect(toChildUser(cachedUser).avatar_url).toBe('/icons/3d/characters/cat.webp')
  })
})

it('defaults is_active for cached users without the field', () => {
  expect(toChildUser({
    id: '42',
    username: 'kid01',
    display_name: '小宝',
    avatar_color: '#4F46E5',
    avatar_url: '/icons/3d/characters/cat.webp',
  } as User).is_active).toBe(true)
})
