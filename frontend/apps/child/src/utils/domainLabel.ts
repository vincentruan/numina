import type { ComposerTranslation } from 'vue-i18n'

/**
 * Translate a taxonomy domain name, falling back to a generic localized label
 * instead of leaking an internal slug into child-facing UI.
 *
 * `__other__` is the synthetic bucket for topics whose domain has no cluster;
 * its raw id must never reach the UI.
 */
const DOMAIN_ALIASES: Record<string, string> = {
  arithmetic: 'Arithmetic',
  chinese_math_culture: 'Chinese Math Culture',
}

function lookup(t: ComposerTranslation, domain: string): string | null {
  const key = `learning.domains.${domain}`
  const value = t(key)
  return value === key ? null : value
}

export function domainLabel(t: ComposerTranslation, domain: string): string {
  if (domain === '__other__') return t('learning.cluster.otherDomain')

  const candidates = [domain]
  const aliased = DOMAIN_ALIASES[domain.toLowerCase()]
  if (aliased) candidates.push(aliased)
  candidates.push(domain.charAt(0).toUpperCase() + domain.slice(1))

  for (const candidate of candidates) {
    const translated = lookup(t, candidate)
    if (translated) return translated
  }

  // Humanize snake_case / kebab-case slugs before the final fallback so an
  // untranslated taxonomy value still reads as words, not an internal id.
  const normalized = domain.replace(/[_-]+/g, ' ').trim()
  const humanized = normalized.charAt(0).toUpperCase() + normalized.slice(1)
  if (normalized) {
    const translated = lookup(t, humanized)
    if (translated) return translated
    if (normalized !== domain) {
      return normalized.includes(' ') ? t('learning.cluster.otherDomain') : humanized
    }
  }

  return domain || t('learning.cluster.otherDomain')
}
