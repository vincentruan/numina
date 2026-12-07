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

function angleFromId(id: string, salt: string): number {
  return (stableHash([id, salt]) / 0xffffffff) * Math.PI * 2
}

const SUBJECT_SLOTS: Record<string, number> = {
  chinese: 0,
  mathematics: 1,
  information_technology: 2,
  english: 3,
  art: 4,
  pe_health: 5,
  ethics_law: 6,
  personal_social: 7,
}

const UNIVERSE_SLOTS: ReadonlyArray<readonly [number, number]> = [
  [-4.6, -4.0], [0, -4.0], [4.6, -4.0],
  [-4.6, -0.2], [4.6, -0.2],
  [-4.6, 3.6], [0, 3.6], [4.6, 3.6],
]

export function layoutUniverse(subjects: UniverseSubjectLayout[]): SceneNodePosition[] {
  const ordered = [...subjects].sort((a, b) => a.id.localeCompare(b.id))
  const used = new Set<number>()
  return ordered.map((subject) => {
    const preferred = SUBJECT_SLOTS[subject.id] ?? stableHash([subject.id, 'universe-slot']) % UNIVERSE_SLOTS.length
    let slot = preferred
    for (let attempt = 0; attempt < UNIVERSE_SLOTS.length && used.has(slot); attempt += 1) {
      slot = (slot + 1) % UNIVERSE_SLOTS.length
    }
    used.add(slot)
    const [x, z] = UNIVERSE_SLOTS[slot]
    return {
      id: subject.id,
      x,
      y: Math.sin(stableHash([subject.id, 'height']) * 0.0001) * 0.5,
      z,
    }
  })
}

export function layoutPlanet(subject: string, families: PlanetFamilyLayout[]): SceneNodePosition[] {
  const used = new Set<number>()
  return [...families].sort((a, b) => a.id.localeCompare(b.id)).map((family) => {
    const preferred = stableHash([subject, family.id, 'planet-slot']) % 12
    let slot = preferred
    for (let attempt = 0; attempt < 12 && used.has(slot); attempt += 1) {
      slot = (slot + 1) % 12
    }
    used.add(slot)
    const angle = (slot / 12) * Math.PI * 2 + Math.PI / 12
    const radius = 5.2 + (stableHash([family.id, 'radius']) % 100) / 100
    return {
      id: family.id,
      x: Math.cos(angle) * radius,
      y: Math.sin(stableHash([family.id, 'height']) * 0.0001) * 0.5,
      z: Math.sin(angle) * radius,
      main: families.findIndex((item) => item.id === family.id) < 6,
    }
  })
}

export function layoutIsland(familyId: string, difficulties: number[]): SceneNodePosition[] {
  const used = new Set<number>()
  return [...new Set(difficulties)].sort((a, b) => a - b).map((difficulty) => {
    const preferred = stableHash([familyId, String(difficulty), 'stage-slot']) % 9
    let slot = preferred
    for (let attempt = 0; attempt < 9 && used.has(slot); attempt += 1) {
      slot = (slot + 1) % 9
    }
    used.add(slot)
    return {
      id: `${familyId}:${difficulty}`,
      islandId: familyId,
      x: (slot - 4) * 0.45,
      y: 0.25 + (difficulty % 5) * 0.08,
      z: Math.sin(stableHash([familyId, String(difficulty)]) * 0.00001) * 0.25,
    }
  })
}
