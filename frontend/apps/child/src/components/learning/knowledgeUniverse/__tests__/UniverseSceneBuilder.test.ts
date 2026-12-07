import { describe, expect, it } from 'vitest'
import { Box3, Mesh, MeshStandardMaterial, Object3D, SphereGeometry } from 'three'
import { buildUniverseScene, disposeScene } from '../UniverseSceneBuilder'
import type { UniverseModel } from '../universeData'

function model(): UniverseModel {
  return {
    subjects: [
      {
        id: 'mathematics', subject: 'mathematics', level: 4, totalCount: 10, masteredCount: 4,
        landmark: 'geometry', accent: '#79b7d6',
        domains: [],
        families: [
          { id: 'mathematics:Fractions', domain: 'Fractions', label: 'Fractions', status: 'review', stages: [
            { id: 'mathematics:Fractions:1', difficulty: 1, topicIds: ['1'], status: 'mastered' },
            { id: 'mathematics:Fractions:2', difficulty: 2, topicIds: ['2'], status: 'learning' },
            { id: 'mathematics:Fractions:3', difficulty: 3, topicIds: ['3'], status: 'available' },
          ] },
        ],
      },
    ],
    bridges: [],
  }
}

function collect(root: Object3D, predicate: (obj: Object3D) => boolean): Object3D[] {
  const found: Object3D[] = []
  root.traverse((obj) => { if (predicate(obj)) found.push(obj) })
  return found
}

describe('buildUniverseScene', () => {
  it('creates one sphere planet per subject with landmark metadata', () => {
    const scene = buildUniverseScene('universe', model())
    const planets = collect(scene.root, (obj) => obj.userData.type === 'planet')
    expect(planets).toHaveLength(1)
    expect(planets[0].userData).toMatchObject({ subject: 'mathematics', landmark: 'geometry' })
    expect((planets[0] as Mesh).geometry).toBeInstanceOf(SphereGeometry)
    disposeScene(scene)
  })

  it('creates a floating island per family with no shared base platform', () => {
    const scene = buildUniverseScene('planet', model(), 'mathematics')
    const islands = collect(scene.root, (obj) => obj.userData.type === 'island')
    expect(islands).toHaveLength(1)
    expect(collect(scene.root, (obj) => obj.userData.type === 'basePlatform')).toHaveLength(0)
    expect(islands[0].position.y).not.toBe(0)
    disposeScene(scene)
  })

  it('places all stages of a family on one island path', () => {
    const scene = buildUniverseScene('island', model(), 'mathematics:Fractions')
    const stations = collect(scene.root, (obj) => obj.userData.type === 'stage')
    expect(stations).toHaveLength(3)
    expect(new Set(stations.map((s) => s.userData.islandId)).size).toBe(1)
    disposeScene(scene)
  })

  it('distinguishes all five states with both shape and light metadata', () => {
    const source = model()
    source.subjects[0].families[0].status = 'locked'
    const sample = { ...source.subjects[0].families[0] }
    const states = ['mastered', 'learning', 'available', 'review', 'locked'] as const
    const variants = new Map<string, UniverseModel>()
    for (const state of states) {
      variants.set(state, {
        subjects: [{ ...source.subjects[0], families: [{ ...sample, status: state, stages: [] }] }],
        bridges: [],
      })
    }
    const signatures = states.map((state) => {
      const scene = buildUniverseScene('planet', variants.get(state)!, 'mathematics')
      const island = collect(scene.root, (obj) => obj.userData.type === 'island')[0]
      const signature = `${island.userData.visualState}|${island.userData.shape}|${island.userData.glowColor}`
      disposeScene(scene)
      return signature
    })
    expect(new Set(signatures).size).toBe(5)
  })

  it('releases geometries, materials and textures when disposed', () => {
    const scene = buildUniverseScene('universe', model())
    const mesh = collect(scene.root, (obj) => obj instanceof Mesh)[0] as Mesh
    const geometry = mesh.geometry
    const material = mesh.material as MeshStandardMaterial
    let disposed = 0
    geometry.addEventListener('dispose', () => { disposed += 1 })
    material.addEventListener('dispose', () => { disposed += 1 })
    disposeScene(scene)
    expect(disposed).toBe(2)
    expect(scene.pickTargets).toHaveLength(0)
  })

  it('exposes bounds and pick targets for camera framing', () => {
    const scene = buildUniverseScene('universe', model())
    expect(scene.getBounds()).toBeInstanceOf(Box3)
    expect(scene.getBounds().isEmpty()).toBe(false)
    expect(scene.pickTargets.length).toBeGreaterThan(0)
    disposeScene(scene)
  })
})
