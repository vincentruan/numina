/** Regression: user-facing toast keys used in child UI must be translated. */
import { describe, expect, it } from 'vitest'
import zhCN from './zh-CN'
import enUS from './en-US'

const REQUIRED_KEYS = [
  'common.success',
  'common.failed',
  'common.notFound',
  'toast.networkError',
] as const

function getKey(messages: Record<string, unknown>, key: string): unknown {
  return key.split('.').reduce<unknown>((value, segment) => {
    if (!value || typeof value !== 'object') return undefined
    return (value as Record<string, unknown>)[segment]
  }, messages)
}

describe.each([
  ['zh-CN', zhCN],
  ['en-US', enUS],
])('%s toast i18n', (_locale, messages) => {
  it.each(REQUIRED_KEYS)('defines %s', (key) => {
    const value = getKey(messages as Record<string, unknown>, key)
    expect(typeof value).toBe('string')
    expect((value as string).length).toBeGreaterThan(0)
  })
})
