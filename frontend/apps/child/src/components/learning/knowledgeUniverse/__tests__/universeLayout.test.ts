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


  it('packs eight subjects into a narrow portrait grid with no overlapping worlds', () => {
    const nodes = layoutUniverse(model([
      'chinese', 'mathematics', 'english', 'ethics_law',
      'art', 'pe_health', 'personal_social', 'information_technology',
    ]).subjects)
    expect(new Set(nodes.map((node) => `${node.x.toFixed(2)},${node.y.toFixed(2)}`)).size).toBe(8)
    const xs = nodes.map((node) => node.x)
    const ys = nodes.map((node) => node.y)
    const zs = nodes.map((node) => node.z)
    // The constellation faces the camera: narrow in X, tall in Y, shallow in Z, so a
    // portrait camera stays close to the worlds instead of backing away.
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(9)
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(10)
    expect(Math.max(...zs) - Math.min(...zs)).toBeLessThan(6)
    // Separation is measured in the plane the camera actually sees.
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        expect(Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y)).toBeGreaterThanOrEqual(3.8)
      }
    }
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
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(10)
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
