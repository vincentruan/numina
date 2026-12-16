import type { ChildUser, User } from '@numina/auth'

/** Map an auth-store user to the child-auth user used by child UI. */
export function toChildUser(user: User | StoredUserLike, language?: string): ChildUser {
  return {
    id: String(user.id),
    username: user.username,
    display_name: user.display_name,
    avatar_color: user.avatar_color,
    avatar_url: user.avatar_url,
    is_active: user.is_active ?? true,
    ...(language ? { language } : {}),
  }
}

type StoredUserLike = {
  id: string
  username: string | null
  display_name: string
  avatar_color: string
  avatar_url?: string | null
  is_active?: boolean
  language?: string | null
}
