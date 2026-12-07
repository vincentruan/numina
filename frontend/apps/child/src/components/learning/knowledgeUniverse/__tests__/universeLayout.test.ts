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
    dependencies: [],
  }
}

describe('stableHash', () => {
  it('is independent of input order', () => {
    expect(stableHash(['a', 'b'])).toBe(stableHash(['b', 'a']))
  })
})

describe('layoutUniverse', () => {
  it('keeps existing islands stable when a domain is added', () => {
    const before = layoutPlanet('mathematics', [
      { id: 'math:fractions', domain: 'Fractions', topicCount: 1 },
      { id: 'math:geometry', domain: 'Geometry', topicCount: 1 },
    ])
    const after = layoutPlanet('mathematics', [
      { id: 'math:fractions', domain: 'Fractions', topicCount: 1 },
      { id: 'math:geometry', domain: 'Geometry', topicCount: 1 },
      { id: 'math:algebra', domain: 'Algebra', topicCount: 1 },
    ])
    const byId = new Map(before.map((node) => [node.id, node]))
    for (const node of after.filter((item) => byId.has(item.id))) {
      expect(node.x).toBeCloseTo(byId.get(node.id)!.x, 6)
      expect(node.z).toBeCloseTo(byId.get(node.id)!.z, 6)
    }
  })

  it('keeps existing stage stations stable when a difficulty is added', () => {
    const before = layoutIsland('math:fractions', [1, 2])
    const after = layoutIsland('math:fractions', [1, 2, 3])
    expect(after[0].x).toBeCloseTo(before[0].x, 6)
    expect(after[1].x).toBeCloseTo(before[1].x, 6)
  })

  it('keeps existing planets stable when a new subject is added', () => {
    const before = layoutUniverse(model(['mathematics', 'english']).subjects)
    const after = layoutUniverse(model(['mathematics', 'english', 'science']).subjects)
    const byId = new Map(before.map((node) => [node.id, node]))
    for (const node of after.filter((item) => byId.has(item.id))) {
      expect(node.x).toBeCloseTo(byId.get(node.id)!.x, 6)
      expect(node.z).toBeCloseTo(byId.get(node.id)!.z, 6)
    }
  })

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


  it('scatters subjects inside the viewing disc instead of a single ring', () => {
    const nodes = layoutUniverse(model([
      'chinese', 'mathematics', 'english', 'ethics_law',
      'art', 'pe_health', 'personal_social', 'information_technology',
    ]).subjects)
    const radii = nodes.map((node) => Math.hypot(node.x, node.z))
    expect(new Set(nodes.map((node) => `${node.x.toFixed(2)},${node.z.toFixed(2)}`)).size).toBe(8)
    expect(Math.min(...radii)).toBeLessThan(5.5)
    expect(Math.max(...radii)).toBeLessThan(7)
    const xs = nodes.map((node) => node.x)
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(9)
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
    const xs = nodes.map((node) => node.x)
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(6)
    expect(new Set(nodes.map((n) => n.id)).size).toBe(7)
  })

  it('keeps stage stations on one island path', () => {
    const nodes = layoutIsland('math:fractions', [1, 2, 3])
    expect(nodes).toHaveLength(3)
    expect(new Set(nodes.map((n) => n.islandId)).size).toBe(1)
    expect(nodes[0].x).toBeLessThan(nodes[2].x)
    expect(Math.abs(nodes[2].x - nodes[0].x)).toBeLessThan(2)
  })
})
