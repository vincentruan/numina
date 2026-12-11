import { describe, expect, it, vi } from 'vitest'
import { Group, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, SphereGeometry } from 'three'
import { buildUniverseScene, disposeScene } from '../UniverseSceneBuilder'
import { UNIVERSE_SPRITES } from '../spriteManifest'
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
    dependencies: [],
  }
}

function kit(): Group {
  const group = new Group()
  for (const prefix of [
    'Subject_mathematics_Base', 'Domain_Fractions_Base',
    'CloseUp_Cottage_Base', 'CloseUp_Dome_Base', 'CloseUp_Gate_Base', 'CloseUp_FractionMonument_Base',
  ]) {
    const mesh = new Mesh(new SphereGeometry(0.2, 6, 4), new MeshStandardMaterial())
    mesh.name = prefix
    group.add(mesh)
  }
  return group
}

function sprites(): Map<string, { isTexture: true }> {
  return new Map(UNIVERSE_SPRITES.map((entry) => [entry.id, { isTexture: true } as { isTexture: true }]))
}

function collect(root: Group, type: string) {
  const found: unknown[] = []
  root.traverse((obj) => { if (obj.userData.type === type) found.push(obj) })
  return found
}

describe('prerendered sprite integration', () => {
  it('does not apply a second tone map to prerendered sprite colors', () => {
    const assets = { glbs: new Map([['landmark-kit', kit()]]), dispose: vi.fn() }
    const scene = buildUniverseScene('universe', model(), undefined, assets, sprites() as never)
    const plane = collect(scene.root, 'spriteArt')[0] as { material: { toneMapped: boolean } }
    expect(plane.material.toneMapped).toBe(false)
    disposeScene(scene)
  })

  it('renders the shared monument sprite for non-fraction domains without kit art', () => {
    const source = model()
    source.subjects[0].families[0].domain = 'Geometry'
    const scene = buildUniverseScene('island', source, 'mathematics:Fractions', undefined, sprites() as never)
    const planeIds = collect(scene.root, 'spriteArt').map((plane) => (plane as { userData: { spriteId: string } }).userData.spriteId)
    expect(planeIds).toContain('closeup-monument')
    expect(collect(scene.root, 'closeUpFractionMonument')).toHaveLength(0)
    disposeScene(scene)
  })

  it('keeps sprite quads facing the camera during orbit', () => {
    const assets = { glbs: new Map([['landmark-kit', kit()]]), dispose: vi.fn() }
    const scene = buildUniverseScene('universe', model(), undefined, assets, sprites() as never)
    const plane = collect(scene.root, 'spriteArt')[0] as {
      onBeforeRender: (renderer: unknown, scene: unknown, camera: unknown, geometry: unknown, material: unknown, group: unknown) => void
      quaternion: { equals: (other: unknown) => boolean }
    }
    const camera = new PerspectiveCamera()
    camera.quaternion.set(0, 0.7071, 0, 0.7071)
    plane.onBeforeRender(null, null, camera, null, null, null)
    expect(plane.quaternion.equals(camera.quaternion)).toBe(true)
    disposeScene(scene)
  })

  it('uses standalone subject icons only on the hero globe', () => {
    const source = model()
    source.subjects.push({
      id: 'chinese', subject: 'chinese', level: 3, totalCount: 4, masteredCount: 2,
      landmark: 'book-tree', accent: '#fff', domains: [], families: [],
    })
    const scene = buildUniverseScene('universe', source, undefined, undefined, sprites() as never)
    const ids = collect(scene.root, 'spriteArt').map((plane) => (plane as { userData: { spriteId: string } }).userData.spriteId)
    expect(ids).toContain('subject-symbol-mathematics')
    expect(ids).not.toContain('subject-symbol-chinese')
    disposeScene(scene)
  })

  it('uses dedicated hero globe and subject symbol sprites on the hero planet', () => {
    const scene = buildUniverseScene('universe', model(), undefined, undefined, sprites() as never)
    const ids = collect(scene.root, 'spriteArt').map((plane) => (plane as { userData: { spriteId: string } }).userData.spriteId)
    expect(ids).toContain('hero-globe')
    expect(ids).toContain('subject-symbol-mathematics')
    expect(collect(scene.root, 'planetGlobe')).toHaveLength(0)
    disposeScene(scene)
  })

  it('keeps the hero globe and its math badge distinct from the world art', () => {
    const scene = buildUniverseScene('universe', model(), undefined, undefined, sprites() as never)
    const planes = collect(scene.root, 'spriteArt') as Array<{
      userData: { spriteId: string }
      position: { x: number; y: number }
      geometry: { parameters: { width: number; height: number } }
    }>
    const hero = planes.find((plane) => plane.userData.spriteId === 'hero-globe')!
    const badge = planes.find((plane) => plane.userData.spriteId === 'subject-symbol-mathematics')!
    expect(hero.geometry.parameters.width).toBeLessThan(5.2)
    expect(badge.position.y).toBeGreaterThan(1.6)
    expect(badge.position.y).toBeLessThan(2.2)
    expect(badge.position.x).toBeGreaterThan(-0.5)
    expect(badge.geometry.parameters.width).toBeLessThan(3.0)
    disposeScene(scene)
  })

  it('falls back to real-time hero globe geometry when the hero sprite is unavailable', () => {
    const partial = new Map(sprites())
    partial.delete('hero-globe')
    partial.delete('subject-symbol-mathematics')
    const scene = buildUniverseScene('universe', model(), undefined, undefined, partial as never)
    expect(collect(scene.root, 'planetGlobe').length).toBeGreaterThan(0)
    disposeScene(scene)
  })

  it('replaces planet kit art with billboards while preserving pick colliders', () => {
    const assets = { glbs: new Map([['landmark-kit', kit()]]), dispose: vi.fn() }
    const scene = buildUniverseScene('universe', model(), undefined, assets, sprites() as never)
    const planes = collect(scene.root, 'spriteArt')
    expect(planes).toHaveLength(3)
    expect(collect(scene.root, 'planetKitArt')).toHaveLength(0)
    expect(collect(scene.root, 'planet')).toHaveLength(1)
    expect(scene.pickTargets).toHaveLength(1)
    disposeScene(scene)
  })

  it('replaces domain landmark art with one billboard on each planet-view island', () => {
    const assets = { glbs: new Map([['landmark-kit', kit()]]), dispose: vi.fn() }
    const scene = buildUniverseScene('planet', model(), 'mathematics', assets, sprites() as never)
    expect(collect(scene.root, 'spriteArt')).toHaveLength(1)
    expect(collect(scene.root, 'domainLandmarkArt')).toHaveLength(0)
    expect(scene.pickTargets).toHaveLength(1)
    disposeScene(scene)
  })

  it('replaces close-up landmark art with billboards while keeping stage pick targets', () => {
    const assets = { glbs: new Map([['landmark-kit', kit()]]), dispose: vi.fn() }
    const scene = buildUniverseScene('island', model(), 'mathematics:Fractions', assets, sprites() as never)
    const planes = collect(scene.root, 'spriteArt') as Array<{ geometry: unknown }>
    expect(planes.length).toBeGreaterThanOrEqual(4)
    expect(planes.every((plane) => plane.geometry instanceof PlaneGeometry)).toBe(true)
    expect(collect(scene.root, 'closeUpLandmarkArt')).toHaveLength(0)
    expect(collect(scene.root, 'closeUpLockGate')).toHaveLength(0)
    expect(scene.pickTargets).toHaveLength(3)
    disposeScene(scene)
  })
})
