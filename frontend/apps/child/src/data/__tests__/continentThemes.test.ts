import { describe, expect, it } from 'vitest'
import { CONTINENT_THEMES, DEFAULT_THEME, getContinentTheme } from '../continentThemes'

describe('continentThemes', () => {
  it('has themes for all common subjects', () => {
    const expected = [
      'mathematics', 'science', 'chinese', 'english', 'physics',
      'chemistry', 'biology', 'history', 'geography', 'politics',
      'art', 'music', 'physical_education', 'information_technology',
    ]
    for (const subject of expected) {
      expect(CONTINENT_THEMES[subject]).toBeDefined()
      expect(CONTINENT_THEMES[subject].icon).toBeTruthy()
    }
  })

  it('returns default theme for unknown subjects', () => {
    const theme = getContinentTheme('nonexistent')
    expect(theme).toBe(DEFAULT_THEME)
    expect(theme.icon).toBe('📚')
  })

  it('returns correct theme for known subjects', () => {
    expect(getContinentTheme('mathematics').icon).toBe('📐')
  })
})
