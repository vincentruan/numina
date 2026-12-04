/**
 * Regression: lowercase taxonomy slugs must resolve to localized catalog
 * entries keyed in title case; unknown domains keep the raw fallback.
 */
import { createI18n } from 'vue-i18n'
import { describe, expect, it } from 'vitest'
import zhCN from '@/i18n/locales/zh-CN'
import enUS from '@/i18n/locales/en-US'
import { domainLabel } from '@/utils/domainLabel'

function translator(locale: 'zh-CN' | 'en-US') {
  const i18n = createI18n({
    legacy: false,
    locale,
    messages: { 'zh-CN': zhCN, 'en-US': enUS },
  })
  return i18n.global.t
}

describe('domainLabel case tolerance', () => {
  it('localizes lowercase fractions and geometry in zh-CN', () => {
    const t = translator('zh-CN')
    expect(domainLabel(t, 'fractions')).toBe('分数')
    expect(domainLabel(t, 'geometry')).toBe('几何')
  })

  it('localizes lowercase fractions and geometry in en-US', () => {
    const t = translator('en-US')
    expect(domainLabel(t, 'fractions')).toBe('Fractions')
    expect(domainLabel(t, 'geometry')).toBe('Geometry')
  })

  it('keeps exact title-case keys working', () => {
    const t = translator('zh-CN')
    expect(domainLabel(t, 'Fractions')).toBe('分数')
    expect(domainLabel(t, 'Geometry')).toBe('几何')
  })

  it('normalizes taxonomy slugs into readable Chinese labels', () => {
    const t = translator('zh-CN')
    expect(domainLabel(t, 'arithmetic')).toBe('算术')
    expect(domainLabel(t, 'chinese_math_culture')).toBe('中国数学文化')
  })

  it('genericizes unknown snake_case slugs but keeps readable unknown domains', () => {
    const t = translator('zh-CN')
    expect(domainLabel(t, 'unknown_domain')).toBe('其他')
    expect(domainLabel(t, 'Unclustered Domain')).toBe('Unclustered Domain')
  })
})
