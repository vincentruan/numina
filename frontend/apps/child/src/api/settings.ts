import http from './index'

interface UpdateSettingsRequest {
  language?: string
}

/** Persist child account preferences on the shared user record. */
export function updateSettings(data: UpdateSettingsRequest): Promise<unknown> {
  return http.put('/auth/child/me/settings', data)
}
