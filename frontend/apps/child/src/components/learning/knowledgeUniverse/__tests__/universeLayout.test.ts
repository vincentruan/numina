import { describe, expect, it } from 'vitest'
import { layoutIsland, layoutPlanet, layoutUniverse, stableHash } from '../universeLayout'
import type { UniverseModel } from '../universeData'

function model(subjects: string[]): UniverseModel {
  return {
    subjects: subjects.map((subject) => ({
      id: subject,
      subject,
      level: 1,
      totalCount: 2,
      masteredCount: 0,
      domains: [],
      families: [],
      landmark: 'seed',
      accent: '#b9a6db',
    })),
    bridges: [],
  }
}

describe('stableHash', () => {
  it('is independent of input order', () => {
    expect(stableHash(['a', 'b'])).toBe(stableHash(['b', 'a']))
  })
})

describe('layoutUniverse', () => {
  it('keeps positions stable when subjects are reordered', () => {
    const original = layoutUniverse(model(['mathematics', 'english']).subjects)
    const reordered = layoutUniverse(model(['english', 'mathematics']).subjects)
    const byId = new Map(original.map((node) => [node.id, node]))
    for (const node of reordered) {
      expect(node.x).toBeCloseTo(byId.get(node.id)!.x, 6)
      expect(node.z).toBeCloseTo(byId.get(node.id)!.z, 6)
    }
  })

  it('adds a planet without moving existing planets', () => {
    const original = layoutUniverse(model(['mathematics', 'english']).subjects)
    const expanded = layoutUniverse(model(['mathematics', 'english', 'science']).subjects)
    const byId = new Map(original.map((node) => [node.id, node]))
    for (const node of expanded.filter((n) => byId.has(n.id))) {
      expect(node.x).toBeCloseTo(byId.get(node.id)!.x, 6)
      expect(node.z).toBeCloseTo(byId.get(node.id)!.z, 6)
    }
  })
})

describe('layoutPlanet and layoutIsland', () => {
  it('positions four to six main islands with deterministic ids', () => {
    const nodes = layoutPlanet('mathematics', [
      { id: 'math:fractions', domain: 'Fractions', topicCount: 4 },
      { id: 'math:geometry', domain: 'Geometry', topicCount: 4 },
      { id: 'math:measurement', domain: 'Measurement', topicCount: 4 },
      { id: 'math:algebra', domain: 'Algebra', topicCount: 4 },
      { id: 'math:data', domain: 'Data', topicCount: 4 },
      { id: 'math:ratio', domain: 'Ratio', topicCount: 4 },
      { id: 'math:probability', domain: 'Probability', topicCount: 4 },
    ])
    expect(nodes).toHaveLength(7)
    expect(nodes.filter((n) => n.main)).toHaveLength(6)
    expect(new Set(nodes.map((n) => n.id)).size).toBe(7)
  })

  it('keeps stage stations on one island path', () => {
    const nodes = layoutIsland('math:fractions', [1, 2, 3])
    expect(nodes).toHaveLength(3)
    expect(new Set(nodes.map((n) => n.islandId)).size).toBe(1)
    expect(nodes[0].x).toBeLessThan(nodes[2].x)
  })
})
