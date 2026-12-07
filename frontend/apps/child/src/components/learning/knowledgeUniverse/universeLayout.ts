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

export function layoutUniverse(subjects: UniverseSubjectLayout[]): SceneNodePosition[] {
  const sorted = [...subjects]
  return sorted.map((subject) => {
    const angle = angleFromId(subject.id, 'universe')
    const radius = 8 + Math.min(6, subject.totalCount * 0.03)
    return {
      id: subject.id,
      x: Math.cos(angle) * radius,
      y: Math.sin(stableHash([subject.id, 'height']) * 0.0001) * 0.9,
      z: Math.sin(angle) * radius,
    }
  })
}

export function layoutPlanet(subject: string, families: PlanetFamilyLayout[]): SceneNodePosition[] {
  const sorted = [...families].sort((a, b) => a.id.localeCompare(b.id))
  return sorted.map((family, index) => {
    const angle = (index / Math.max(1, sorted.length)) * Math.PI * 2 + angleFromId(family.id, subject) * 0.04
    const radius = 5.2 + (stableHash([family.id, 'radius']) % 100) / 100
    return {
      id: family.id,
      x: Math.cos(angle) * radius,
      y: Math.sin(stableHash([family.id, 'height']) * 0.0001) * 0.5,
      z: Math.sin(angle) * radius,
      main: index < 6,
    }
  })
}

export function layoutIsland(familyId: string, difficulties: number[]): SceneNodePosition[] {
  const sorted = [...new Set(difficulties)].sort((a, b) => a - b)
  return sorted.map((difficulty, index) => ({
    id: `${familyId}:${difficulty}`,
    islandId: familyId,
    x: (index - (sorted.length - 1) / 2) * 1.6,
    y: 0.25 + index * 0.08,
    z: Math.sin(stableHash([familyId, String(difficulty)]) * 0.00001) * 0.25,
  }))
}
