/**
 * Four-level scene builder for My Knowledge Universe.
 *
 * A: one sphere per subject; B: floating domain islands; C: stage stations on
 * one island path. All state signals use shape + glyph + light metadata so the
 * overlay and shaders can distinguish the five learning states without color
 * alone.
 */
import {
  Box3,
  ConeGeometry,
  CylinderGeometry,
  BoxGeometry,
  DoubleSide,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  Mesh,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  DirectionalLight,
  AmbientLight,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  CatmullRomCurve3,
  Vector3,
  LineSegments,
  LineBasicMaterial,
  Float32BufferAttribute,
  BufferGeometry,
  Matrix4,
  type Material,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { layoutIsland, layoutPlanet, layoutUniverse } from './universeLayout'
import type { UniverseModel, UniverseStatus } from './universeData'
import type { UniverseAssetSet } from './UniverseAssets'

export type UniverseSceneLevel = 'universe' | 'planet' | 'island'

export interface UniverseScene {
  root: Group
  pickTargets: Object3D[]
  dispose(): void
  getBounds(): Box3
}

const STATE_STYLE: Record<UniverseStatus, { shape: string; glyph: string; glow: string; saturation: number }> = {
  mastered: { shape: 'star', glyph: '✓', glow: '#f2cb63', saturation: 1 },
  learning: { shape: 'ring', glyph: '◐', glow: '#6fd6c8', saturation: 1 },
  available: { shape: 'orb', glyph: '•', glow: '#8bb8f0', saturation: 0.9 },
  review: { shape: 'pulse', glyph: '↻', glow: '#e5a85c', saturation: 1 },
  locked: { shape: 'lock', glyph: '⊘', glow: '#7b8299', saturation: 0.35 },
}

function stateMaterial(status: UniverseStatus): MeshStandardMaterial {
  const style = STATE_STYLE[status]
  return new MeshStandardMaterial({
    color: style.glow,
    emissive: style.glow,
    emissiveIntensity: status === 'locked' ? 0.05 : 0.5,
    roughness: 0.55,
    transparent: status === 'locked',
    opacity: status === 'locked' ? 0.48 : 1,
  })
}

function addStateMarker(parent: Group, status: UniverseStatus, radius: number): Mesh {
  const style = STATE_STYLE[status]
  let geometry: SphereGeometry | RingGeometry | ConeGeometry | TorusGeometry | IcosahedronGeometry
  if (style.shape === 'ring') geometry = new TorusGeometry(radius, radius * 0.07, 6, 20)
  else if (style.shape === 'star') geometry = new IcosahedronGeometry(radius * 0.45, 0)
  else if (style.shape === 'lock') geometry = new ConeGeometry(radius * 0.35, radius * 0.7, 4)
  else if (style.shape === 'pulse') geometry = new TorusGeometry(radius * 0.6, radius * 0.11, 6, 24)
  else geometry = new SphereGeometry(radius * 0.3, 10, 8)
  const marker = new Mesh(geometry, stateMaterial(status))
  marker.position.set(0, radius * 1.3, 0)
  marker.userData = { type: 'stateMarker', visualState: status, shape: style.shape, glyph: style.glyph }
  parent.add(marker)
  return marker
}

function addStarfield(root: Group): void {
  const material = new MeshBasicMaterial({ color: '#cfd8ff', transparent: true, opacity: 0.65, fog: false })
  const geometry = new SphereGeometry(0.035, 6, 4)
  const instances = new InstancedMesh(geometry, material, 80)
  const transform = new Object3D()
  for (let i = 0; i < 80; i += 1) {
    const angle = (i * 2.39996) % (Math.PI * 2)
    const radius = 40 + (i % 11)
    transform.position.set(Math.cos(angle) * radius, ((i % 13) - 6) * 2.4, Math.sin(angle) * radius)
    transform.updateMatrix()
    instances.setMatrixAt(i, transform.matrix)
  }
  instances.instanceMatrix.needsUpdate = true
  instances.userData.type = 'star'
  root.add(instances)
}


function addRoute(
  root: Group,
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  type: 'bridge' | 'dependencyRoute' | 'navigationOrbit',
  metadata: Record<string, unknown> = {},
): void {
  const mid = new Vector3((from.x + to.x) / 2, Math.max(from.y, to.y) + 1.2, (from.z + to.z) / 2)
  const curve = new CatmullRomCurve3([
    new Vector3(from.x, from.y, from.z), mid, new Vector3(to.x, to.y, to.z),
  ])
  const tube = new Mesh(
    new TubeGeometry(curve, 24, 0.025, 5, false),
    new MeshBasicMaterial({
      color: type === 'navigationOrbit' ? '#8d8fbe' : '#d5b7ff',
      transparent: true,
      opacity: type === 'navigationOrbit' ? 0.18 : 0.55,
      depthWrite: false,
      fog: false,
    }),
  )
  tube.userData = { type, ...metadata }
  root.add(tube)
}


function addArtClone(
  parent: Group,
  source: Group | undefined,
  name: string,
  metadata: Record<string, unknown>,
  position: { x: number; y: number; z: number },
  scale: number,
): Object3D | null {
  let found: Object3D | undefined
  source?.traverse((obj) => {
    if (found) return
    if (obj.name === name || obj.name === `Landmark_${name}`) found = obj
  })
  if (!found) return null
  const batches = new Map<Material, BufferGeometry[]>()
  found.updateWorldMatrix(true, true)
  found.traverse((obj: Object3D) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    if (!material) return
    const geometry = mesh.geometry.clone()
    geometry.applyMatrix4(mesh.matrixWorld)
    const list = batches.get(material) ?? []
    list.push(geometry)
    batches.set(material, list)
  })
  const group = new Group()
  for (const [material, geometries] of batches) {
    const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries)
    if (!merged) continue
    const mesh = new Mesh(merged, material)
    mesh.userData.sharedArt = true
    group.add(mesh)
  }
  group.userData = { ...group.userData, ...metadata, sharedArt: true }
  group.position.set(position.x, position.y, position.z)
  group.scale.setScalar(scale)
  parent.add(group)
  return group
}


function addNavigationRoutes(
  root: Group,
  positions: ReadonlyArray<{ x: number; y: number; z: number }>,
): void {
  if (positions.length < 2) return
  const points: number[] = []
  for (let index = 0; index < positions.length - 1; index += 1) {
    const from = positions[index]
    const to = positions[index + 1]
    points.push(from.x, from.y, from.z, to.x, to.y, to.z)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  const lines = new LineSegments(
    geometry,
    new LineBasicMaterial({ color: '#8d8fbe', transparent: true, opacity: 0.24, depthWrite: false, fog: false }),
  )
  lines.userData.type = 'navigationOrbit'
  lines.userData.navigation = true
  root.add(lines)
}

function stableSubjectIndex(subject: string): number {
  let hash = 2166136261
  for (let i = 0; i < subject.length; i += 1) {
    hash ^= subject.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function buildPlanet(subject: UniverseModel['subjects'][number], assets?: UniverseAssetSet, modelSubjectCount = 0): Group {
  const group = new Group()
  const positions = layoutUniverse([subject])[0]
  group.position.set(positions.x, positions.y, positions.z)
  const style = STATE_STYLE[subject.families[0]?.status ?? 'available']
  const planetColors = ['#8fd6b4', '#79b7d6', '#f6e3b4', '#e59a86', '#b9a6db', '#d99a6c', '#a9c86f', '#87b5c9']
  const sphere = new Mesh(
    new SphereGeometry(1.75, 24, 16),
    new MeshStandardMaterial({
      color: planetColors[stableSubjectIndex(subject.subject) % planetColors.length],
      roughness: 0.78,
      flatShading: false,
    }),
  )

  sphere.userData = {
    type: 'planet', subject: subject.subject, landmark: subject.landmark, level: subject.level,
    visualState: subject.families[0]?.status ?? 'available', shape: style.shape,
    glyph: style.glyph, glowColor: style.glow,
  }
  group.add(sphere)
  const ring = new Mesh(
    new TorusGeometry(2.15, 0.045, 6, 36),
    new MeshBasicMaterial({ color: '#f4e6bb', transparent: true, opacity: 0.28, side: DoubleSide }),
  )
  ring.rotation.x = Math.PI / 2.4
  group.add(ring)
  const accent = new MeshStandardMaterial({ color: '#f2d49b', roughness: 0.62, emissive: '#8a5a2a', emissiveIntensity: 0.1 })
  const add = (geometry: BufferGeometry, x: number, z: number): Mesh => {
    const mesh = new Mesh(geometry, accent)
    mesh.position.set(x, 1.85, z)
    mesh.userData = { type: 'planetLandmark', subject: subject.subject }
    group.add(mesh)
    return mesh
  }
  switch (subject.landmark) {
    case 'book-tree':
      add(new BoxGeometry(0.52, 0.12, 0.36), -0.2, 0); add(new ConeGeometry(0.28, 0.62, 8), 0.35, 0.1); break
    case 'geometry':
      add(new ConeGeometry(0.32, 0.68, 4), -0.28, 0.1); add(new CylinderGeometry(0.26, 0.26, 0.22, 6), 0.32, -0.08); break
    case 'letter-house':
      add(new BoxGeometry(0.42, 0.6, 0.14), 0, 0); break
    case 'balance':
      add(new CylinderGeometry(0.06, 0.06, 0.7, 8), 0, 0); add(new BoxGeometry(0.78, 0.07, 0.07), 0, 0).position.y = 2.25; break
    case 'palette':
      add(new CylinderGeometry(0.36, 0.36, 0.12, 14), 0, 0); break
    case 'track': {
      const track = add(new TorusGeometry(0.36, 0.1, 6, 20), 0, 0); track.rotation.x = Math.PI / 2; break
    }
    case 'house':
      add(new BoxGeometry(0.5, 0.5, 0.42), 0, 0); add(new ConeGeometry(0.4, 0.34, 4), 0, 0).position.y = 2.254; break
    case 'robot':
      add(new BoxGeometry(0.42, 0.42, 0.32), 0, 0); add(new BoxGeometry(0.34, 0.16, 0.08), 0, -0.18).position.y = 2.21; break
    default:
      add(new IcosahedronGeometry(0.32, 0), 0, 0)
  }
  if (assets) {
    const decor = assets.glbs.get('planet-decor')
    const artName = subject.landmark === 'book-tree' ? 'Book'
      : subject.landmark === 'geometry' ? 'GeometryBlock'
        : subject.landmark === 'letter-house' ? 'LetterPlate'
          : subject.landmark === 'balance' ? 'ScalePost'
            : subject.landmark === 'palette' ? 'Palette'
              : subject.landmark === 'track' ? 'Track'
                : subject.landmark === 'house' ? 'HouseBody'
                  : subject.landmark === 'robot' ? 'RobotBody' : 'UnknownSeed'
    const clone = addArtClone(group, decor, artName, {
      type: 'planetArt', subject: subject.subject,
    }, { x: 0, y: 1.85, z: 0 }, 1.9)
    if (clone) clone.name = artName
  }
  group.add(addStateMarker(group, subject.families[0]?.status ?? 'available', 1.75))
  return group
}

function buildIsland(
  family: UniverseModel['subjects'][number]['families'][number],
  subject: string,
  subjectFamilies: UniverseModel['subjects'][number]['families'] = [family],
  assets?: UniverseAssetSet,
): Group {
  const group = new Group()
  const positions = layoutPlanet(subject, subjectFamilies.map((item) => ({
    id: item.id, domain: item.domain, topicCount: item.stages.length,
  })))
  const position = positions.find((item) => item.id === family.id) ?? positions[0]
  group.position.set(position.x, position.y + 1.4, position.z)
  const style = STATE_STYLE[family.status]
  const landmarkId = subject
  const rock = new Mesh(
    new ConeGeometry(1.85, 1.5, 9),
    new MeshStandardMaterial({ color: '#8e7465', roughness: 0.9, flatShading: true }),
  )
  rock.rotation.x = Math.PI
  rock.position.y = -0.92
  rock.userData = { type: 'islandRock', islandId: family.id }
  group.add(rock)
  const grass = new Mesh(
    new CylinderGeometry(1.92, 1.76, 0.32, 12),
    new MeshStandardMaterial({ color: '#74b98e', roughness: 0.82 }),
  )
  group.add(grass)
  group.userData = {
    type: 'island', islandId: family.id, visualState: family.status,
    shape: style.shape, glyph: style.glyph, glowColor: style.glow,
    displayName: family.domain || family.label,
  }
  grass.userData = { ...group.userData, type: 'islandSurface', displayName: family.domain || family.label }

  // Domain-specific landmark silhouette: geometry, book, letters, balance,
  // palette, track, house and robot. These are toy-scale primitives, not emoji.
  const accent = new MeshStandardMaterial({ color: '#f2d49b', roughness: 0.62, emissive: '#8a5a2a', emissiveIntensity: 0.1 })
  const add = (geometry: BufferGeometry, x: number, z: number, material: MeshStandardMaterial = accent): Mesh => {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, 0.58, z)
    mesh.userData = { type: 'landmark', subject: landmarkId, domain: family.domain }
    group.add(mesh)
    return mesh
  }
  if (/math|frac|geometry|number|ratio/i.test(`${subject} ${family.domain}`)) {
    add(new ConeGeometry(0.22, 0.64, 4), -0.3, 0.1)
    add(new CylinderGeometry(0.28, 0.28, 0.12, 6), 0.3, -0.1)
  } else if (/english|vocab|grammar/i.test(`${subject} ${family.domain}`)) {
    add(new BoxGeometry(0.32, 0.46, 0.12), -0.25, 0.05)
    add(new BoxGeometry(0.28, 0.4, 0.12), 0.22, -0.05)
  } else if (/chinese|literature|writing/i.test(`${subject} ${family.domain}`)) {
    add(new BoxGeometry(0.5, 0.08, 0.34), 0, 0)
    add(new ConeGeometry(0.2, 0.4, 8), 0, 0.1).position.y = 0.82
  } else if (/ethic|law|moral/i.test(`${subject} ${family.domain}`)) {
    add(new CylinderGeometry(0.06, 0.06, 0.62, 8), 0, 0)
    add(new BoxGeometry(0.7, 0.06, 0.06), 0, 0).position.y = 0.9
  } else if (/art|music|paint/i.test(`${subject} ${family.domain}`)) {
    const palette = add(new CylinderGeometry(0.34, 0.34, 0.1, 16), 0, 0)
    palette.rotation.x = 0.2
  } else if (/pe|health|sport/i.test(`${subject} ${family.domain}`)) {
    const track = add(new TorusGeometry(0.34, 0.1, 6, 20), 0, 0)
    track.rotation.x = Math.PI / 2
  } else if (/social|personal|community/i.test(`${subject} ${family.domain}`)) {
    add(new BoxGeometry(0.5, 0.5, 0.42), 0, 0)
    add(new ConeGeometry(0.38, 0.3, 4), 0, 0).position.y = 0.98
  } else if (/tech|comput|robot|science/i.test(`${subject} ${family.domain}`)) {
    add(new BoxGeometry(0.38, 0.38, 0.3), 0, 0)
    add(new BoxGeometry(0.3, 0.16, 0.08), 0, -0.18).position.y = 0.82
  } else {
    add(new IcosahedronGeometry(0.34, 0), 0, 0)
  }
  const landmarks = assets?.glbs.get('island-landmarks')
  addArtClone(group, landmarks, `Landmark_${landmarkId}`, {
    type: 'islandArt', subject: landmarkId, domain: family.domain,
  }, { x: 0, y: 0.9, z: 0 }, 2.3)
  const ecology = new Group()
  ecology.userData = { type: 'ecology', islandId: family.id }
  const foliage = new MeshStandardMaterial({ color: '#6fb78d', roughness: 0.9, flatShading: true })
  const stone = new MeshStandardMaterial({ color: '#a58f78', roughness: 0.9, flatShading: true })
  for (let index = 0; index < 6; index += 1) {
    const angle = (index / 6) * Math.PI * 2 + stableSubjectIndex(family.id) * 0.01
    const mesh = new Mesh(index % 2 === 0 ? new ConeGeometry(0.16, 0.42, 6) : new IcosahedronGeometry(0.18, 0), index % 2 === 0 ? foliage : stone)
    mesh.position.set(Math.cos(angle) * 1.05, 0.38, Math.sin(angle) * 0.72)
    ecology.add(mesh)
  }
  group.add(ecology)
  return group
}

function buildStation(
  stage: UniverseModel['subjects'][number]['families'][number]['stages'][number],
  familyId: string,
  assets?: UniverseAssetSet,
): Group {
  const group = new Group()
  const position = layoutIsland(familyId, [stage.difficulty])[0]
  group.position.set(position.x, 0.72, position.z)
  const style = STATE_STYLE[stage.status]
  const body = new Mesh(
    stage.difficulty === 3 ? new ConeGeometry(0.34, 0.9, 6)
      : stage.difficulty === 2 ? new CylinderGeometry(0.32, 0.36, 0.72, 10)
        : new CylinderGeometry(0.28, 0.32, 0.56, 10),
    stateMaterial(stage.status),
  )
  body.userData = {
    type: 'stage', stageId: stage.id, islandId: familyId, topicId: stage.topicIds[0],
    visualState: stage.status, shape: style.shape, glyph: style.glyph, glowColor: style.glow,
    difficulty: stage.difficulty,
    displayName: `stage-${stage.difficulty}`,
  }
  group.add(body)
  return group
}

function collectIslands(root: Group): Object3D[] {
  const islands: Object3D[] = []
  root.traverse((obj) => {
    if (obj.userData.type === 'island') islands.push(obj)
  })
  return islands
}

export function buildUniverseScene(
  level: UniverseSceneLevel,
  model: UniverseModel,
  focusId?: string,
  assets?: UniverseAssetSet,
): UniverseScene {
  const root = new Group()
  root.name = `universe-${level}`
  addStarfield(root)
  const pickTargets: Object3D[] = []
  const disposed = new Set<Material>()

  if (level === 'universe') {
    const positions = layoutUniverse(model.subjects)
    const byId = new Map(positions.map((position) => [position.id, position]))
    for (const subject of model.subjects) {
      const planet = buildPlanet(subject, assets, model.subjects.length)
      root.add(planet)
      planet.traverse((obj) => {
        if (obj.userData.type === 'planet') pickTargets.push(obj)
      })
    }
    addNavigationRoutes(root, positions)
    for (const bridge of model.bridges) {
      const from = byId.get(bridge.from_subject)
      const to = byId.get(bridge.to_subject)
      if (!from || !to) continue
      addRoute(root, from, to, 'bridge', {
        sourceType: bridge.source_type,
        edgeCount: bridge.edge_count,
        fromDomain: bridge.from_cluster_domain,
        toDomain: bridge.to_cluster_domain,
      })
    }
  } else if (level === 'planet') {
    const subject = model.subjects.find((item) => item.subject === focusId) ?? model.subjects[0]
    const clouds = new InstancedMesh(
      new SphereGeometry(0.45, 8, 6),
      new MeshBasicMaterial({ color: '#d8d8f5', transparent: true, opacity: 0.12, depthWrite: false }),
      18,
    )
    clouds.userData = { type: 'cloud' }
    const cloudMatrix = new Matrix4()
    for (let index = 0; index < 18; index += 1) {
      const angle = (index / 18) * Math.PI * 2
      const radius = 7.2 + (index % 3) * 1.2
      cloudMatrix.makeTranslation(Math.cos(angle) * radius, -3.2 + (index % 4) * 0.8, Math.sin(angle) * radius)
      clouds.setMatrixAt(index, cloudMatrix)
    }
    clouds.instanceMatrix.needsUpdate = true
    root.add(clouds)

    for (const family of subject?.families ?? []) {
      const island = buildIsland(family, subject.subject, subject.families, assets)
      root.add(island)
      island.traverse((obj) => {
        if (obj.userData.type === 'island') pickTargets.push(obj)
      })
    }
    const islands = collectIslands(root)
    if (islands.length > 1) {
      for (let index = 0; index < islands.length - 1; index += 1) {
        addRoute(root, islands[index].position, islands[index + 1].position, 'navigationOrbit')
      }
      const byId = new Map(islands.map((island) => [String(island.userData.islandId), island]))
      const familyByTopic = new Map<string, string>()
      for (const family of subject?.families ?? []) {
        for (const stage of family.stages) {
          for (const topicId of stage.topicIds) familyByTopic.set(topicId, family.id)
        }
      }
      for (const dependency of model.dependencies ?? []) {
        const from = byId.get(familyByTopic.get(dependency.prerequisite_id) ?? '')
        const to = byId.get(familyByTopic.get(dependency.topic_id) ?? '')
        if (!from || !to || from === to) continue
        addRoute(root, from.position, to.position, 'dependencyRoute', {
          strength: dependency.strength,
          from: from.userData.islandId,
          to: to.userData.islandId,
        })
      }
    }
  } else {
    const subject = model.subjects.find((item) => item.families.some((family) => family.id === focusId))
    const family = subject?.families.find((item) => item.id === focusId)
    const island = buildIsland({
      id: focusId ?? '',
      domain: family?.domain ?? '',
      label: family?.label ?? '',
      status: family?.status ?? 'available',
      stages: [],
    }, subject?.subject ?? '', family ? [family] : [])
    island.scale.setScalar(1.8)
    island.position.set(0, 0.2, 0)
    root.add(island)
    const path = new Mesh(
      new BoxGeometry(2.2, 0.08, 0.22),
      new MeshStandardMaterial({ color: '#d9c9a3', roughness: 0.9 }),
    )
    path.position.set(0, 0.72, 0)
    path.userData.type = 'path'
    root.add(path)
    const rockMat = new MeshStandardMaterial({ color: '#9b846b', roughness: 0.9, flatShading: true })
    const leafMat = new MeshStandardMaterial({ color: '#6fb78d', roughness: 0.85, flatShading: true })
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2
      const decor = new Mesh(i % 2 === 0 ? new ConeGeometry(0.12, 0.34, 6) : new IcosahedronGeometry(0.13, 0), i % 2 === 0 ? leafMat : rockMat)
      decor.position.set(Math.cos(angle) * 0.78, 0.78, Math.sin(angle) * 0.35)
      decor.userData.type = 'decor'
      root.add(decor)
    }
    const allPositions = layoutIsland(focusId ?? '', (family?.stages ?? []).map((stage) => stage.difficulty))
    for (const [index, stage] of (family?.stages ?? []).entries()) {
      const position = allPositions[index] ?? { x: 0, y: 0, z: 0 }
      const station = buildStation(stage, focusId ?? '', assets)
      station.position.set(0, 0, 0)
      const pedestal = new Mesh(
        new CylinderGeometry(0.32, 0.38, 0.12, 10),
        new MeshStandardMaterial({ color: '#e4d2a8', roughness: 0.82 }),
      )
      pedestal.position.set(position.x, 0.76, position.z)
      pedestal.userData.type = 'stagePedestal'
      root.add(pedestal)
      const body = station.children.find((child) => (child as Mesh).isMesh && (child as Object3D).userData.type === 'stage') as Mesh | undefined
      body?.scale.setScalar(1.6)
      body?.position.set(position.x, 0.86, position.z)
      station.userData.displayName = `stage-${stage.difficulty}`
      root.add(station)
      station.traverse((obj) => {
        if (obj.userData.type === 'stage') pickTargets.push(obj)
      })
      const stations = assets?.glbs.get('stage-stations')
      const artName = stage.difficulty >= 3 ? 'StageChallenge' : stage.difficulty === 2 ? 'StageAdvanced' : 'StageBasic'
      addArtClone(root, stations, artName, {
        type: 'stageArt', stageId: stage.id, islandId: focusId ?? '',
      }, { x: position.x, y: 0.9, z: position.z }, 2.0)
    }
  }

  if (level === 'island') {
    root.traverse((obj) => {
      const mesh = obj as Mesh
      if (!mesh.geometry) return
      mesh.castShadow = true
      mesh.receiveShadow = true
    })
  }

  return {
    root,
    pickTargets,
    getBounds: () => {
      const bounds = new Box3()
      root.traverse((obj) => {
        const type = String(obj.userData.type ?? '')
        if (['planet', 'island', 'stage', 'stateMarker', 'planetLandmark'].includes(type)) bounds.expandByObject(obj)
      })
      return bounds.isEmpty() ? new Box3().setFromObject(root) : bounds
    },
    dispose: () => {
      pickTargets.length = 0
      root.traverse((obj) => {
        const mesh = obj as Mesh
        if (!mesh.geometry || mesh.userData.sharedArt) return
        mesh.geometry?.dispose()
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        materials.forEach((material) => {
          if (material && !disposed.has(material)) {
            disposed.add(material)
            material.dispose()
          }
        })
      })
      root.clear()
    },
  }
}

export function disposeScene(scene: UniverseScene): void {
  scene.dispose()
}
