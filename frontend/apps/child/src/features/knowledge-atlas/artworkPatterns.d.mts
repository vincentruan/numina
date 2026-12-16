import type { SubjectKey, TopicKey } from './types'

export declare const ARTWORK_PATTERNS: Readonly<{
  subject: readonly (readonly [RegExp, SubjectKey])[]
  topic: readonly (readonly [RegExp, TopicKey])[]
}>

export declare function artworkKeyFromLabel<T extends SubjectKey | TopicKey>(
  kind: 'subject' | 'topic',
  text: string | null | undefined,
): T | undefined
