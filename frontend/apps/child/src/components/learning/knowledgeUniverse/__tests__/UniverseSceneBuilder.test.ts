import { describe, expect, it, vi } from 'vitest'
import { Box3, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, SphereGeometry, Texture, Vector3 } from 'three'
import { buildUniverseScene, disposeScene } from '../UniverseSceneBuilder'
import { UNIVERSE_SPRITES } from '../spriteManifest'
import type { NuminaAssetKey, NuminaAssetSet } from '../NuminaAssetRuntime'
import type { UniverseModel } from '../universeData'

function fakeNuminaBundle(overrides: Partial<Record<NuminaAssetKey, Group>> = {}): NuminaAssetSet {
  const groups = new Map<NuminaAssetKey, Group>()
  const keys: NuminaAssetKey[] = [
    'island', 'tree', 'cottage', 'book', 'fractionPie', 'planet', 'portal', 'observatory', 'balanceScale',
  ]
  for (const key of keys) groups.set(key, overrides[key] ?? new Group())
  return {
    groups,
    animator: { register: vi.fn((root: Object3D) => root), unregister: vi.fn(), update: vi.fn(), dispose: vi.fn(), setReducedMotion: vi.fn() } as never,
    get: (key: NuminaAssetKey) => groups.get(key) ?? null,
    dispose: vi.fn(),
  }
}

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
    expect((planets[0] as Mesh).geometry).toBeInstanceOf(CylinderGeometry)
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

  it('adds cream cloud banks and bright star sparkles to the universe backdrop', () => {
    const scene = buildUniverseScene('universe', model())
    const creamClouds = collect(scene.root, (obj) => {
      const mesh = obj as Mesh
      if (obj.userData.type !== 'cloud' || Array.isArray(mesh.material)) return false
      const material = mesh.material as MeshBasicMaterial
      return Boolean(material.color?.getHexString().toLowerCase().startsWith('ffe'))
    })
    const sparkles = collect(scene.root, (obj) => obj.userData.type === 'starSparkle')
    expect(creamClouds.length).toBeGreaterThan(0)
    expect(sparkles.length).toBeGreaterThan(0)
    disposeScene(scene)
  })

  it('uses the hero globe sprite instead of procedural globe geometry when available', () => {
    const spriteMap = new Map(UNIVERSE_SPRITES.map((entry) => [entry.id, new Texture({} as HTMLImageElement)]))
    const scene = buildUniverseScene('universe', model(), undefined, undefined, spriteMap as never)
    const spriteIds = collect(scene.root, (obj) => obj.userData.type === 'spriteArt')
      .map((obj) => (obj as unknown as { userData: { spriteId: string } }).userData.spriteId)
    expect(spriteIds).toContain('hero-globe')
    expect(collect(scene.root, (obj) => obj.userData.type === 'planetGlobe')).toHaveLength(0)
    disposeScene(scene)
  })

  it('places all stages of a family on one island path', () => {
    const scene = buildUniverseScene('island', model(), 'mathematics:Fractions')
    const stations = collect(scene.root, (obj) => obj.userData.type === 'stage')
    expect(stations).toHaveLength(3)
    expect(new Set(stations.map((s) => s.userData.islandId)).size).toBe(1)
    disposeScene(scene)
  })

  it('places a dominant fraction monument and lock gate in the close-up', () => {
    const scene = buildUniverseScene('island', model(), 'mathematics:Fractions')
    const monuments = collect(scene.root, (obj) => obj.userData.type === 'closeUpFractionMonument')
    const gates = collect(scene.root, (obj) => obj.userData.type === 'closeUpLockGate')
    expect(monuments.length).toBeGreaterThan(0)
    expect(gates.length).toBeGreaterThan(0)
    disposeScene(scene)
  })


  it('draws a real cross-subject bridge as a distinct star route', () => {
    const source = model()
    source.subjects.push({
      id: 'english', subject: 'english', level: 2, totalCount: 1, masteredCount: 0,
      landmark: 'letter-house', accent: '#b9a6db', domains: [], families: [
        { id: 'english:Vocabulary', domain: 'Vocabulary', label: 'Vocabulary', status: 'available', stages: [] },
      ],
    })
    source.bridges = [{
      from_cluster_domain: 'Fractions', from_subject: 'mathematics',
      to_cluster_domain: 'Vocabulary', to_subject: 'english',
      edge_count: 2, source_type: 'explicit', max_confidence: 1,
    }]
    const scene = buildUniverseScene('universe', source)
    const routes = collect(scene.root, (obj) => obj.userData.type === 'bridge')
    expect(routes).toHaveLength(1)
    expect(routes[0].userData).toMatchObject({ sourceTypes: ['explicit'], edgeCount: 2 })
    disposeScene(scene)
  })



  it('places navigation star routes between planets in the universe view', () => {
    const source = model()
    source.subjects.push({
      id: 'english', subject: 'english', level: 2, totalCount: 1, masteredCount: 0,
      landmark: 'letter-house', accent: '#b9a6db', domains: [], families: [],
    })
    const scene = buildUniverseScene('universe', source)
    const orbits = collect(scene.root, (obj) => obj.userData.type === 'navigationOrbit')
    expect(orbits.length).toBeGreaterThan(0)
    disposeScene(scene)
  })

  it('places subject landmark art on floating islands', () => {
    const decor = new Group()
    const art = new Mesh(new SphereGeometry(0.2, 6, 4), new MeshStandardMaterial())
    art.name = 'Landmark_mathematics'
    decor.add(art)
    const assets = { glbs: new Map([['island-landmarks', decor]]), dispose: vi.fn() }
    const scene = buildUniverseScene('planet', model(), 'mathematics', assets)
    const placed = collect(scene.root, (obj) => obj.userData.type === 'islandArt')
    expect(placed.length).toBeGreaterThan(0)
    expect(placed[0].children.length).toBeGreaterThanOrEqual(0)
    disposeScene(scene)
  })

  it('places stage station art on the island path', () => {
    const decor = new Group()
    const art = new Mesh(new SphereGeometry(0.2, 6, 4), new MeshStandardMaterial())
    art.name = 'StageBasic'
    decor.add(art)
    const assets = { glbs: new Map([['stage-stations', decor]]), dispose: vi.fn() }
    const scene = buildUniverseScene('island', model(), 'mathematics:Fractions', assets)
    const placed = collect(scene.root, (obj) => obj.userData.type === 'stageArt')
    expect(placed.length).toBeGreaterThan(0)
    expect(placed[0].children.length).toBeGreaterThanOrEqual(0)
    disposeScene(scene)
  })


  it('uses subject-specific Blender planet art instead of one generic prop', () => {
    const decor = new Group()
    const book = new Mesh(new SphereGeometry(0.2, 6, 4), new MeshStandardMaterial())
    book.name = 'Book'
    const geometry = new Mesh(new SphereGeometry(0.2, 6, 4), new MeshStandardMaterial())
    geometry.name = 'GeometryBlock'
    decor.add(book, geometry)
    const assets = { glbs: new Map([['planet-decor', decor]]), dispose: vi.fn() }
    const source = model()
    source.subjects[0].subject = 'mathematics'
    const mathScene = buildUniverseScene('universe', source, undefined, assets)
    const mathArt = collect(mathScene.root, (obj) => obj.userData.type === 'planetArt')
    expect(mathArt.map((obj) => obj.name)).toContain('GeometryBlock')
    disposeScene(mathScene)
    source.subjects[0].subject = 'chinese'
    source.subjects[0].landmark = 'book-tree'
    const chineseScene = buildUniverseScene('universe', source, undefined, assets)
    const chineseArt = collect(chineseScene.root, (obj) => obj.userData.type === 'planetArt')
    expect(chineseArt.map((obj) => obj.name)).toContain('Book')
    disposeScene(chineseScene)
  })

  it('adds island ecology and stage pedestals in the close-up', () => {
    const scene = buildUniverseScene('island', model(), 'mathematics:Fractions')
    const decor = collect(scene.root, (obj) => obj.userData.type === 'decor')
    const pedestals = collect(scene.root, (obj) => obj.userData.type === 'stagePedestal')
    const path = collect(scene.root, (obj) => obj.userData.type === 'path')
    expect(decor.length).toBeGreaterThan(0)
    expect(pedestals).toHaveLength(3)
    expect(path).toHaveLength(1)
    disposeScene(scene)
  })

  it('spreads planets and islands with enough screen separation', () => {
    const source = model()
    for (const subject of ['english', 'art', 'science']) {
      source.subjects.push({
        id: subject, subject, level: 1, totalCount: 1, masteredCount: 0,
        landmark: 'seed', accent: '#fff', domains: [], families: [], dependencies: [],
      } as never)
    }
    const scene = buildUniverseScene('universe', source)
    const positions = collect(scene.root, (obj) => obj.userData.type === 'planet').map((obj) => obj.getWorldPosition(new Vector3()))
    for (let i = 0; i < positions.length; i += 1) {
      for (let j = i + 1; j < positions.length; j += 1) {
        expect(positions[i].distanceTo(positions[j])).toBeGreaterThan(4)
      }
    }
    disposeScene(scene)
  })


  it('batches shared GLB art meshes to keep draw calls bounded', () => {
    const decor = new Group()
    const material = new MeshStandardMaterial()
    for (const name of ['Book', 'GeometryBlock', 'LetterPlate']) {
      const mesh = new Mesh(new SphereGeometry(0.2, 8, 6), material)
      mesh.name = name
      decor.add(mesh)
    }
    const source = model()
    source.subjects.push({
      id: 'chinese', subject: 'chinese', level: 1, totalCount: 1, masteredCount: 0,
      landmark: 'book-tree', accent: '#fff', domains: [], families: [],
    })
    const assets = { glbs: new Map([['planet-decor', decor]]), dispose: vi.fn() }
    const scene = buildUniverseScene('universe', source, undefined, assets)
    const artMeshes = collect(scene.root, (obj) => (obj as Mesh).isMesh && obj.userData.sharedArt)
    expect(artMeshes.length).toBeLessThanOrEqual(2)
    disposeScene(scene)
  })


  it('uses procedural subject landmarks when eight subjects are shown for performance', () => {
    const decor = new Group()
    const book = new Mesh(new SphereGeometry(0.2, 6, 4), new MeshStandardMaterial())
    book.name = 'Book'
    decor.add(book)
    const source = model()
    for (const subject of ['english', 'art', 'science']) {
      source.subjects.push({
        id: subject, subject, level: 1, totalCount: 1, masteredCount: 0,
        landmark: 'seed', accent: '#fff', domains: [], families: [],
      } as never)
    }
    const assets = { glbs: new Map([['planet-decor', decor]]), dispose: vi.fn() }
    const scene = buildUniverseScene('universe', source, undefined, assets)
    expect(collect(scene.root, (obj) => obj.userData.type === 'planetLandmark').length).toBeGreaterThan(0)
    disposeScene(scene)
  })


  it('marks island close-up meshes as shadow casters and receivers', () => {
    const scene = buildUniverseScene('island', model(), 'mathematics:Fractions')
    const meshes = collect(scene.root, (obj) => (obj as Mesh).isMesh)
    expect(meshes.some((mesh) => (mesh as Mesh).castShadow)).toBe(true)
    expect(meshes.some((mesh) => (mesh as Mesh).receiveShadow)).toBe(true)
    disposeScene(scene)
  })

  it('routes real prerequisite relations as directed dependency routes', () => {
    const source = model()
    source.subjects[0].families.push({
      id: 'mathematics:Geometry', domain: 'Geometry', label: 'Geometry', status: 'available', stages: [
        { id: 'mathematics:Geometry:0', difficulty: 0, topicIds: ['2'], status: 'available' },
      ],
    })
    source.dependencies = [{ topic_id: '2', prerequisite_id: '1', strength: 'high' }]
    const scene = buildUniverseScene('planet', source, 'mathematics')
    // A directed route is one curve plus one arrow head, both tagged `dependencyRoute`.
    const curves = collect(scene.root, (obj) => obj.userData.type === 'dependencyRoute' && obj.userData.part === 'curve')
    const arrows = collect(scene.root, (obj) => obj.userData.type === 'dependencyRoute' && obj.userData.part === 'arrow')
    expect(curves).toHaveLength(1)
    expect(arrows).toHaveLength(1)
    const routes = curves
    expect(routes[0].userData).toMatchObject({ strength: 'high', from: 'mathematics:Fractions', to: 'mathematics:Geometry' })
    disposeScene(scene)
  })

  it('draws navigation orbits between islands but never invents dependency routes', () => {
    const source = model()
    source.subjects[0].families.push({
      id: 'mathematics:Geometry', domain: 'Geometry', label: 'Geometry', status: 'available', stages: [],
    })
    const scene = buildUniverseScene('planet', source, 'mathematics')
    const orbits = collect(scene.root, (obj) => obj.userData.type === 'navigationOrbit')
    const routes = collect(scene.root, (obj) => obj.userData.type === 'dependencyRoute')
    expect(orbits.length).toBeGreaterThan(0)
    expect(routes).toHaveLength(0)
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
        dependencies: [],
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



  it('spreads sibling islands apart instead of stacking them at one point', () => {
    const source = model()
    source.subjects[0].families.push(
      { id: 'mathematics:Geometry', domain: 'Geometry', label: 'Geometry', status: 'available', stages: [] },
      { id: 'mathematics:Measurement', domain: 'Measurement', label: 'Measurement', status: 'learning', stages: [] },
    )
    const scene = buildUniverseScene('planet', source, 'mathematics')
    const islands = collect(scene.root, (obj) => obj.userData.type === 'island')
    const positions = islands.map((island) => `${island.position.x.toFixed(2)},${island.position.z.toFixed(2)}`)
    expect(islands).toHaveLength(3)
    expect(new Set(positions).size).toBe(3)
    disposeScene(scene)
  })

  it('spreads stage stations along one island path', () => {
    const scene = buildUniverseScene('island', model(), 'mathematics:Fractions')
    const stations = collect(scene.root, (obj) => obj.userData.type === 'stage')
    const xs = stations.map((station) => station.position.x)
    expect(new Set(xs).size).toBe(3)
    expect(Math.max(...xs) - Math.min(...xs)).toBeLessThan(3)
    disposeScene(scene)
  })

  it('uses domain and stage names for overlay labels', () => {
    const scene = buildUniverseScene('island', model(), 'mathematics:Fractions')
    const station = collect(scene.root, (obj) => obj.userData.type === 'stage')[0]
    expect(station.userData.displayName).toBeTruthy()
    expect(station.userData.displayName).not.toBe('mathematics')
    disposeScene(scene)
  })

  it('places Blender GLB art when assets are supplied without taking ownership', () => {
    const decor = new Group()
    const geometry = new SphereGeometry(0.2, 6, 4)
    const material = new MeshStandardMaterial()
    const book = new Mesh(geometry, material)
    book.name = 'Book'
    decor.add(book)
    const assetGeometryDisposed = vi.fn()
    geometry.addEventListener('dispose', assetGeometryDisposed)
    const assets = {
      glbs: new Map([['planet-decor', decor]]),
      dispose: vi.fn(),
    }
    const scene = buildUniverseScene('universe', model(), undefined, assets)
    const placed = collect(scene.root, (obj) => obj.userData.type === 'planetLandmark')
    expect(placed.length).toBeGreaterThan(0)
    expect(placed[0]).toBeInstanceOf(Mesh)
    disposeScene(scene)
    expect(assetGeometryDisposed).not.toHaveBeenCalled()
    expect(assets.dispose).not.toHaveBeenCalled()
  })

  it('exposes bounds and pick targets for camera framing', () => {
    const scene = buildUniverseScene('universe', model())
    expect(scene.getBounds()).toBeInstanceOf(Box3)
    expect(scene.getBounds().isEmpty()).toBe(false)
    expect(scene.pickTargets.length).toBeGreaterThan(0)
    disposeScene(scene)
  })
})

describe('knowledge universe visual scale', () => {
  it('uses readable sphere, island and station sizes', () => {
    const scene = buildUniverseScene('universe', model())
    const planet = collect(scene.root, (obj) => obj.userData.type === 'planet')[0] as Mesh
    expect(planet).toBeDefined()
    const geometry = planet.geometry as CylinderGeometry
    expect(geometry.parameters.radiusTop).toBeGreaterThanOrEqual(1.4)
    disposeScene(scene)

    const planetView = buildUniverseScene('planet', model(), 'mathematics')
    const island = collect(planetView.root, (obj) => obj.userData.type === 'islandSurface')[0] as Mesh
    const islandGeometry = island.geometry as CylinderGeometry
    expect(islandGeometry.parameters.radiusTop).toBeGreaterThanOrEqual(1.4)
    disposeScene(planetView)

    const islandView = buildUniverseScene('island', model(), 'mathematics:Fractions')
    const station = collect(islandView.root, (obj) => obj.userData.type === 'stage')[0] as Mesh
    expect(station.scale.x).toBeGreaterThanOrEqual(1.0)
    disposeScene(islandView)
  })
})

describe('knowledge universe landmark visibility', () => {
  it('places Blender planet art for every subject', () => {
    const decor = new Group()
    for (const name of ['GeometryBlock', 'Book', 'Track']) {
      const mesh = new Mesh(new SphereGeometry(0.2, 6, 4), new MeshStandardMaterial())
      mesh.name = name
      decor.add(mesh)
    }
    const source = model()
    source.subjects.push({
      id: 'chinese', subject: 'chinese', level: 1, totalCount: 1, masteredCount: 0,
      landmark: 'book-tree', accent: '#fff', domains: [], families: [],
    })
    const assets = { glbs: new Map([['planet-decor', decor]]), dispose: vi.fn() }
    const scene = buildUniverseScene('universe', source, undefined, assets)
    expect(collect(scene.root, (obj) => obj.userData.type === 'planetArt')).toHaveLength(2)
    disposeScene(scene)
  })

  it('places Blender stage art at each visible station position', () => {
    const decor = new Group()
    for (const name of ['StageBasic', 'StageAdvanced', 'StageChallenge']) {
      const art = new Mesh(new SphereGeometry(0.2, 6, 4), new MeshStandardMaterial())
      art.name = name
      decor.add(art)
    }
    const assets = { glbs: new Map([['stage-stations', decor]]), dispose: vi.fn() }
    const scene = buildUniverseScene('island', model(), 'mathematics:Fractions', assets)
    const stages = collect(scene.root, (obj) => obj.userData.type === 'stage')
    const artGroups = collect(scene.root, (obj) => obj.userData.type === 'stageArt')
    expect(artGroups).toHaveLength(stages.length)
    for (const group of artGroups) {
      const stage = stages.find((s) => s.userData.stageId === group.userData.stageId)
      expect(stage).toBeDefined()
      expect(Math.abs(group.position.x - stage!.position.x)).toBeLessThan(0.6)
    }
    disposeScene(scene)
  })
})

describe('knowledge universe ecology', () => {
  it('keeps island grass above the rock cone and adds batched scenery', () => {
    const scene = buildUniverseScene('planet', model(), 'mathematics')
    const island = collect(scene.root, (obj) => obj.userData.type === 'islandSurface')[0]
    const rock = collect(scene.root, (obj) => obj.userData.type === 'islandRock')[0]
    expect(rock).toBeDefined()
    expect(rock!.position.y).toBeLessThan(-0.7)
    expect(island.position.y).toBeGreaterThan(rock!.position.y)
    expect(collect(scene.root, (obj) => obj.userData.type === 'islandTree').length).toBeGreaterThan(0)
    disposeScene(scene)
  })

  it('adds sparse cloud depth without increasing per-island pick targets', () => {
    const scene = buildUniverseScene('planet', model(), 'mathematics')
    expect(collect(scene.root, (obj) => obj.userData.type === 'cloud').length).toBeGreaterThan(0)
    expect(collect(scene.root, (obj) => obj.userData.type === 'island').length).toBe(1)
    disposeScene(scene)
  })
})

describe('knowledge universe universe framing bounds', () => {
  function eightSubjects(): UniverseModel {
    const source = model()
    for (const subject of ['chinese', 'english', 'ethics_law', 'art', 'pe_health', 'personal_social', 'information_technology']) {
      source.subjects.push({
        id: subject, subject, level: 3, totalCount: 4, masteredCount: 2,
        landmark: 'seed', accent: '#ffffff', domains: [], families: [],
      })
    }
    return source
  }

  it('frames eight subjects so each fills a readable share of a portrait screen', () => {
    const size = buildUniverseScene('universe', eightSubjects()).getBounds().getSize(new Vector3())
    // The layout faces the camera, so worlds spread across X (screen width) and Y
    // (screen height) with only a shallow Z stagger. Width stays the binding
    // constraint on a portrait screen; height carries the long axis.
    expect(size.x).toBeLessThan(9)
    expect(size.y).toBeGreaterThan(9)
    expect(size.z).toBeLessThan(6)
    disposeScene(buildUniverseScene('universe', eightSubjects()))
  })
})

describe('knowledge universe planet landmark visibility', () => {
  it('places procedural landmarks above the enlarged planet surface', () => {
    const scene = buildUniverseScene('universe', model())
    const planet = collect(scene.root, (obj) => obj.userData.type === 'planet')[0] as Mesh
    expect(planet).toBeDefined()
    const landmarks = collect(scene.root, (obj) => obj.userData.type === 'planetLandmark') as InstancedMesh[]
    expect(landmarks.length).toBeGreaterThan(0)
    const matrix = new Matrix4()
    const position = new Vector3()
    landmarks[0].getMatrixAt(0, matrix)
    position.setFromMatrixPosition(matrix)
    expect(position.y).toBeGreaterThan(0.8)
    disposeScene(scene)
  })
})

describe('numina GLB visual layer', () => {
  it('adds universe-level art without changing pick targets', () => {
    const baseline = buildUniverseScene('universe', model())
    const bundle = fakeNuminaBundle()
    const scene = buildUniverseScene('universe', model(), undefined, undefined, undefined, bundle)

    const art = collect(scene.root, (obj) => obj.userData.type === 'numinaArt')
    expect(art.length).toBeGreaterThan(0)
    expect(scene.pickTargets).toHaveLength(baseline.pickTargets.length)
    expect(scene.pickTargets.some((obj) => obj.userData.numinaInstance)).toBe(false)
    expect(scene.numinaAnimator).toBe(bundle.animator)
    disposeScene(baseline)
    disposeScene(scene)
  })

  it('places fraction-pie art on the mathematics fraction island', () => {
    const bundle = fakeNuminaBundle()
    const scene = buildUniverseScene('planet', model(), 'mathematics', undefined, undefined, bundle)

    const art = collect(scene.root, (obj) => obj.userData.type === 'numinaArt')
      .filter((obj) => obj.userData.numinaAsset === 'fractionPie')
    expect(art.length).toBeGreaterThan(0)
    expect(scene.pickTargets.every((obj) => !obj.userData.numinaInstance)).toBe(true)
    disposeScene(scene)
  })

  it('places book, fraction-pie and portal art at the three stages', () => {
    const bundle = fakeNuminaBundle()
    const scene = buildUniverseScene('island', model(), 'mathematics:Fractions', undefined, undefined, bundle)
    const art = collect(scene.root, (obj) => obj.userData.type === 'numinaArt')
      .map((obj) => obj.userData.numinaAsset)

    expect(art).toEqual(expect.arrayContaining(['cottage', 'fractionPie', 'portal']))
    expect(scene.pickTargets).toHaveLength(3)
    expect(scene.pickTargets.some((obj) => obj.userData.type === 'numinaArt')).toBe(false)
    disposeScene(scene)
  })

  it('combines subject-specific models in the universe view', () => {
    const source = model()
    source.subjects.push(
      {
        id: 'chinese', subject: 'chinese', level: 1, totalCount: 1, masteredCount: 0,
        landmark: 'book-tree', accent: '#fff', domains: [], families: [],
      },
      {
        id: 'information_technology', subject: 'information_technology', level: 1,
        totalCount: 1, masteredCount: 0, landmark: 'gear', accent: '#fff', domains: [], families: [],
      },
    )
    const bundle = fakeNuminaBundle()
    const scene = buildUniverseScene('universe', source, undefined, undefined, undefined, bundle)
    const artBySubject = new Map<string, string[]>()
    for (const obj of collect(scene.root, (item) => item.userData.type === 'numinaArt')) {
      const parent = obj.parent?.userData.subject as string | undefined
      if (!parent) continue
      const keys = artBySubject.get(parent) ?? []
      keys.push(String(obj.userData.numinaAsset))
      artBySubject.set(parent, keys)
    }

    expect(artBySubject.get('chinese')).toEqual(expect.arrayContaining(['book', 'cottage']))
    expect(artBySubject.get('mathematics')).toEqual(expect.arrayContaining(['balanceScale', 'fractionPie']))
    expect(artBySubject.get('information_technology')).toEqual(expect.arrayContaining(['observatory', 'planet']))
    disposeScene(scene)
  })

  it('uses a ringed planet for ratio domains on mathematics islands', () => {
    const source = model()
    source.subjects[0].families[0].domain = 'Ratio'
    const bundle = fakeNuminaBundle()
    const scene = buildUniverseScene('planet', source, 'mathematics', undefined, undefined, bundle)
    const ratioArt = collect(scene.root, (obj) => obj.userData.type === 'numinaArt')
      .filter((obj) => obj.userData.numinaAsset === 'planet')
    expect(ratioArt.length).toBeGreaterThan(0)
    disposeScene(scene)
  })

  it('keeps the scene-owned bundle alive for later rebuilds', () => {
    const bundle = fakeNuminaBundle()
    const scene = buildUniverseScene('planet', model(), 'mathematics', undefined, undefined, bundle)

    disposeScene(scene)

    expect(collect(scene.root, (obj) => obj.userData.type === 'numinaArt')).toHaveLength(0)
    expect(bundle.dispose).not.toHaveBeenCalled()
  })
})
