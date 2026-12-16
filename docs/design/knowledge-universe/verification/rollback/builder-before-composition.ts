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
  CanvasTexture,
  Color,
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
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  TubeGeometry,
  CatmullRomCurve3,
  Vector3,
  LineSegments,
  LineBasicMaterial,
  Float32BufferAttribute,
  BufferGeometry,
  Matrix4,
  Quaternion,
  RepeatWrapping,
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
  type: 'bridge' | 'dependencyRoute' | 'navigationOrbit' | 'stageRoute',
  metadata: Record<string, unknown> = {},
): void {
  const lift = type === 'stageRoute' ? 0.28 : 1.2
  const mid = new Vector3((from.x + to.x) / 2, Math.max(from.y, to.y) + lift, (from.z + to.z) / 2)
  const curve = new CatmullRomCurve3([
    new Vector3(from.x, from.y, from.z), mid, new Vector3(to.x, to.y, to.z),
  ])
  const tubeColor = type === 'stageRoute' ? '#ffe6a8' : type === 'navigationOrbit' ? '#bfe9ff' : '#cbb8ff'
  const tubeOpacity = type === 'stageRoute' ? 0.95 : type === 'navigationOrbit' ? 0.88 : 0.72
  const tube = new Mesh(
    new TubeGeometry(curve, 24, type === 'stageRoute' ? 0.09 : 0.04, 5, false),
    new MeshBasicMaterial({
      color: tubeColor,
      transparent: true,
      opacity: tubeOpacity,
      depthWrite: false,
      fog: false,
    }),
  )
  tube.userData = { type, ...metadata }
  root.add(tube)
}


const ART_PART_RULES: Record<string, { names?: string[]; prefixes?: string[] }> = {
  Book: { names: ['BookPage', 'TreeTrunk', 'TreeCrown', 'BookPagodaRoof'] },
  LetterPlate: { prefixes: ['LetterBar_'] },
  ScalePost: { names: ['ScaleBeam', 'ScaleBase'], prefixes: ['ScalePan_', 'ScaleHanger_'] },
  Palette: { prefixes: ['PaintDot_', 'BrushHandle_'] },
  Track: { names: ['TrackInner', 'TrackBall'] },
  HouseBody: { names: ['HouseRoof', 'HouseChimney'] },
  RobotBody: { names: ['RobotHead', 'RobotVisor', 'RobotAntenna'] },
  Landmark_garden_Garden: { names: ['Landmark_garden_Tree', 'Landmark_garden_Sign', 'Landmark_garden_Gate'] },
  StageBasic: { names: ['StageBasicOrb'], prefixes: ['StageLamp_', 'StagePathStone_'] },
  StageAdvanced: { names: ['StageAdvancedOrb'], prefixes: ['StageLamp_', 'StagePathStone_'] },
  StageChallenge: { prefixes: ['StageChallengePost_', 'StageLamp_', 'StagePathStone_'] },
}

const COMPOUND_SUBJECT_PARTS: Record<string, string[]> = {
  chinese: ['BookTree', 'BookPage', 'TreeTrunk', 'TreeCrown', 'PagodaRoof'],
  mathematics: ['GeometryBase', 'GeometryTower', 'GeometryCap', 'NumberPlate'],
  english: ['LetterBase', 'LetterHouse', 'LetterRoof', 'LetterBar_0', 'LetterBar_1', 'LetterBar_2'],
  ethics_law: ['ScaleBase', 'ScalePost', 'ScaleBeam', 'ScalePan_-0.18', 'ScalePan_0.18'],
  art: ['PaletteBase', 'Canvas', 'PaintDot_0', 'PaintDot_1', 'PaintDot_2', 'PaintDot_3'],
  pe_health: ['TrackBase', 'TrackInner', 'TrackBall'],
  personal_social: ['HouseBase', 'HouseRoof', 'HouseTower'],
  information_technology: ['RobotBase', 'RobotHead', 'RobotVisor', 'RobotAntenna'],
}

function compoundSubjectRule(subject: string): { names?: string[]; prefixes?: string[] } {
  const prefix = `Subject_${subject}_`
  return { names: (COMPOUND_SUBJECT_PARTS[subject] ?? []).map((part) => `${prefix}${part}`) }
}

const COMPOUND_DOMAIN_PARTS: Record<string, string[]> = {
  fraction: ['FractionPie', 'FractionSlice', 'FractionSign'],
  geometry: ['GeometryPrism', 'GeometryArch'],
  number: ['NumberPillar', 'NumberPlate'],
  measurement: ['RulerBase', 'RulerMark_-0.15', 'RulerMark_-0.05', 'RulerMark_0.05', 'RulerMark_0.15'],
}

function compoundDomainKey(domain: string): string | null {
  const value = domain.toLowerCase()
  if (/fraction|分数/.test(value)) return 'Fractions'
  if (/geometry|几何/.test(value)) return 'Geometry'
  if (/number|integer|整数|decimal|小数|percent|百分|ratio|比例/.test(value)) return 'Number'
  if (/measurement|measure|测量/.test(value)) return 'Measurement'
  return null
}

const COMPOUND_DOMAIN_PART_KEYS: Record<string, string> = {
  Fractions: 'fraction',
  Geometry: 'geometry',
  Number: 'number',
  Measurement: 'measurement',
}

function compoundDomainRule(domain: string): { names?: string[]; prefixes?: string[] } | null {
  const key = compoundDomainKey(domain)
  if (!key) return null
  const prefix = `Domain_${key}_`
  const partKey = COMPOUND_DOMAIN_PART_KEYS[key] ?? key.toLowerCase()
  return { names: (COMPOUND_DOMAIN_PARTS[partKey] ?? []).map((part) => `${prefix}${part}`) }
}

const CLOSE_UP_COMPOUND_PARTS: Record<string, string[]> = {
  cottage: ['Cottage', 'CottageRoof', 'CottageWindow', 'CottageDoor'],
  monument: ['FractionMonument', 'FractionMonumentPie', 'FractionMonumentSlice'],
  gate: ['GatePost', 'GatePostRight', 'GateArch', 'GateLock'],
  path: ['PathStone', 'PathStoneMid', 'PathStoneEnd'],
}

function compoundCloseUpRule(key: keyof typeof CLOSE_UP_COMPOUND_PARTS): { names?: string[] } {
  const prefix = `CloseUp_${key === 'cottage' ? 'Cottage' : key === 'monument' ? 'FractionMonument' : key === 'gate' ? 'Gate' : 'Path'}_`
  return { names: CLOSE_UP_COMPOUND_PARTS[key].map((part) => `${prefix}${part}`) }
}

function artSourceNodes(source: Group | undefined, name: string, overrideRule?: { names?: string[]; prefixes?: string[] }): Object3D[] {
  const rule = overrideRule ?? ART_PART_RULES[name]
  const wanted = new Set<string>([name, ...(rule?.names ?? [])])
  const prefixes = [...(rule?.prefixes ?? [])]
  if (name.startsWith('Landmark_')) prefixes.push(`${name}_`)
  const found: Object3D[] = []
  source?.traverse((obj) => {
    if (wanted.has(obj.name) || prefixes.some((prefix) => obj.name.startsWith(prefix))) found.push(obj)
  })
  return found
}

function addCastleArtClone(
  parent: Group,
  source: Group | undefined,
  metadata: Record<string, unknown>,
  position: { x: number; y: number; z: number },
  scale: number,
  subject: string,
): Object3D | null {
  if (!source) return null
  source.updateWorldMatrix(true, true)
  const parts: BufferGeometry[] = []
  const bounds = new Box3()
  source.traverse((obj: Object3D) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    const color = material && 'color' in material ? (material as MeshStandardMaterial).color : new Color('#ffffff')
    const geometry = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()
    geometry.applyMatrix4(mesh.matrixWorld)
    geometry.computeBoundingBox()
    if (geometry.boundingBox) bounds.union(geometry.boundingBox)
    const count = geometry.getAttribute('position').count
    const colors = new Float32Array(count * 3)
    for (let index = 0; index < count; index += 1) {
      colors[index * 3] = color.r
      colors[index * 3 + 1] = color.g
      colors[index * 3 + 2] = color.b
    }
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    for (const name of Object.keys(geometry.attributes)) {
      if (!['position', 'normal', 'color'].includes(name)) geometry.deleteAttribute(name)
    }
    if (!geometry.getAttribute('normal')) geometry.computeVertexNormals()
    parts.push(geometry)
  })
  if (parts.length === 0) return null
  if (!bounds.isEmpty()) {
    const center = bounds.getCenter(new Vector3())
    const span = Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z, 0.001)
    for (const geometry of parts) {
      geometry.translate(-center.x, -bounds.min.y, -center.z)
      geometry.scale(1 / span, 1 / span, 1 / span)
    }
  }
  const merged = mergeGeometries(parts)
  parts.forEach((part) => part.dispose())
  if (!merged) return null
  const material = new MeshStandardMaterial({
    color: metadata.type === 'planetKitArt' ? '#6b5aa8' : '#ffffff',
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.02,
  })
  const mesh = new Mesh(merged, material)
  mesh.userData.sharedArt = true
  mesh.userData.type = `${metadata.type ?? 'castleArt'}Mesh`
  const group = new Group()
  group.add(mesh)
  group.userData = { ...group.userData, ...metadata, sharedArt: true, castleSubject: subject }
  group.position.set(position.x, position.y, position.z)
  group.scale.setScalar(scale)
  parent.add(group)
  generatedArtResources.add(merged)
  generatedArtResources.add(material)
  return group
}

function addArtClone(
  parent: Group,
  source: Group | undefined,
  name: string,
  metadata: Record<string, unknown>,
  position: { x: number; y: number; z: number },
  scale: number,
  normalizeParts = false,
  overrideRule?: { names?: string[]; prefixes?: string[] },
): Object3D | null {
  const found = source ? artSourceNodes(source, name, overrideRule) : []
  if (found.length === 0) return null
  const batches = new Map<Material, BufferGeometry[]>()
  for (const root of found) {
    root.updateWorldMatrix(true, true)
    root.traverse((obj: Object3D) => {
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
  }
  if (normalizeParts) {
    const bounds = new Box3()
    for (const geometries of batches.values()) {
      for (const geometry of geometries) {
        geometry.computeBoundingBox()
        if (geometry.boundingBox) bounds.union(geometry.boundingBox)
      }
    }
    if (!bounds.isEmpty()) {
      const boundsCenter = bounds.getCenter(new Vector3())
      const span = Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z, 0.001)
      for (const geometries of batches.values()) {
        for (const geometry of geometries) {
          geometry.translate(-boundsCenter.x, -bounds.min.y, -boundsCenter.z)
          geometry.scale(1 / span, 1 / span, 1 / span)
        }
      }
    }
  }
  const group = new Group()
  const mergedMeshes: Mesh[] = []
  for (const [material, geometries] of batches) {
    const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries)
    if (!merged) continue
    const mesh = new Mesh(merged, material)
    mesh.userData.sharedArt = true
    group.add(mesh)
    mergedMeshes.push(mesh)
  }
  const bounds = new Box3()
  for (const mesh of mergedMeshes) bounds.expandByObject(mesh)
  if (!bounds.isEmpty()) {
    const center = bounds.getCenter(new Vector3())
    const offset = new Vector3(-center.x, -bounds.min.y, -center.z)
    for (const mesh of mergedMeshes) mesh.geometry.translate(offset.x, offset.y, offset.z)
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

function addInstances(
  parent: Group,
  geometry: BufferGeometry,
  material: Material,
  transforms: Array<{ x: number; y: number; z: number; scale?: number; rotY?: number }>,
  type: string,
): InstancedMesh {
  const instances = new InstancedMesh(geometry, material, Math.max(1, transforms.length))
  const matrix = new Matrix4()
  const quaternion = new Quaternion()
  const scale = new Vector3()
  const position = new Vector3()
  const yAxis = new Vector3(0, 1, 0)
  transforms.forEach((transform, index) => {
    const factor = transform.scale ?? 1
    position.set(transform.x, transform.y, transform.z)
    quaternion.setFromAxisAngle(yAxis, transform.rotY ?? 0)
    scale.set(factor, factor, factor)
    matrix.compose(position, quaternion, scale)
    instances.setMatrixAt(index, matrix)
  })
  instances.count = transforms.length
  instances.instanceMatrix.needsUpdate = true
  instances.userData.type = type
  parent.add(instances)
  return instances
}

function subjectArtName(subject: string): string {
  switch (subject) {
    case 'book-tree':
    case 'chinese': return 'Book'
    case 'geometry':
    case 'mathematics': return 'GeometryBlock'
    case 'letter-house':
    case 'english': return 'LetterPlate'
    case 'balance':
    case 'ethics_law': return 'ScalePost'
    case 'palette':
    case 'art': return 'Palette'
    case 'track':
    case 'pe_health': return 'Track'
    case 'house':
    case 'personal_social': return 'HouseBody'
    case 'robot':
    case 'information_technology': return 'RobotBody'
    default: return 'UnknownSeed'
  }
}

function islandLandmarkArtName(landmarkId: string): string {
  return `Landmark_${landmarkId}`
}

const SUBJECT_BADGES: Record<string, { text: string; color: string }> = {
  chinese: { text: '文', color: '#ffd98a' },
  mathematics: { text: '1/2', color: '#9ad9ff' },
  english: { text: 'ABC', color: '#ffd0a8' },
  ethics_law: { text: '⚖', color: '#d9c7ff' },
  art: { text: '✦', color: '#ffc2d6' },
  pe_health: { text: '◉', color: '#b9f0d0' },
  personal_social: { text: '家', color: '#ffe1a8' },
  information_technology: { text: '⌘', color: '#a8e0ff' },
}

function subjectBadge(subject: string): { text: string; color: string } {
  return SUBJECT_BADGES[subject] ?? { text: '✦', color: '#fff6d8' }
}

const DOMAIN_BUILDING_SUBJECTS: Record<string, string> = {
  fractions: 'mathematics',
  decimal: 'information_technology',
  geometry: 'art',
  percentage: 'pe_health',
  ratio: 'chinese',
  measurement: 'ethics_law',
  vocabulary: 'english',
}

function domainBuildingSubject(subject: string, domain: string): string {
  return DOMAIN_BUILDING_SUBJECTS[domain.toLowerCase()] ?? subject
}

function domainGlyph(domain: string): string {
  const value = domain.toLowerCase()
  if (/fraction|分数/.test(value)) return '1/2'
  if (/decimal|小数/.test(value)) return '0.1'
  if (/percent|百分/.test(value)) return '%'
  if (/ratio|比例/.test(value)) return 'a:b'
  if (/geometry|几何/.test(value)) return '△'
  if (/measurement|measure|测量/.test(value)) return 'cm'
  if (/vocabulary|词汇|english|英语/.test(value)) return 'ABC'
  return '✦'
}

function domainDomain(familyDomain: string, subject: string): string {
  const value = familyDomain.toLowerCase()
  if (/vocabulary|词汇/.test(value)) return subject === 'mathematics' ? 'Number' : 'Vocabulary'
  return familyDomain
}

const surfaceTextures = new Map<string, CanvasTexture>()
const generatedArtResources = new Set<BufferGeometry | Material>()

function releaseGeneratedArt(): void {
  generatedArtResources.forEach((resource) => resource.dispose())
  generatedArtResources.clear()
}

function surfaceTexture(kind: 'planet' | 'grass' | 'rock'): CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const cached = surfaceTextures.get(kind)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const palettes = {
    planet: ['#f6e3b4', '#e59a86', '#f2cb63'],
    grass: ['#74b98e', '#8cc99a', '#5f9c70'],
    rock: ['#8e7465', '#b7aa9b', '#c9a879'],
  }
  const palette = palettes[kind]
  ctx.fillStyle = palette[0]
  ctx.fillRect(0, 0, 128, 128)
  let seed = kind === 'planet' ? 11 : kind === 'grass' ? 29 : 47
  const next = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  for (let i = 0; i < 150; i += 1) {
    ctx.globalAlpha = 0.12 + next() * 0.18
    ctx.fillStyle = palette[1 + (i % 2)]
    const radius = 2 + next() * 9
    ctx.beginPath()
    ctx.arc(next() * 128, next() * 128, radius, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  const texture = new CanvasTexture(canvas)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.repeat.set(2, 2)
  texture.needsUpdate = true
  surfaceTextures.set(kind, texture)
  return texture
}

function glyphTexture(text: string, color: string): CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) return null
  canvas.width = 256
  canvas.height = 128
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.font = 'bold 88px system-ui, sans-serif'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.lineJoin = 'round'
  context.lineWidth = 12
  context.strokeStyle = 'rgba(38 32 66 / 0.42)'
  context.strokeText(text, 128, 64)
  context.fillStyle = color
  context.fillText(text, 128, 64)
  const texture = new CanvasTexture(canvas)
  texture.needsUpdate = true
  return texture
}

function addGlyphSprite(
  parent: Group,
  type: string,
  text: string,
  color: string,
  position: { x: number; y: number; z: number },
  width: number,
): Sprite | null {
  const texture = glyphTexture(text, color)
  if (!texture) return null
  const material = new SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  })
  const sprite = new Sprite(material)
  sprite.position.set(position.x, position.y, position.z)
  sprite.scale.set(width, width * 0.5, 1)
  sprite.renderOrder = 12
  sprite.userData.type = type
  parent.add(sprite)
  return sprite
}

function addSubjectSymbols(root: Group, subjects: Array<{ subject: string }>, planets: Group[]): void {
  const material = new MeshStandardMaterial({ color: '#f6e3b4', roughness: 0.6, emissive: '#f2cb63', emissiveIntensity: 0.28 })
  const geometries = [
    new ConeGeometry(0.36, 0.72, 4),
    new BoxGeometry(0.62, 0.46, 0.08),
    new TorusGeometry(0.3, 0.09, 8, 16),
  ]
  geometries[2].rotateX(Math.PI / 2)
  const groups = geometries.map(() => [] as number[])
  subjects.forEach((subject, index) => {
    const shape = subject.subject === 'mathematics' || subject.subject === 'information_technology'
      ? 0
      : subject.subject === 'english' || subject.subject === 'chinese'
        ? 1
        : 2
    groups[shape].push(index)
  })
  const matrix = new Matrix4()
  const quaternion = new Quaternion()
  const scale = new Vector3(0.5, 0.5, 0.5)
  groups.forEach((indices, shape) => {
    if (indices.length === 0) return
    const mesh = new InstancedMesh(geometries[shape], material, indices.length)
    indices.forEach((subjectIndex, instanceIndex) => {
      const planet = planets[subjectIndex]
      matrix.compose(new Vector3(planet.position.x, planet.position.y + 2.4 * planet.scale.x, planet.position.z), quaternion, scale)
      mesh.setMatrixAt(instanceIndex, matrix)
    })
    mesh.instanceMatrix.needsUpdate = true
    mesh.userData.type = 'SubjectSymbol'
    root.add(mesh)
  })
}

function addPlanetBodies(root: Group, planets: Group[]): void {
  const bodies = new InstancedMesh(
    new SphereGeometry(1.55, 24, 16),
    new MeshStandardMaterial({ color: '#ffffff', roughness: 0.82, map: surfaceTexture('planet') ?? undefined }),
    planets.length,
  )
  const matrix = new Matrix4()
  const palette = ['#8fd6b4', '#79b7d6', '#f6e3b4', '#e59a86', '#b9a6db', '#d99a6c', '#a9c86f', '#87b5c9']
  planets.forEach((planet, index) => {
    const nodeScale = planet.scale.x
    matrix.compose(
      new Vector3(planet.position.x, planet.position.y - 0.72 * nodeScale, planet.position.z),
      new Quaternion(),
      new Vector3(nodeScale, nodeScale, nodeScale),
    )
    bodies.setMatrixAt(index, matrix)
    bodies.setColorAt(index, new Color(palette[stableSubjectIndex(String(planet.userData.subject ?? '')) % palette.length]))
  })
  bodies.instanceMatrix.needsUpdate = true
  bodies.userData.type = 'planetBody'
  root.add(bodies)
}

function addSharedPlanetParts(root: Group, planets: Group[]): void {
  const matrix = new Matrix4()
  const quaternion = new Quaternion()
  const scale = new Vector3(1, 1, 1)
  const yAxis = new Vector3(0, 1, 0)
  const place = (mesh: InstancedMesh, index: number, x: number, y: number, z: number, rotY = 0, size = 1): void => {
    quaternion.setFromAxisAngle(yAxis, rotY)
    scale.setScalar(size)
    matrix.compose(new Vector3(x, y, z), quaternion, scale)
    mesh.setMatrixAt(index, matrix)
  }
  const halo = new InstancedMesh(
    new TorusGeometry(2.15, 0.045, 6, 36),
    new MeshBasicMaterial({ color: '#f4e6bb', transparent: true, opacity: 0.28, side: DoubleSide }),
    planets.length,
  )
  const cliffs = new InstancedMesh(
    new ConeGeometry(0.38, 1.05, 7),
    new MeshStandardMaterial({ color: '#8e7465', roughness: 0.92, flatShading: true, map: surfaceTexture('rock') ?? undefined }),
    planets.length * 7,
  )
  const landmarks = new InstancedMesh(
    new IcosahedronGeometry(0.32, 0),
    new MeshStandardMaterial({ color: '#f2d49b', roughness: 0.62, emissive: '#8a5a2a', emissiveIntensity: 0.1 }),
    planets.length,
  )
  planets.forEach((planet, index) => {
    const { x, y, z } = planet.position
    const s = planet.scale.x
    quaternion.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2.4)
    matrix.compose(new Vector3(x, y + 0.28 * s, z), quaternion, new Vector3(s, s, s))
    halo.setMatrixAt(index, matrix)
    for (let cliffIndex = 0; cliffIndex < 7; cliffIndex += 1) {
      const angle = (cliffIndex / 7) * Math.PI * 2
      place(cliffs, index * 7 + cliffIndex, x + Math.cos(angle) * 0.95 * s, y - 1.05 * s, z + Math.sin(angle) * 0.78 * s, angle, s)
    }
    place(landmarks, index, x, y + 2.17 * s, z, s)
  })
  for (const [mesh, type] of [[halo, 'PlanetHalo'], [cliffs, 'planetCliff'], [landmarks, 'planetLandmark']] as const) {
    mesh.instanceMatrix.needsUpdate = true
    mesh.userData.type = type
    root.add(mesh)
  }
}

function addSharedPlanetDiorama(root: Group, planets: Group[]): void {
  const seedOf = (subject: string): number => stableSubjectIndex(subject)
  const platform = new InstancedMesh(
    new CylinderGeometry(1.12, 1.02, 0.14, 18),
    new MeshStandardMaterial({ color: '#74b98e', roughness: 0.88, map: surfaceTexture('grass') ?? undefined }),
    planets.length,
  )
  const terrain = new InstancedMesh(
    new CylinderGeometry(0.22, 0.25, 0.1, 8),
    new MeshStandardMaterial({ color: '#b9a6db', roughness: 0.86 }),
    planets.length * 7,
  )
  const trees = new InstancedMesh(
    new ConeGeometry(0.16, 0.55, 7),
    new MeshStandardMaterial({ color: '#5f9c70', roughness: 0.9, flatShading: true }),
    planets.length * 5,
  )
  const continents = new InstancedMesh(
    new SphereGeometry(1, 10, 6),
    new MeshStandardMaterial({ color: '#6fb78d', roughness: 0.9, flatShading: true }),
    planets.length * 6,
  )
  const atmospheres = new InstancedMesh(
    new SphereGeometry(1.89, 24, 16),
    new MeshBasicMaterial({ color: '#b9a6db', transparent: true, opacity: 0.09, depthWrite: false, side: DoubleSide }),
    planets.length,
  )
  const matrix = new Matrix4()
  const quaternion = new Quaternion()
  const scale = new Vector3()
  const yAxis = new Vector3(0, 1, 0)
  const place = (mesh: InstancedMesh, index: number, x: number, y: number, z: number, size: number, rotY = 0): void => {
    quaternion.setFromAxisAngle(yAxis, rotY)
    scale.setScalar(size)
    matrix.compose(new Vector3(x, y, z), quaternion, scale)
    mesh.setMatrixAt(index, matrix)
  }
  planets.forEach((planet, planetIndex) => {
    const subject = String(planet.userData.subject ?? '')
    const seed = seedOf(subject)
    const { x, y, z } = planet.position
    const nodeScale = planet.scale.x
    const platformTop = 0.86 * nodeScale
    place(platform, planetIndex, x, y + platformTop - 0.1 * nodeScale, z, nodeScale)
    for (let index = 0; index < 7; index += 1) {
      const angle = (index / 7) * Math.PI * 2 + seed * 0.00001
      const spread = (0.42 + ((seed + index * 17) % 5) * 0.08) * nodeScale
      place(terrain, planetIndex * 7 + index, x + Math.cos(angle) * spread, y + platformTop + 0.05 * nodeScale, z + Math.sin(angle) * spread,
        (0.7 + ((seed + index * 13) % 4) * 0.16) * nodeScale, angle)
    }
    for (let index = 0; index < 5; index += 1) {
      const angle = (index / 5) * Math.PI * 2 + 0.35 + seed * 0.00002
      const radius = 0.84 * nodeScale
      place(trees, planetIndex * 5 + index, x + Math.cos(angle) * radius, y + platformTop + 0.22 * nodeScale, z + Math.sin(angle) * radius,
        (0.8 + ((seed + index * 7) % 3) * 0.18) * nodeScale)
    }
    for (let index = 0; index < 6; index += 1) {
      const angle = (index / 6) * Math.PI * 2 + seed * 0.00004
      const height = 0.15 + ((seed + index * 19) % 4) * 0.12
      const radial = Math.sqrt(Math.max(0.1, 1 - height * height)) * 1.65 * nodeScale
      place(continents, planetIndex * 6 + index, x + Math.cos(angle) * radial, y + height * 1.75 * nodeScale, z + Math.sin(angle) * radial,
        (0.28 + ((seed + index * 11) % 3) * 0.06) * nodeScale, angle)
    }
    place(atmospheres, planetIndex, x, y, z, nodeScale)
  })
  for (const [mesh, type] of [
    [platform, 'planetPlatform'], [terrain, 'planetTerrain'], [trees, 'planetTree'],
    [continents, 'planetContinent'], [atmospheres, 'planetAtmosphere'],
  ] as const) {
    mesh.instanceMatrix.needsUpdate = true
    mesh.userData.type = type
    root.add(mesh)
  }
}

function addPlanetDiorama(group: Group, subject: string, radius: number): number {
  const seed = stableSubjectIndex(subject)
  const palette = ['#8fd6b4', '#b9a6db', '#f6e3b4', '#a9c86f']
  const platformTop = radius * 0.96
  const platform = new Mesh(
    new CylinderGeometry(radius * 0.64, radius * 0.58, 0.14, 18),
    new MeshStandardMaterial({ color: '#74b98e', roughness: 0.88 }),
  )
  platform.position.y = platformTop - 0.1
  platform.userData.type = 'planetPlatform'
  group.add(platform)

  const terrainPositions = Array.from({ length: 7 }, (_, index) => {
    const angle = (index / 7) * Math.PI * 2 + seed * 0.00001
    const spread = radius * (0.24 + ((seed + index * 17) % 5) * 0.045)
    return {
      x: Math.cos(angle) * spread,
      y: platformTop + 0.05,
      z: Math.sin(angle) * spread,
      scale: 0.7 + ((seed + index * 13) % 4) * 0.16,
      rotY: angle,
    }
  })
  addInstances(
    group,
    new CylinderGeometry(0.22, 0.25, 0.1, 8),
    new MeshStandardMaterial({ color: palette[seed % palette.length], roughness: 0.86 }),
    terrainPositions,
    'planetTerrain',
  )

  const treePositions = Array.from({ length: 5 }, (_, index) => {
    const angle = (index / 5) * Math.PI * 2 + 0.35 + seed * 0.00002
    const spread = radius * 0.48
    return {
      x: Math.cos(angle) * spread,
      y: platformTop + 0.36,
      z: Math.sin(angle) * spread,
      scale: 0.8 + ((seed + index * 7) % 3) * 0.18,
    }
  })
  addInstances(
    group,
    new ConeGeometry(0.16, 0.55, 7),
    new MeshStandardMaterial({ color: '#5f9c70', roughness: 0.9, flatShading: true }),
    treePositions,
    'planetTree',
  )

  const continentTransforms = Array.from({ length: 6 }, (_, index) => {
    const angle = (index / 6) * Math.PI * 2 + seed * 0.00004
    const height = 0.15 + ((seed + index * 19) % 4) * 0.12
    const radial = Math.sqrt(Math.max(0.1, 1 - height * height)) * radius * 0.94
    return {
      x: Math.cos(angle) * radial,
      y: height * radius,
      z: Math.sin(angle) * radial,
      scale: 0.28 + ((seed + index * 11) % 3) * 0.06,
      rotY: angle,
    }
  })
  addInstances(
    group,
    new SphereGeometry(1, 10, 6),
    new MeshStandardMaterial({ color: '#6fb78d', roughness: 0.9, flatShading: true }),
    continentTransforms,
    'planetContinent',
  )

  const atmosphere = new Mesh(
    new SphereGeometry(radius * 1.08, 24, 16),
    new MeshBasicMaterial({
      color: '#b9a6db', transparent: true, opacity: 0.09, depthWrite: false, side: DoubleSide,
    }),
  )
  atmosphere.userData.type = 'planetAtmosphere'
  group.add(atmosphere)
  return platformTop
}

function addIslandDiorama(group: Group, familyId: string, closeUp = false): void {
  const seed = stableSubjectIndex(`${familyId}:diorama`)
  if (closeUp) {
    const mainCliff = new Mesh(
      new ConeGeometry(1.75, 3.8, 11),
      new MeshStandardMaterial({ color: '#8e7465', roughness: 0.92, flatShading: true }),
    )
    mainCliff.rotation.x = Math.PI
    mainCliff.position.y = -2.35
    mainCliff.userData.type = 'islandCliff'
    group.add(mainCliff)
  }
  const cliffPositions = Array.from({ length: 7 }, (_, index) => {
    const angle = (index / 7) * Math.PI * 2 + seed * 0.00001
    return {
      x: Math.cos(angle) * 0.9,
      y: (closeUp ? -1.8 : -0.95) - ((seed + index * 11) % 4) * 0.12,
      z: Math.sin(angle) * 0.72,
      scale: 0.7 + ((seed + index * 5) % 4) * 0.14,
      rotY: angle,
    }
  })
  addInstances(
    group,
    new ConeGeometry(0.32, 1.2, 6),
    new MeshStandardMaterial({ color: '#8e7465', roughness: 0.94, flatShading: true }),
    cliffPositions,
    'islandCliff',
  )

  const pad = new Mesh(
    new CylinderGeometry(0.62, 0.68, 0.1, 16),
    new MeshStandardMaterial({ color: '#e4d2a8', roughness: 0.82 }),
  )
  pad.position.y = 0.24
  pad.userData.type = 'islandLandmarkPad'
  group.add(pad)

  const treeCount = closeUp ? 20 : 14
  const treePositions = Array.from({ length: treeCount }, (_, index) => {
    const angle = (index / treeCount) * Math.PI * 2 + seed * 0.00002
    const spread = 0.85 + (index % 4) * 0.22 + ((seed + index * 3) % 3) * 0.05
    return {
      x: Math.cos(angle) * spread,
      y: 0.5,
      z: Math.sin(angle) * spread * 0.72,
      scale: 0.62 + ((seed + index * 9) % 3) * 0.16,
    }
  })
  addInstances(
    group,
    new ConeGeometry(0.18, 0.56, 7),
    new MeshStandardMaterial({ color: '#5f9c70', roughness: 0.9, flatShading: true }),
    treePositions,
    'islandTree',
  )

  const flowerCount = closeUp ? 28 : 18
  const flowerPositions = Array.from({ length: flowerCount }, (_, index) => {
    const angle = (index / flowerCount) * Math.PI * 2 + seed * 0.00003
    const spread = 0.52 + (index % 6) * 0.19 + ((seed + index * 7) % 4) * 0.04
    return {
      x: Math.cos(angle) * spread,
      y: 0.32,
      z: Math.sin(angle) * spread * 0.66,
      scale: 0.55 + ((seed + index) % 3) * 0.13,
    }
  })
  addInstances(
    group,
    new IcosahedronGeometry(0.09, 0),
    new MeshStandardMaterial({ color: '#e5a85c', roughness: 0.76 }),
    flowerPositions,
    'islandFlower',
  )

  const grassPatchCount = closeUp ? 18 : 12
  const grassPatchPositions = Array.from({ length: grassPatchCount }, (_, index) => {
    const angle = (index / grassPatchCount) * Math.PI * 2 + seed * 0.00004
    const radius = 0.35 + ((index * 13 + seed) % 10) * 0.13
    return {
      x: Math.cos(angle) * radius,
      y: 0.28,
      z: Math.sin(angle) * radius * 0.7,
      scale: 0.45 + ((seed + index * 5) % 4) * 0.12,
    }
  })
  addInstances(
    group,
    new SphereGeometry(0.16, 8, 6),
    new MeshStandardMaterial({ color: '#8cc99a', roughness: 0.94 }),
    grassPatchPositions,
    'islandGrassPatch',
  )

  const pebbleCount = closeUp ? 14 : 10
  const pebblePositions = Array.from({ length: pebbleCount }, (_, index) => {
    const angle = (index / pebbleCount) * Math.PI * 2 + seed * 0.00005
    const radius = 0.55 + ((index * 7 + seed) % 8) * 0.13
    return {
      x: Math.cos(angle) * radius,
      y: 0.34,
      z: Math.sin(angle) * radius * 0.7,
      scale: 0.32 + ((seed + index * 3) % 3) * 0.1,
    }
  })
  addInstances(
    group,
    new IcosahedronGeometry(0.08, 0),
    new MeshStandardMaterial({ color: '#b9a6db', roughness: 0.9, flatShading: true }),
    pebblePositions,
    'islandPebble',
  )
}

function addCloseUpClouds(root: Group): void {
  const cloud = new Mesh(
    new SphereGeometry(0.9, 12, 8),
    new MeshBasicMaterial({ color: '#e8dcf8', transparent: true, opacity: 0.18, depthWrite: false }),
  )
  cloud.scale.set(1.8, 0.42, 0.8)
  cloud.position.set(-2.4, -0.4, -1.2)
  cloud.userData.type = 'islandCloudBank'
  root.add(cloud)
  const second = cloud.clone()
  second.position.set(2.6, -0.8, -1.4)
  second.scale.set(1.5, 0.38, 0.7)
  second.userData.type = 'islandCloudBank'
  root.add(second)
}

function addCloseUpDecor(root: Group): void {
  const propGroup = new Group()
  propGroup.scale.setScalar(0.38)
  root.add(propGroup)
  const house = new Group()
  const houseBody = new Mesh(
    new BoxGeometry(1.05, 0.85, 0.8),
    new MeshStandardMaterial({ color: '#f6e3b4', roughness: 0.82 }),
  )
  houseBody.position.set(-1.35, 1.05, 0.45)
  houseBody.userData.type = 'decorHouse'
  const roofPanels: Mesh[] = []
  for (const side of [-1, 1]) {
    const panel = new Mesh(
      new BoxGeometry(0.68, 0.12, 0.96),
      new MeshStandardMaterial({ color: '#e59a86', roughness: 0.78, flatShading: true }),
    )
    panel.position.set(-1.35 + side * 0.33, 1.62, 0.45)
    panel.rotation.z = side * 0.58
    panel.userData.type = 'decorRoofPanel'
    roofPanels.push(panel)
  }
  const window = new Mesh(
    new BoxGeometry(0.24, 0.24, 0.02),
    new MeshStandardMaterial({ color: '#ffd98a', emissive: '#f4b95f', emissiveIntensity: 0.5, roughness: 0.4 }),
  )
  window.position.set(-1.35, 1.08, 0.87)
  window.userData.type = 'decorWindow'
  const door = new Mesh(
    new BoxGeometry(0.24, 0.36, 0.03),
    new MeshStandardMaterial({ color: '#a86b4e', roughness: 0.8 }),
  )
  door.position.set(-1.35, 0.78, 0.87)
  door.userData.type = 'decorDoor'
  house.add(houseBody, ...roofPanels, window, door)
  propGroup.add(house)
  addInstances(
    propGroup,
    new IcosahedronGeometry(0.12, 0),
    new MeshStandardMaterial({ color: '#e59a86', roughness: 0.8 }),
    [
      { x: -1.85, y: 0.72, z: 0.25 }, { x: -1.62, y: 0.72, z: 0.42 },
      { x: 0.68, y: 0.72, z: -0.72 }, { x: 0.94, y: 0.72, z: -0.64 },
    ],
    'decorFlowerBed',
  )

  const flagPole = new Mesh(
    new CylinderGeometry(0.045, 0.05, 1.15, 8),
    new MeshStandardMaterial({ color: '#d9c9a3', roughness: 0.8 }),
  )
  flagPole.position.set(-0.92, 1.55, 0.6)
  flagPole.userData.type = 'decorFlag'
  const flag = new Mesh(
    new BoxGeometry(0.45, 0.28, 0.03),
    new MeshStandardMaterial({ color: '#e59a86', roughness: 0.75 }),
  )
  flag.position.set(-0.7, 1.96, 0.6)
  propGroup.add(flagPole, flag)

  const dome = new Mesh(
    new SphereGeometry(0.58, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    new MeshStandardMaterial({ color: '#79b7d6', roughness: 0.35, metalness: 0.1 }),
  )
  dome.position.set(0.05, 0.72, 0.18)
  dome.userData.type = 'decorDome'
  propGroup.add(dome)
  const bell = new Mesh(
    new ConeGeometry(0.18, 0.3, 12),
    new MeshStandardMaterial({ color: '#f6e3b4', emissive: '#f2cb63', emissiveIntensity: 0.45, roughness: 0.5 }),
  )
  bell.position.set(0.05, 0.82, 0.18)
  bell.userData.type = 'decorBell'
  propGroup.add(bell)
  addInstances(
    propGroup,
    new SphereGeometry(0.08, 10, 8),
    new MeshStandardMaterial({ color: '#ffd98a', emissive: '#f2cb63', emissiveIntensity: 0.6, roughness: 0.4 }),
    [{ x: -0.5, y: 0.9, z: 0.1 }, { x: 0.15, y: 0.9, z: 0.18 }, { x: 0.7, y: 0.9, z: 0.05 }],
    'decorPathLamp',
  )

  const pond = new Mesh(
    new CylinderGeometry(0.62, 0.48, 0.08, 18),
    new MeshStandardMaterial({ color: '#79b7d6', roughness: 0.42, emissive: '#3d6d9a', emissiveIntensity: 0.12 }),
  )
  pond.position.set(1.42, 0.62, 0.82)
  pond.userData.type = 'decorPond'
  propGroup.add(pond)

  const waterfall = new Mesh(
    new BoxGeometry(0.22, 1.5, 0.12),
    new MeshStandardMaterial({ color: '#8fc8e8', roughness: 0.35, transparent: true, opacity: 0.82 }),
  )
  waterfall.position.set(1.68, 0.15, 1.42)
  waterfall.userData.type = 'decorWaterfall'
  propGroup.add(waterfall)

  addInstances(
    propGroup,
    new CylinderGeometry(0.18, 0.2, 0.09, 10),
    new MeshStandardMaterial({ color: '#e4d2a8', roughness: 0.86 }),
    [-0.95, -0.78, -0.61, -0.44, -0.27, -0.1, 0.07, 0.24, 0.41, 0.58, 0.75, 0.92].map((x, index) => ({ x, y: 0.84 + (index % 4) * 0.025, z: -0.22 + (index % 4) * 0.07 })),
    'decorPathStone',
  )

  const bridge = new Mesh(
    new BoxGeometry(0.95, 0.12, 0.28),
    new MeshStandardMaterial({ color: '#c9a879', roughness: 0.84 }),
  )
  bridge.position.set(0.86, 0.9, 0.58)
  bridge.rotation.y = -0.32
  bridge.userData.type = 'decorBridge'
  propGroup.add(bridge)

  const arch = new Group()
  for (const side of [-0.24, 0.24]) {
    const post = new Mesh(
      new CylinderGeometry(0.1, 0.12, 0.68, 8),
      new MeshStandardMaterial({ color: '#b7aa9b', roughness: 0.9 }),
    )
    post.position.set(side, 1.02, 0.03)
    post.userData.type = 'decorArch'
    arch.add(post)
  }
  const archTop = new Mesh(
    new TorusGeometry(0.24, 0.09, 8, 14, Math.PI),
    new MeshStandardMaterial({ color: '#b7aa9b', roughness: 0.9 }),
  )
  archTop.position.set(0, 1.34, 0.03)
  archTop.userData.type = 'decorArch'
  arch.add(archTop)
  const gate = new Mesh(
    new BoxGeometry(0.38, 0.62, 0.08),
    new MeshStandardMaterial({ color: '#8c7a68', roughness: 0.82 }),
  )
  gate.position.set(0, 1.02, 0.06)
  gate.userData.type = 'decorGate'
  arch.add(gate)
  const lock = new Mesh(
    new TorusGeometry(0.08, 0.03, 6, 10),
    new MeshStandardMaterial({ color: '#f2cb63', roughness: 0.5, emissive: '#8a5a2a', emissiveIntensity: 0.2 }),
  )
  lock.position.set(0, 1.02, 0.12)
  lock.userData.type = 'decorLock'
  arch.add(lock)
  arch.position.set(1.15, 0, 0.4)
  propGroup.add(arch)
}

function buildPlanet(subject: UniverseModel['subjects'][number], assets?: UniverseAssetSet, modelSubjectCount = 0): Group {
  const group = new Group()
  const positions = layoutUniverse([subject])[0]
  group.position.set(positions.x, positions.y, positions.z)
  const style = STATE_STYLE[subject.families[0]?.status ?? 'available']
  const planetColors = ['#8fd6b4', '#79b7d6', '#f6e3b4', '#e59a86', '#b9a6db', '#d99a6c', '#a9c86f', '#87b5c9']
  const islandBody = new Mesh(
    new CylinderGeometry(1.78, 1.42, 0.56, 14),
    new MeshStandardMaterial({
      color: planetColors[stableSubjectIndex(subject.subject) % planetColors.length],
      roughness: 0.78,
      flatShading: false,
    }),
  )
  islandBody.position.y = -0.26
  islandBody.userData = {
    type: 'planet', subject: subject.subject, landmark: subject.landmark, level: subject.level,
    visualState: subject.families[0]?.status ?? 'available', shape: style.shape,
    glyph: style.glyph, glowColor: style.glow,
  }
  group.add(islandBody)
  if (assets) {
    const subjectKey = subject.subject in COMPOUND_SUBJECT_PARTS ? subject.subject : 'chinese'
    const building = assets.glbs.get(`castle-${subjectKey}`)
    if (building) {
      const art = addCastleArtClone(group, building, {
        type: 'planetLandmarkArt', subject: subject.subject,
      }, { x: 0, y: 1.75, z: 0 }, 4.2, subjectKey)
      if (art) art.name = `Subject_${subjectKey}`
    }
    const kit = assets.glbs.get('landmark-kit')
    const clone = addArtClone(group, kit, `Subject_${subjectKey}_${COMPOUND_SUBJECT_PARTS[subjectKey][0]}`, {
      type: 'planetKitArt', subject: subject.subject,
    }, { x: 0, y: 3.05, z: 0 }, 2.2, true, compoundSubjectRule(subjectKey))
    if (clone) clone.name = `Subject_${subjectKey}_kit`
    const decor = assets.glbs.get('planet-decor')
    const artName = subjectArtName(subject.landmark)
    const detail = addArtClone(group, decor, artName, {
      type: 'planetArt', subject: subject.subject,
    }, { x: 0, y: 2.45, z: 0 }, 1.35, true)
    if (detail) detail.name = artName
  }
  group.userData.subject = subject.subject
  return group
}

function addDomainProp(group: Group, family: UniverseModel['subjects'][number]['families'][number], subject: string): void {
  const domain = `${subject} ${family.domain}`.toLowerCase()
  const material = new MeshStandardMaterial({
    color: '#f3d9a4', roughness: 0.68, emissive: '#8a5a2a', emissiveIntensity: 0.12,
  })
  const add = (geometry: BufferGeometry, x: number, y: number, z: number, rotation = 0): Mesh => {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.rotation.z = rotation
    mesh.userData = { type: 'domainProp', domain: family.domain, subject }
    group.add(mesh)
    return mesh
  }
  if (/fraction|frac|score|分数/.test(domain)) {
    add(new CylinderGeometry(0.58, 0.58, 0.14, 22), -0.26, 1.16, 0, Math.PI / 2)
    add(new BoxGeometry(0.15, 0.82, 0.08), 0.46, 1.18, 0.06, -0.35)
    add(new BoxGeometry(0.38, 0.36, 0.08), 0.46, 1.42, 0.06)
  } else if (/decimal|小数|measurement|measure/.test(domain)) {
    add(new BoxGeometry(1.25, 0.42, 0.12), 0, 1.18, 0)
    add(new BoxGeometry(0.42, 0.08, 0.14), -0.32, 1.02, 0.02)
  } else if (/percent|百分|ratio|比例/.test(domain)) {
    add(new TorusGeometry(0.42, 0.09, 8, 20), -0.36, 1.18, 0)
    add(new BoxGeometry(0.2, 0.74, 0.1), 0.42, 1.16, 0, -0.6)
    add(new BoxGeometry(0.2, 0.74, 0.1), 0.42, 1.16, 0, 0.6)
  } else if (/geometry|几何|graph|data/.test(domain)) {
    add(new ConeGeometry(0.45, 0.82, 4), 0, 1.18, 0)
    add(new CylinderGeometry(0.5, 0.5, 0.1, 6), 0, 0.82, 0)
  } else {
    add(new BoxGeometry(0.72, 0.56, 0.14), 0, 1.16, 0)
    add(new ConeGeometry(0.46, 0.36, 4), 0, 1.58, 0)
  }
}

function buildIsland(
  family: UniverseModel['subjects'][number]['families'][number],
  subject: string,
  subjectFamilies: UniverseModel['subjects'][number]['families'] = [family],
  assets?: UniverseAssetSet,
  closeUp = false,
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
    new MeshStandardMaterial({ color: '#8e7465', roughness: 0.9, flatShading: true, map: surfaceTexture('rock') ?? undefined }),
  )
  rock.rotation.x = Math.PI
  rock.position.y = -0.92
  rock.userData = { type: 'islandRock', islandId: family.id }
  group.add(rock)
  const grassGeometry = new CylinderGeometry(1.92, 1.76, 0.32, 16, 1)
  const grassPosition = grassGeometry.getAttribute('position')
  for (let i = 0; i < grassPosition.count; i += 1) {
    const x = grassPosition.getX(i)
    const z = grassPosition.getZ(i)
    const radius = Math.hypot(x, z)
    if (radius < 0.2) continue
    const angle = Math.atan2(z, x)
    const irregular = 1 + Math.sin(angle * 3 + stableSubjectIndex(family.id) * 0.001) * 0.09
      + Math.cos(angle * 5 + stableSubjectIndex(subject) * 0.002) * 0.05
    grassPosition.setX(i, x * irregular)
    grassPosition.setZ(i, z * irregular)
  }
  grassPosition.needsUpdate = true
  grassGeometry.computeVertexNormals()
  const grass = new Mesh(
    grassGeometry,
    new MeshStandardMaterial({ color: '#74b98e', roughness: 0.82, map: surfaceTexture('grass') ?? undefined }),
  )
  if (closeUp) grass.scale.set(1, 0.32, 1)
  group.add(grass)
  group.userData = {
    type: 'island', islandId: family.id, visualState: family.status,
    shape: style.shape, glyph: style.glyph, glowColor: style.glow,
    displayName: family.domain || family.label,
  }
  grass.userData = { ...group.userData, type: 'islandSurface', displayName: family.domain || family.label }
  addDomainProp(group, { ...family, domain: domainDomain(family.domain, subject) }, subject)
  if (closeUp) {
    const signature = new Mesh(
      new CylinderGeometry(0.7, 0.86, 1.1, 18),
      new MeshStandardMaterial({ color: '#f6e3b4', roughness: 0.72, emissive: '#8a5a2a', emissiveIntensity: 0.1 }),
    )
    signature.position.set(-1.2, 1.1, -0.35)
    signature.scale.set(1, 1.1, 1)
    signature.userData.type = 'CloseUpLandmark'
    group.add(signature)
    const roof = new Mesh(
      new ConeGeometry(0.82, 0.62, 4),
      new MeshStandardMaterial({ color: '#e59a86', roughness: 0.78, flatShading: true }),
    )
    roof.position.set(-1.2, 1.92, -0.35)
    roof.rotation.y = Math.PI / 4
    roof.userData.type = 'CloseUpRoof'
    group.add(roof)
    const fractionDisc = new Mesh(
      new CylinderGeometry(0.74, 0.74, 0.14, 24),
      new MeshStandardMaterial({ color: '#f6e3b4', roughness: 0.68, emissive: '#8a5a2a', emissiveIntensity: 0.08 }),
    )
    fractionDisc.rotation.x = Math.PI / 2
    fractionDisc.scale.setScalar(0.65)
    fractionDisc.position.set(1.08, 1.42, -0.42)
    fractionDisc.userData.type = 'CloseUpFractionDisc'
    group.add(fractionDisc)
    const fractionHalf = new Mesh(
      new CylinderGeometry(0.37, 0.37, 0.16, 24, 1, false, 0, Math.PI),
      new MeshStandardMaterial({ color: '#e59a86', roughness: 0.7 }),
    )
    fractionHalf.rotation.x = Math.PI / 2
    fractionHalf.scale.setScalar(0.65)
    fractionHalf.position.set(1.08, 1.42, -0.35)
    fractionHalf.userData.type = 'CloseUpFractionDisc'
    group.add(fractionHalf)
  }

  const landmarks = assets?.glbs.get('island-landmarks')
  const kit = assets?.glbs.get('landmark-kit')
  const buildingSubject = closeUp ? subject : domainBuildingSubject(subject, family.domain)
  const subjectBuilding = assets?.glbs.get(`castle-${buildingSubject}`)
  if (subjectBuilding) {
    addCastleArtClone(group, subjectBuilding, {
      type: closeUp ? 'closeUpCastleArt' : 'domainCastleArt', subject, domain: family.domain,
    }, { x: closeUp ? -0.75 : 0, y: 0.82, z: closeUp ? -0.25 : 0 }, closeUp ? 1.15 : 2.2, buildingSubject)
  }
  if (!closeUp) {
    addGlyphSprite(group, 'domainGlyph', domainGlyph(domainDomain(family.domain, subject)), '#fff6d8',
      { x: 0, y: 3.45, z: 0.25 }, 1.7)
  }
  const domainRule = compoundDomainRule(domainDomain(family.domain, subject))
  if (kit && domainRule) {
    const key = compoundDomainKey(domainDomain(family.domain, subject))!
    const prefix = `Domain_${key}_`
    const partKey = COMPOUND_DOMAIN_PART_KEYS[key] ?? key.toLowerCase()
    addArtClone(group, kit, `${prefix}${COMPOUND_DOMAIN_PARTS[partKey]?.[0] ?? 'Domain'}`, {
      type: 'domainLandmarkArt', subject, domain: family.domain,
    }, { x: 0, y: 1.05, z: closeUp ? 0.2 : 0 }, closeUp ? 1.15 : 1.65, true, domainRule)
  }
  if (closeUp && kit) {
    const closeUpSpecs = [
      ['cottage', -1.05, 0.5, { x: -1.05, y: 0.72, z: 0.95 }, 1.1],
      ['monument', 0.9, 0.5, { x: 0.85, y: 0.72, z: 0.2 }, 1.25],
      ['gate', 1.2, 0.4, { x: 1.25, y: 0.72, z: 1.05 }, 0.85],
      ['path', 0, 0.4, { x: -0.05, y: 0.72, z: 0.35 }, 0.9],
    ] as const
    for (const [key, _x, _y, position, scale] of closeUpSpecs) {
      const prefix = `CloseUp_${key === 'cottage' ? 'Cottage' : key === 'monument' ? 'FractionMonument' : key === 'gate' ? 'Gate' : 'Path'}_`
      addArtClone(group, kit, `${prefix}${CLOSE_UP_COMPOUND_PARTS[key][0]}`, {
        type: 'closeUpLandmarkArt', subject, domain: family.domain, landmark: key,
      }, position, scale, true, compoundCloseUpRule(key))
    }
  }
  addArtClone(group, landmarks, islandLandmarkArtName(landmarkId), {
    type: 'islandArt', subject: landmarkId, domain: family.domain,
  }, { x: 0, y: 0.9, z: 0 }, closeUp ? 0.7 : 1.4, true)
  const decor = assets?.glbs.get('planet-decor')
  const subjectArt = addArtClone(group, decor, subjectArtName(subject), {
    type: 'islandSubjectArt', subject, domain: family.domain,
  }, { x: 0.86, y: 0.55, z: 0.28 }, 1.65)
  if (subjectArt) subjectArt.name = `islandSubjectArt:${subjectArtName(subject)}`
  addIslandDiorama(group, family.id, closeUp)
  addInstances(
    group,
    new CylinderGeometry(1.42, 1.14, 0.34, 14),
    new MeshStandardMaterial({ color: '#a48a70', roughness: 0.94, flatShading: true, map: surfaceTexture('rock') ?? undefined }),
    Array.from({ length: 3 }, (_, index) => ({
      x: 0, y: -1.18 - index * 0.42, z: 0,
      scale: 1 - index * 0.16,
      rotY: index * 0.35,
    })),
    'islandStrata',
  )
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
    const clouds = new InstancedMesh(
      new SphereGeometry(0.9, 12, 8),
      new MeshBasicMaterial({ color: '#d8d8f5', transparent: true, opacity: 0.1, depthWrite: false }),
      12,
    )
    const cloudMatrix = new Matrix4()
    for (let index = 0; index < 12; index += 1) {
      const angle = (index / 12) * Math.PI * 2
      cloudMatrix.makeTranslation(Math.cos(angle) * 8.4, -2.6 + (index % 3) * 0.9, Math.sin(angle) * 7.4)
      clouds.setMatrixAt(index, cloudMatrix)
    }
    clouds.instanceMatrix.needsUpdate = true
    clouds.userData.type = 'cloudBank'
    root.add(clouds)
    const positions = layoutUniverse(model.subjects)
    const byId = new Map(positions.map((position) => [position.id, position]))
    const planetObjects = model.subjects.map((subject) => {
      const planet = buildPlanet(subject, assets, model.subjects.length)
      const layout = byId.get(subject.id)
      planet.scale.setScalar(layout?.main ? 0.64 : 0.56)
      root.add(planet)
      planet.traverse((obj) => {
        if (obj.userData.type === 'planet') pickTargets.push(obj)
      })
      return planet
    })
    const hero = planetObjects.find((planet) => planet.userData.subject === 'mathematics')
    const center = hero ? hero.position.clone() : new Vector3()
    if (!hero) {
      for (const planet of planetObjects) center.add(planet.position)
      center.divideScalar(Math.max(1, planetObjects.length))
    }
    for (const planet of planetObjects) {
      planet.position.sub(center)
    }
    addPlanetBodies(root, planetObjects)
    addSharedPlanetDiorama(root, planetObjects)
    addSharedPlanetParts(root, planetObjects)
    addSubjectSymbols(root, model.subjects, planetObjects)
    model.subjects.forEach((subject, index) => {
      const planet = planetObjects[index]
      if (!planet) return
      const badge = subjectBadge(subject.subject)
      addGlyphSprite(root, 'subjectBadge', badge.text, badge.color, {
        x: planet.position.x,
        y: planet.position.y + 2.8 * planet.scale.x + 0.35,
        z: planet.position.z + 0.15,
      }, 1.55)
    })
    addNavigationRoutes(root, planetObjects.map((planet) => planet.position))
    const bridgePoints: number[] = []
    for (const bridge of model.bridges) {
      const fromIndex = model.subjects.findIndex((subject) => subject.id === bridge.from_subject)
      const toIndex = model.subjects.findIndex((subject) => subject.id === bridge.to_subject)
      const from = planetObjects[fromIndex]?.position
      const to = planetObjects[toIndex]?.position
      if (!from || !to) continue
      bridgePoints.push(from.x, from.y, from.z, to.x, to.y, to.z)
    }
    if (bridgePoints.length) {
      const bridgeGeometry = new BufferGeometry()
      bridgeGeometry.setAttribute('position', new Float32BufferAttribute(bridgePoints, 3))
      const bridges = new LineSegments(
        bridgeGeometry,
        new LineBasicMaterial({ color: '#d5b7ff', transparent: true, opacity: 0.55, depthWrite: false, fog: false }),
      )
      bridges.userData = {
        type: 'bridge', count: model.bridges.length,
        sourceTypes: [...new Set(model.bridges.map((bridge) => bridge.source_type))],
        edgeCount: model.bridges.reduce((sum, bridge) => sum + bridge.edge_count, 0),
      }
      root.add(bridges)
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

    addInstances(
      root,
      new SphereGeometry(0.85, 20, 12),
      new MeshBasicMaterial({ color: '#e6e1ff', transparent: true, opacity: 0.11, depthWrite: false }),
      Array.from({ length: 8 }, (_, index) => {
        const angle = (index / 8) * Math.PI * 2
        const bankRadius = 5.6 + (index % 2) * 1.4
        return {
          x: Math.cos(angle) * bankRadius,
          y: -2.7 + (index % 3) * 0.7,
          z: Math.sin(angle) * bankRadius,
          scale: 1 + (index % 3) * 0.2,
          rotY: angle,
        }
      }),
      'cloudBank',
    )

    for (const family of subject?.families ?? []) {
      const island = buildIsland(family, subject.subject, subject.families, assets)
      island.scale.setScalar(1.25)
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
      stages: family?.stages ?? [],
    }, subject?.subject ?? '', subject?.families ?? [], assets, true)
    const closeUp = new Group()
    closeUp.scale.setScalar(3.6)
    closeUp.position.set(0, 0.25, 0)
    island.position.set(0, 0, 0)
    closeUp.add(island)
    root.add(closeUp)
    addCloseUpDecor(closeUp)
    addCloseUpClouds(closeUp)
    const path = new Mesh(
      new BoxGeometry(2.2, 0.08, 0.22),
      new MeshStandardMaterial({ color: '#d9c9a3', roughness: 0.9 }),
    )
    path.position.set(0, 0.72, 0)
    path.userData.type = 'path'
    closeUp.add(path)
    const rockMat = new MeshStandardMaterial({ color: '#9b846b', roughness: 0.9, flatShading: true })
    const leafMat = new MeshStandardMaterial({ color: '#6fb78d', roughness: 0.85, flatShading: true })
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2
      const decor = new Mesh(i % 2 === 0 ? new ConeGeometry(0.12, 0.34, 6) : new IcosahedronGeometry(0.13, 0), i % 2 === 0 ? leafMat : rockMat)
      decor.position.set(Math.cos(angle) * 0.78, 0.78, Math.sin(angle) * 0.35)
      decor.userData.type = 'decor'
      closeUp.add(decor)
    }
    const allPositions = layoutIsland(focusId ?? '', (family?.stages ?? []).map((stage) => stage.difficulty))
    for (let index = 0; index < allPositions.length - 1; index += 1) {
      const from = allPositions[index]
      const to = allPositions[index + 1]
      addRoute(closeUp, { x: from.x, y: 0.86, z: from.z }, { x: to.x, y: 0.86, z: to.z }, 'stageRoute', {
        fromStage: from.id,
        toStage: to.id,
      })
    }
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
      closeUp.add(pedestal)
      const body = station.children.find((child) => (child as Mesh).isMesh && (child as Object3D).userData.type === 'stage') as Mesh | undefined
      body?.scale.setScalar(1.6)
      body?.position.set(position.x, 0.86, position.z)
      station.userData.displayName = `stage-${stage.difficulty}`
      closeUp.add(station)
      station.traverse((obj) => {
        if (obj.userData.type === 'stage') pickTargets.push(obj)
      })
      const stations = assets?.glbs.get('stage-stations')
      const artName = stage.difficulty >= 3 ? 'StageChallenge' : stage.difficulty === 2 ? 'StageAdvanced' : 'StageBasic'
      addArtClone(closeUp, stations, artName, {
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
        if (!type || type === 'star' || type === 'cloud' || type === 'cloudBank' || type === 'islandCloudBank' || type === 'navigationOrbit') return
        bounds.expandByObject(obj)
      })
      return bounds.isEmpty() ? new Box3().setFromObject(root) : bounds
    },
    dispose: () => {
      pickTargets.length = 0
      root.traverse((obj) => {
        const sprite = obj as Sprite
        if (sprite.isSprite) {
          sprite.material.map?.dispose()
          sprite.material.dispose()
          return
        }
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
  releaseGeneratedArt()
  surfaceTextures.forEach((texture) => texture.dispose())
  surfaceTextures.clear()
}
