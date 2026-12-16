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
    'knowledgeAtlas.subject.general_technology',
    'knowledgeAtlas.subject.chemistry',
    'knowledgeAtlas.subject.biology',
    'knowledgeAtlas.subject.physics',
    'knowledgeAtlas.subject.politics',
    'knowledgeAtlas.subject.life_skills',
    'knowledgeAtlas.subject.history',
    'knowledgeAtlas.subject.geography',
    'knowledgeAtlas.subject.science',
    'knowledgeAtlas.subject.labor',
    'knowledgeAtlas.subject.learning_to_learn',
    'knowledgeAtlas.subject.comprehensive_practical',
    'learning.error.smart_tutor_start',
  ])('defines %s', (key) => {
    const value = getKey(messages as Record<string, unknown>, key)
    expect(typeof value).toBe('string')
    expect((value as string).length).toBeGreaterThan(0)
  })
})
