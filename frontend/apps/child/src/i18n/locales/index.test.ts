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

/** Regression: user-visible keys must exist in every child locale. */
describe.each([
  ['zh-CN', zhCN],
  ['en-US', enUS],
])('%s required learning i18n', (_locale, messages) => {
  it.each([
    'learning.castle3d.landmark.general_technology',
    'learning.castle3d.landmark.chemistry',
    'learning.castle3d.landmark.biology',
    'learning.castle3d.landmark.physics',
    'learning.castle3d.landmark.politics',
    'learning.castle3d.landmark.life_skills',
    'learning.castle3d.landmark.history',
    'learning.castle3d.landmark.geography',
    'learning.castle3d.landmark.science',
    'learning.castle3d.landmark.labor',
    'learning.castle3d.landmark.learning_to_learn',
    'learning.castle3d.landmark.comprehensive_practical',
    'learning.error.smart_tutor_start',
  ])('defines %s', (key) => {
    const value = getKey(messages as Record<string, unknown>, key)
    expect(typeof value).toBe('string')
    expect((value as string).length).toBeGreaterThan(0)
  })
})
