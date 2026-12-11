/** Deterministic, id-keyed positions: new nodes never move existing nodes. */
export interface SceneNodePosition {
  id: string
  islandId?: string
  x: number
  y: number
  z: number
  main?: boolean
}

export interface UniverseSubjectLayout {
  id: string
  subject: string
  level: number
  totalCount: number
  masteredCount: number
}

export interface PlanetFamilyLayout {
  id: string
  domain: string
  topicCount: number
}

export function stableHash(parts: string[]): number {
  const normalized = [...parts].sort().join('|')
  let hash = 2166136261
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

const SUBJECT_SLOTS: Record<string, number> = {
  chinese: 0,
  mathematics: 1,
  english: 2,
  ethics_law: 3,
  art: 4,
  pe_health: 5,
  personal_social: 6,
  information_technology: 7,
}

// Staggered 3-3-2 portrait constellation facing the camera (X/Y spread with gentle Z depth).
// Every pair maintains >4.0 world units of separation so no miniature world overlaps,
// while matching a ~1.75:1 portrait aspect ratio so all 8 worlds fill the mobile frame.
const UNIVERSE_SLOTS: ReadonlyArray<readonly [number, number, number, boolean?]> = [
  [-3.4, 5.8, -0.6, false],
  [0.0, 2.9, 0.7, true],
  [3.4, 5.8, -0.6, false],
  [-3.4, 0.0, -0.2, false],
  [0.0, -2.9, 0.5, false],
  [3.4, 0.0, -0.2, false],
  [-2.8, -6.2, 0.1, false],
  [2.8, -6.2, 0.1, false],
]

function overflowUniverseSlot(slot: number): readonly [number, number, number, boolean] {
  const extra = slot - UNIVERSE_SLOTS.length
  const col = extra % 3
  const row = Math.floor(extra / 3)
  return [(col - 1) * 4.2, -9.2 - row * 4.4, -0.2, false]
}

export function layoutUniverse(subjects: UniverseSubjectLayout[]): SceneNodePosition[] {
  const ordered = [...subjects].sort((a, b) => a.id.localeCompare(b.id))
  const totalSlots = Math.max(UNIVERSE_SLOTS.length, ordered.length + 4)
  const used = new Set<number>()
  return ordered.map((subject) => {
    const preferred = SUBJECT_SLOTS[subject.id]
      ?? (UNIVERSE_SLOTS.length + (stableHash([subject.id, 'universe-slot']) % Math.max(4, totalSlots - UNIVERSE_SLOTS.length)))
    let slot = preferred
    for (let attempt = 0; attempt < totalSlots && used.has(slot); attempt += 1) {
      slot = (slot + 1) % totalSlots
    }
    used.add(slot)
    const [x, y, z, main] = slot < UNIVERSE_SLOTS.length
      ? UNIVERSE_SLOTS[slot]
      : overflowUniverseSlot(slot)
    return {
      id: subject.id,
      x,
      y,
      z,
      main: Boolean(main),
    }
  })
}

const DOMAIN_SLOTS: Record<string, number> = {
  integer: 0,
  number: 0,
  decimal: 1,
  fractions: 2,
  percentage: 3,
  ratio: 4,
  geometry: 5,
  measurement: 6,
}

// Five visible domain islands in panel B; all other domains reuse one of these
// stable slots rather than dropping into the off-screen overflow constellation.
const PLANET_VISIBLE_SLOTS = 5

// S-curve portrait constellation matching panel B: well-spaced vertically and horizontally
// so rocky cliffs, domain sculptures, and curved progression arrows stay uncluttered.
const PLANET_SLOTS: ReadonlyArray<readonly [number, number, number, boolean?]> = [
  [-2.15, 4.52, -0.12, false],
  [2.05, 2.77, -0.03, false],
  [-0.55, 0.20, 0.17, true],
  [-2.15, -3.04, 0.05, false],
  [2.05, -3.44, 0.08, false],
  [2.1, 5.54, -0.24, false],
]

function overflowPlanetSlot(slot: number): readonly [number, number, number, boolean] {
  const extra = slot - PLANET_SLOTS.length
  const side = extra % 2 === 0 ? -1 : 1
  const row = Math.floor(extra / 2)
  return [side * 2.2, -5.2 - row * 3.1, -0.1, false]
}

function preferredDomainSlot(domain: string, subject: string, familyId: string): number {
  const key = domain.toLowerCase()
  for (const [pattern, slot] of Object.entries(DOMAIN_SLOTS)) {
    if (key.includes(pattern)) return slot
  }
  return stableHash([subject, familyId, 'planet-slot']) % PLANET_VISIBLE_SLOTS
}

export function layoutPlanet(subject: string, families: PlanetFamilyLayout[]): SceneNodePosition[] {
  const ordered = [...families].sort((a, b) => a.id.localeCompare(b.id))
  const totalSlots = Math.max(12, ordered.length + 4)
  const used = new Set<number>()
  return ordered.map((family) => {
    const preferred = preferredDomainSlot(family.domain, subject, family.id)
    let slot = preferred
    for (let attempt = 0; attempt < totalSlots && used.has(slot); attempt += 1) {
      slot = (slot + 1) % totalSlots
    }
    used.add(slot)
    const [x, y, z, mainSlot] = slot < PLANET_SLOTS.length
      ? PLANET_SLOTS[slot]
      : overflowPlanetSlot(slot)
    const originalIndex = families.findIndex((item) => item.id === family.id)
    return {
      id: family.id,
      x,
      y,
      z,
      main: mainSlot || (originalIndex >= 0 && originalIndex < 6),
    }
  })
}

const ISLAND_STAGE_SLOTS: ReadonlyArray<readonly [number, number, number]> = [
  [-0.78, 0.25, -0.30],
  [-0.04, 0.25, 0.36],
  [0.78, 0.25, 0.22],
  [-0.52, 0.25, 0.12],
  [0.42, 0.25, -0.20],
  [0.0, 0.25, -0.45],
  [-0.95, 0.25, 0.20],
  [0.95, 0.25, -0.15],
  [0.25, 0.25, 0.48],
]

export function layoutIsland(familyId: string, difficulties: number[]): SceneNodePosition[] {
  const used = new Set<number>()
  return [...new Set(difficulties)].sort((a, b) => a - b).map((difficulty) => {
    const preferred = difficulty >= 1 && difficulty <= 3
      ? difficulty - 1
      : 3 + (stableHash([familyId, String(difficulty), 'stage-slot']) % (ISLAND_STAGE_SLOTS.length - 3))
    let slot = preferred
    for (let attempt = 0; attempt < ISLAND_STAGE_SLOTS.length && used.has(slot); attempt += 1) {
      slot = (slot + 1) % ISLAND_STAGE_SLOTS.length
    }
    used.add(slot)
    const [x, y, z] = ISLAND_STAGE_SLOTS[slot]
    return {
      id: `${familyId}:${difficulty}`,
      islandId: familyId,
      x,
      y: y + (difficulty % 5) * 0.02,
      z,
    }
  })
}
