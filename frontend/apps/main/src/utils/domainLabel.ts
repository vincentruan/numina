import type { ComposerTranslation } from 'vue-i18n'

/**
 * Translate a taxonomy domain name, falling back to the raw string when the
 * locale has no entry for it.
 *
 * `__other__` is the synthetic bucket for topics whose domain has no cluster;
 * its raw id must never reach the UI.
 */
export function domainLabel(t: ComposerTranslation, domain: string): string {
  if (domain === '__other__') return t('learning.clusterOtherDomain')
  const exactKey = `learning.domains.${domain}`
  const exact = t(exactKey)
  if (exact !== exactKey) return exact

  // API domains may arrive lowercase while locale catalogs use title-case
  // keys ('fractions' → 'Fractions'). Try that spelling before falling back.
  const titleCased = domain.charAt(0).toUpperCase() + domain.slice(1)
  const titleKey = `learning.domains.${titleCased}`
  const translated = t(titleKey)
  return translated === titleKey ? domain : translated
}

/** Translate a subject key, falling back to capitalised raw string. */
export function subjectLabel(t: ComposerTranslation, subject: string): string {
  const key = `learning.subject${subject.charAt(0).toUpperCase()}${subject.slice(1)}`
  const translated = t(key)
  return translated === key ? subject.charAt(0).toUpperCase() + subject.slice(1) : translated
}
