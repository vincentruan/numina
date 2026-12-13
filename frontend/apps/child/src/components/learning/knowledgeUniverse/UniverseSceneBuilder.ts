/**
 * Four-level scene builder for My Knowledge Universe.
 *
 * A: staggered 3D subject dioramas; B: sculpted floating domain islands with
 * curved arrow routes; C: single hero island with waterfall, stepping-stone path,
 * and cottage -> dome -> lock-gate progression.
 */
import {
  Box3,
  CanvasTexture,
  CatmullRomCurve3,
  ConeGeometry,
  CylinderGeometry,
  BoxGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  BufferGeometry,
  type Material,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { layoutIsland, layoutPlanet, layoutUniverse } from './universeLayout'
import { UNIVERSE_SPRITES } from './spriteManifest'
import type { UniverseModel, UniverseStatus } from './universeData'
import type { UniverseAssetSet } from './UniverseAssets'
import type { UniverseSpriteTexture } from './UniverseSprites'
import type { NuminaAssetKey, NuminaAssetSet, NuminaMotion } from './NuminaAssetRuntime'

export type UniverseSceneLevel = 'universe' | 'planet' | 'island'

export type UniverseSpriteTextures = ReadonlyMap<string, UniverseSpriteTexture>

export interface UniverseScene {
  root: Group
  pickTargets: Object3D[]
  /** Whole world groups, used for framing: pick colliders are much smaller than the art. */
  framingTargets: Object3D[]
  numinaAnimator?: NuminaAssetSet['animator']
  dispose(): void
  getBounds(): Box3
}

function attachNuminaArt(
  parent: Object3D,
  bundle: NuminaAssetSet | undefined,
  key: NuminaAssetKey,
  position: { x: number; y: number; z: number },
  scale: number,
  motion: NuminaMotion,
  linkId: string,
): void {
  const source = bundle?.get(key)
  if (!source) return
  const art = source.clone(true)
  art.position.set(position.x, position.y, position.z)
  art.scale.setScalar(scale)
  art.userData.type = 'numinaArt'
  art.userData.numinaAsset = key
  art.userData.numinaMotion = motion
  art.userData.linkId = linkId
  art.traverse((obj) => {
    obj.userData.numinaInstance = true
    if ((obj as Mesh).isMesh) obj.userData.sharedArt = true
  })
  bundle?.animator.register(art, motion)
  parent.add(art)
}

function numinaKeyForSubject(subject: string): NuminaAssetKey[] {
  if (subject === 'chinese') return ['book', 'cottage']
  if (subject === 'mathematics') return ['balanceScale', 'fractionPie']
  if (subject === 'ethics_law') return ['balanceScale', 'cottage']
  if (subject === 'information_technology' || subject === 'science') return ['observatory', 'planet']
  return ['tree', 'island']
}

function numinaKeyForDomain(domain: string): NuminaAssetKey {
  const value = domain.toLowerCase()
  if (/ratio|比例/.test(value)) return 'planet'
  if (/fraction|分数|percent|百分|decimal|小数|geometry|几何/.test(value)) return 'fractionPie'
  if (/law|道德|法治|balance/.test(value)) return 'balanceScale'
  if (/science|technology|information|科学|信息|技术/.test(value)) return 'observatory'
  if (/language|reading|chinese|english|语文|英语|阅读/.test(value)) return 'book'
  return 'island'
}

function numinaKeyForStage(stage: { difficulty: number; status: UniverseStatus }): NuminaAssetKey {
  if (stage.difficulty >= 3 || stage.status === 'locked') return 'portal'
  if (stage.difficulty === 2) return 'fractionPie'
  return 'cottage'
}

function spriteEntry(id: string) {
  return UNIVERSE_SPRITES.find((entry) => entry.id === id)
}

/** Camera-facing prerendered art. Planes are visual-only; raycasting stays on pick colliders. */
function addSpriteArt(
  parent: Object3D,
  textures: UniverseSpriteTextures | undefined,
  id: string,
  position: { x: number; y: number; z: number },
  scale = 1,
): boolean {
  const texture = textures?.get(id)
  const entry = spriteEntry(id)
  if (!texture || !entry) return false
  const mesh = new Mesh(
    new PlaneGeometry(entry.worldWidth * scale, entry.worldHeight * scale),
    new MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
    }),
  )
  mesh.position.set(position.x, position.y, position.z)
  mesh.userData.type = 'spriteArt'
  mesh.userData.spriteId = id
  // Camera orbit changes theta; a fixed +Z quad becomes edge-on after a quarter turn.
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    mesh.quaternion.copy(camera.quaternion)
  }
  parent.add(mesh)
  return true
}

const STATE_STYLE: Record<UniverseStatus, { shape: string; glyph: string; glow: string; saturation: number }> = {
  mastered: { shape: 'star', glyph: '✓', glow: '#f2cb63', saturation: 1 },
  learning: { shape: 'ring', glyph: '◐', glow: '#6fd6c8', saturation: 1 },
  available: { shape: 'orb', glyph: '•', glow: '#8bb8f0', saturation: 0.9 },
  review: { shape: 'pulse', glyph: '↻', glow: '#e5a85c', saturation: 1 },
  locked: { shape: 'lock', glyph: '⊘', glow: '#7b8299', saturation: 0.35 },
}

const generatedArtResources = new Set<BufferGeometry | Material>()
const surfaceTextures = new Map<string, CanvasTexture>()
const glyphTextures = new Map<string, CanvasTexture>()

function trackResource<T extends BufferGeometry | Material>(resource: T): T {
  generatedArtResources.add(resource)
  return resource
}

function releaseGeneratedArt(): void {
  generatedArtResources.forEach((resource) => resource.dispose())
  generatedArtResources.clear()
  glyphTextures.forEach((texture) => texture.dispose())
  glyphTextures.clear()
}

function stableSubjectIndex(subject: string): number {
  let hash = 2166136261
  for (let i = 0; i < subject.length; i += 1) {
    hash ^= subject.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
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
    grass: ['#57aa68', '#73c67f', '#4a985b'],
    rock: ['#8a5d4a', '#a37159', '#6e4738'],
  }
  const palette = palettes[kind]
  ctx.fillStyle = palette[0]
  ctx.fillRect(0, 0, 128, 128)
  let seed = kind === 'planet' ? 11 : kind === 'grass' ? 29 : 47
  const next = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  for (let i = 0; i < 160; i += 1) {
    ctx.globalAlpha = 0.14 + next() * 0.2
    ctx.fillStyle = palette[1 + (i % 2)]
    const radius = 3 + next() * 10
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

function glyphPlateTexture(text: string, color: string): CanvasTexture | null {
  if (typeof document === 'undefined') return null
  const key = `${text}|${color}`
  const cached = glyphTextures.get(key)
  if (cached) return cached
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 512
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.clearRect(0, 0, 512, 512)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '900 250px ui-rounded, "Arial Rounded MT Bold", system-ui, sans-serif'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = 'rgba(66,42,98,0.92)'
  ctx.lineWidth = 30
  ctx.strokeText(text, 256, text.includes('/') ? 250 : 270)
  ctx.fillStyle = color
  ctx.fillText(text, 256, text.includes('/') ? 250 : 270)
  const texture = new CanvasTexture(canvas)
  texture.needsUpdate = true
  glyphTextures.set(key, texture)
  return texture
}

function addGlyphPlate(parent: Object3D, text: string, color: string,
  position: { x: number; y: number; z: number }, size: number): boolean {
  const texture = glyphPlateTexture(text, color)
  if (!texture) return false
  const mesh = new Mesh(
    new PlaneGeometry(size, size),
    trackResource(new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, toneMapped: false })),
  )
  mesh.position.set(position.x, position.y, position.z)
  mesh.userData.type = 'spriteArt'
  mesh.userData.glyphPlate = text
  mesh.onBeforeRender = (_renderer, _scene, camera) => { mesh.quaternion.copy(camera.quaternion) }
  parent.add(mesh)
  return true
}

function addStarfield(root: Group): void {
  const starMat = new MeshBasicMaterial({ color: '#e8ecff', transparent: true, opacity: 0.78, fog: false })
  const starGeom = new SphereGeometry(0.04, 6, 4)
  const stars = new InstancedMesh(starGeom, starMat, 110)
  const transform = new Object3D()
  for (let i = 0; i < 110; i += 1) {
    const angle = (i * 2.39996) % (Math.PI * 2)
    const radius = 14 + (i % 15) * 1.4
    transform.position.set(
      Math.cos(angle) * radius * 0.85,
      ((i % 17) - 8) * 1.15,
      -6 - (i % 9) * 1.5,
    )
    const s = 0.6 + (i % 4) * 0.35
    transform.scale.setScalar(s)
    transform.updateMatrix()
    stars.setMatrixAt(i, transform.matrix)
  }
  stars.instanceMatrix.needsUpdate = true
  stars.userData.type = 'star'
  root.add(stars)
}

function addStarSparkles(root: Group): void {
  const material = new MeshBasicMaterial({ color: '#fff2b8', transparent: true, opacity: 0.92, fog: false })
  const geometry = new SphereGeometry(0.075, 8, 6)
  const sparkles = new InstancedMesh(geometry, material, 24)
  const transform = new Object3D()
  for (let index = 0; index < 24; index += 1) {
    const angle = (index * 2.39996) % (Math.PI * 2)
    const radius = 11 + (index % 7) * 1.8
    transform.position.set(
      Math.cos(angle) * radius,
      -4 + (index % 11) * 1.05,
      -7 - (index % 5) * 1.7,
    )
    const scale = index % 3 === 0 ? 1.5 : 1
    transform.scale.setScalar(scale)
    transform.updateMatrix()
    sparkles.setMatrixAt(index, transform.matrix)
  }
  sparkles.instanceMatrix.needsUpdate = true
  sparkles.userData.type = 'starSparkle'
  root.add(sparkles)
}

function addCreamCloudBanks(root: Group): void {
  const group = new Group()
  group.userData.type = 'cloudBank'
  const material = new MeshBasicMaterial({ color: '#ffeedf', transparent: true, opacity: 0.36, depthWrite: false })
  const geometry = new SphereGeometry(1, 14, 10)
  for (const cloud of [
    { x: -7.2, y: -5.6, z: -6.8, sx: 3.4, sy: 1.05 },
    { x: 7.4, y: -5.2, z: -6.6, sx: 3.1, sy: 0.95 },
    { x: -6.8, y: 5.8, z: -7.4, sx: 2.7, sy: 0.85 },
  ]) {
    for (const [ox, oy, scale] of [[0, 0, 1], [-0.72, -0.12, 0.72], [0.76, -0.08, 0.68]]) {
      const puff = new Mesh(geometry, material)
      puff.position.set(cloud.x + ox * cloud.sx, cloud.y + oy * cloud.sy, cloud.z)
      puff.scale.set(cloud.sx * scale, cloud.sy * scale, cloud.sy * scale)
      puff.userData.type = 'cloud'
      group.add(puff)
    }
  }
  root.add(group)
}

function addSoftClouds(root: Group, placements: Array<{ x: number; y: number; z: number; sx: number; sy: number; opacity?: number }>): void {
  const group = new Group()
  group.userData.type = 'cloudBank'
  const mat = new MeshBasicMaterial({
    color: '#d8cef2',
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  })
  const geom = new SphereGeometry(1, 14, 10)
  for (const p of placements) {
    const puffMat = p.opacity !== undefined
      ? new MeshBasicMaterial({ color: '#dcd2f4', transparent: true, opacity: p.opacity, depthWrite: false })
      : mat
    for (const [ox, oy, oz, scale] of [
      [0, 0, 0, 1],
      [-0.65, -0.1, 0.1, 0.72],
      [0.68, -0.08, 0.08, 0.76],
    ]) {
      const puff = new Mesh(geom, puffMat)
      puff.position.set(p.x + ox * p.sx, p.y + oy * p.sy, p.z + oz)
      puff.scale.set(p.sx * scale, p.sy * scale, p.sy * scale)
      puff.userData.type = 'cloud'
      group.add(puff)
    }
  }
  root.add(group)
}

function addSaturnBackground(root: Group): void {
  const saturn = new Group()
  saturn.position.set(-4.6, 6.2, -9.2)
  saturn.userData.type = 'cloudBank'
  const planet = new Mesh(
    new SphereGeometry(1.15, 22, 16),
    new MeshStandardMaterial({ color: '#7e6fa8', roughness: 0.78, emissive: '#3d3363', emissiveIntensity: 0.35 }),
  )
  planet.userData.type = 'cloud'
  const ring = new Mesh(
    new TorusGeometry(1.9, 0.16, 6, 40),
    new MeshBasicMaterial({ color: '#c4b5e8', transparent: true, opacity: 0.36, side: DoubleSide, depthWrite: false }),
  )
  ring.rotation.set(Math.PI / 2.6, 0.35, -0.25)
  ring.scale.set(1.0, 1.0, 0.22)
  ring.userData.type = 'cloud'
  saturn.add(planet, ring)
  root.add(saturn)
}

function addRoute(
  root: Group,
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  type: 'bridge' | 'dependencyRoute' | 'navigationOrbit' | 'stageRoute',
  metadata: Record<string, unknown> = {},
  withArrow = false,
): void {
  const fromVec = new Vector3(from.x, from.y, from.z)
  const toVec = new Vector3(to.x, to.y, to.z)
  const dir = toVec.clone().sub(fromVec)
  const len = dir.length()
  if (len < 0.05) return

  // Trim ends slightly so arrows connect edge-to-edge cleanly instead of piercing sculptures.
  const startTrim = withArrow ? Math.min(1.05, len * 0.22) : 0
  const endTrim = withArrow ? Math.min(1.2, len * 0.26) : 0
  const unit = dir.clone().normalize()
  const p0 = fromVec.clone().addScaledVector(unit, startTrim)
  const p1 = toVec.clone().addScaledVector(unit, -endTrim)

  const mid = p0.clone().add(p1).multiplyScalar(0.5)
  const perp = new Vector3(-(p1.y - p0.y), p1.x - p0.x, 0).normalize()
  if (type === 'stageRoute') {
    mid.y += 0.16
  } else {
    mid.addScaledVector(perp, Math.min(0.85, len * 0.16))
    mid.z += 0.2
  }
  const curve = new CatmullRomCurve3([p0, mid, p1])
  const tubeColor = type === 'stageRoute' ? '#ffe6a8' : type === 'navigationOrbit' ? '#c8eeff' : '#d5c2ff'
  const tubeOpacity = type === 'stageRoute' ? 0.92 : type === 'navigationOrbit' ? 0.85 : 0.72
  const tubeRadius = type === 'stageRoute' ? 0.05 : withArrow ? 0.045 : 0.024
  const tube = new Mesh(
    new TubeGeometry(curve, 24, tubeRadius, 6, false),
    new MeshBasicMaterial({
      color: tubeColor,
      transparent: true,
      opacity: tubeOpacity,
      depthWrite: false,
      fog: false,
    }),
  )
  tube.userData = { type, part: 'curve', ...metadata }
  root.add(tube)

  if (withArrow) {
    const tipTangent = curve.getTangent(1).normalize()
    const head = new Mesh(
      new ConeGeometry(0.14, 0.34, 10),
      new MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.94, depthWrite: false }),
    )
    head.position.copy(p1)
    head.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), tipTangent)
    // Same `type` so material/dispose sweeps still find it, but `part` lets callers
    // count real routes instead of counting the curve plus its arrow head.
    head.userData = { type, part: 'arrow', ...metadata }
    root.add(head)
  }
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

const SUBJECT_PREFIXES: Record<string, string> = {
  chinese: 'Subject_chinese_',
  mathematics: 'Subject_mathematics_',
  english: 'Subject_english_',
  ethics_law: 'Subject_ethics_law_',
  art: 'Subject_art_',
  pe_health: 'Subject_pe_health_',
  personal_social: 'Subject_personal_social_',
  information_technology: 'Subject_information_technology_',
}

function domainSlug(domain: string): string {
  const value = domain.toLowerCase()
  if (/fraction|分数/.test(value)) return 'fractions'
  if (/decimal|小数/.test(value)) return 'decimal'
  if (/percent|百分/.test(value)) return 'percentage'
  if (/ratio|比例/.test(value)) return 'ratio'
  if (/geometry|几何/.test(value)) return 'geometry'
  if (/measurement|measure|测量/.test(value)) return 'measurement'
  return 'number'
}

function domainPrefix(domain: string): string {
  const value = domain.toLowerCase()
  if (/fraction|分数/.test(value)) return 'Domain_Fractions_'
  if (/decimal|小数/.test(value)) return 'Domain_Decimal_'
  if (/percent|百分/.test(value)) return 'Domain_Percentage_'
  if (/ratio|比例/.test(value)) return 'Domain_Ratio_'
  if (/geometry|几何/.test(value)) return 'Domain_Geometry_'
  if (/measurement|measure|测量/.test(value)) return 'Domain_Measurement_'
  return 'Domain_Number_'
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

function addArtByPrefix(
  parent: Group,
  source: Group | undefined,
  prefix: string,
  metadata: Record<string, unknown>,
  position: { x: number; y: number; z: number },
  scale: number,
  normalize = true,
): Group | null {
  if (!source) return null
  const found: Object3D[] = []
  source.traverse((obj) => {
    if (obj.name === prefix || obj.name.startsWith(prefix)) found.push(obj)
  })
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
  if (batches.size === 0) return null

  if (normalize) {
    const bounds = new Box3()
    for (const geometries of batches.values()) {
      for (const geometry of geometries) {
        geometry.computeBoundingBox()
        if (geometry.boundingBox) bounds.union(geometry.boundingBox)
      }
    }
    if (!bounds.isEmpty()) {
      const center = bounds.getCenter(new Vector3())
      const span = Math.max(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z, 0.001)
      for (const geometries of batches.values()) {
        for (const geometry of geometries) {
          geometry.translate(-center.x, -bounds.min.y, -center.z)
          geometry.scale(1 / span, 1 / span, 1 / span)
        }
      }
    }
  }

  const group = new Group()
  for (const [material, geometries] of batches) {
    const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries)
    if (geometries.length > 1) geometries.forEach((g) => g.dispose())
    if (!merged) continue
    trackResource(merged)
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
    points.push(from.x, from.y, from.z - 0.5, to.x, to.y, to.z - 0.5)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  const lines = new LineSegments(
    geometry,
    new LineBasicMaterial({ color: '#b4a8eb', transparent: true, opacity: 0.35, depthWrite: false, fog: false }),
  )
  lines.userData.type = 'navigationOrbit'
  lines.userData.navigation = true
  root.add(lines)
}

function addProceduralPlanetLandmarks(root: Group, planets: Group[]): void {
  const landmarks = new InstancedMesh(
    new IcosahedronGeometry(0.32, 0),
    new MeshStandardMaterial({ color: '#f2d49b', roughness: 0.62, emissive: '#8a5a2a', emissiveIntensity: 0.1 }),
    planets.length,
  )
  const matrix = new Matrix4()
  planets.forEach((planet, index) => {
    matrix.makeTranslation(planet.position.x, planet.position.y + 1.0, planet.position.z)
    landmarks.setMatrixAt(index, matrix)
  })
  landmarks.instanceMatrix.needsUpdate = true
  landmarks.userData.type = 'planetLandmark'
  root.add(landmarks)
}

function addHeroGlobeArt(group: Group, sprites?: UniverseSpriteTextures): void {
  if (sprites?.has('hero-globe')) {
    addSpriteArt(group, sprites, 'hero-globe', { x: 0, y: -0.35, z: -1.6 }, 0.8)
    return
  }
  const globe = new Mesh(
    new SphereGeometry(1.45, 28, 18),
    new MeshStandardMaterial({ color: '#7fc9dc', roughness: 0.42, metalness: 0.08, emissive: '#274c72', emissiveIntensity: 0.14 }),
  )
  globe.position.set(0, 0.45, 0.15)
  globe.userData.type = 'planetGlobe'
  group.add(globe)

  const island = new Mesh(
    new CylinderGeometry(0.78, 0.92, 0.24, 18),
    new MeshStandardMaterial({ color: '#8bc96a', roughness: 0.8 }),
  )
  island.position.set(-0.18, 1.46, 1.02)
  island.rotation.z = 0.08
  island.userData.type = 'planetGlobeLandmark'
  group.add(island)

  const landmark = new Mesh(
    new ConeGeometry(0.34, 0.78, 4),
    new MeshStandardMaterial({ color: '#7c8fe0', roughness: 0.48, emissive: '#314b9c', emissiveIntensity: 0.16 }),
  )
  landmark.position.set(-0.18, 1.96, 1.02)
  landmark.rotation.y = Math.PI / 4
  landmark.userData.type = 'planetGlobeLandmark'
  group.add(landmark)

  const halo = new Mesh(
    new TorusGeometry(1.85, 0.045, 8, 48),
    new MeshBasicMaterial({ color: '#fff0a8', transparent: true, opacity: 0.7, side: DoubleSide }),
  )
  halo.rotation.set(Math.PI / 2.6, 0.2, -0.15)
  halo.position.y = 0.45
  halo.userData.type = 'planetGlobeHalo'
  group.add(halo)
}

function addHaloRings(group: Group, isHero: boolean): void {
  const ringMat = new MeshBasicMaterial({ color: isHero ? '#8de8e0' : '#ffe19c', transparent: true, opacity: 0.65, side: DoubleSide })
  const ringA = new Mesh(new TorusGeometry(1.42, 0.032, 8, 42), ringMat)
  ringA.rotation.set(Math.PI / 2.3, 0.25, 0.15)
  ringA.position.y = 0.2
  ringA.userData.type = 'planetHalo'
  group.add(ringA)
  const ringB = new Mesh(new TorusGeometry(1.52, 0.022, 8, 42), new MeshBasicMaterial({ color: '#ffd98a', transparent: true, opacity: 0.45, side: DoubleSide }))
  ringB.rotation.set(Math.PI / 2.7, -0.35, -0.15)
  ringB.position.y = 0.25
  ringB.userData.type = 'planetHalo'
  group.add(ringB)
}

function buildPlanet(
  subject: UniverseModel['subjects'][number],
  assets?: UniverseAssetSet,
  sprites?: UniverseSpriteTextures,
  numina?: NuminaAssetSet,
): Group {
  const group = new Group()
  const positions = layoutUniverse([subject])[0]
  group.position.set(positions.x, positions.y, positions.z)
  const status = subject.families[0]?.status ?? 'available'
  const style = STATE_STYLE[status]
  const isHero = subject.subject === 'mathematics'

  // Pick collider mesh (preserved as CylinderGeometry for test + raycast hit area)
  const pickCollider = new Mesh(
    new CylinderGeometry(1.55, 1.45, 1.25, 14),
    new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
  )
  pickCollider.position.y = 0.2
  pickCollider.userData = {
    type: 'planet', subject: subject.subject, landmark: subject.landmark, level: subject.level,
    visualState: status, shape: style.shape, glyph: style.glyph, glowColor: style.glow,
  }
  group.add(pickCollider)

  const kit = assets?.glbs.get('landmark-kit')
  const spriteId = `subject-${subject.subject}`
  if (sprites?.has(spriteId)) {
    addSpriteArt(group, sprites, spriteId, { x: 0, y: 1.05, z: 0.1 }, isHero ? 1.36 : 1.22)
    if (isHero && sprites?.has(`subject-symbol-${subject.subject}`)) {
      const badgeX = -0.12
      const badgeY = 1.95
      const badgeScale = 0.70
      addSpriteArt(group, sprites, `subject-symbol-${subject.subject}`, { x: badgeX, y: badgeY, z: 0.35 }, badgeScale)
    }
    if (isHero) {
      addHeroGlobeArt(group, sprites)
      addGlyphPlate(group, 'A', '#f2c14e', { x: 0, y: 1.55, z: 0.75 }, 3.6)
    } else if (status === 'learning') {
      addHaloRings(group, false)
    }
  } else if (kit) {
    const prefix = SUBJECT_PREFIXES[subject.subject] ?? 'Subject_chinese_'
    const diorama = addArtByPrefix(group, kit, prefix, {
      type: 'planetKitArt', subject: subject.subject,
    }, { x: 0, y: -0.95, z: 0 }, isHero ? 2.85 : 2.35, true)
    if (diorama) diorama.name = `${prefix}kit`
  } else {
    // Unit test fallback when only planet-decor or no GLB is supplied
    const planetColors = ['#8fd6b4', '#79b7d6', '#f6e3b4', '#e59a86', '#b9a6db', '#d99a6c', '#a9c86f', '#87b5c9']
    const visualBody = new Mesh(
      new CylinderGeometry(1.45, 1.25, 0.56, 14),
      new MeshStandardMaterial({
        color: planetColors[stableSubjectIndex(subject.subject) % planetColors.length],
        roughness: 0.78,
      }),
    )
    visualBody.position.y = -0.26
    group.add(visualBody)
    const decor = assets?.glbs.get('planet-decor')
    if (decor) {
      const artName = subjectArtName(subject.landmark)
      const detail = addArtByPrefix(group, decor, artName, {
        type: 'planetArt', subject: subject.subject,
      }, { x: 0, y: 0.25, z: 0 }, 1.35, true)
      if (detail) detail.name = artName
    }
  }

  group.userData.subject = subject.subject
  const artKeys = numinaKeyForSubject(subject.subject)
  for (const [index, key] of artKeys.entries()) {
    attachNuminaArt(group, numina, key, {
      x: index === 0 ? -0.45 : 0.45, y: 1.15, z: 0.5,
    }, 0.42, index === 0 ? 'float' : subject.subject === 'mathematics' ? 'orbit' : 'sway', subject.subject)
  }
  return group
}

function addIslandFoliage(group: Group, familyId: string, closeUp: boolean): void {
  const seed = stableSubjectIndex(`${familyId}:diorama`)
  const treeCount = closeUp ? 14 : 6
  const treePositions = Array.from({ length: treeCount }, (_, index) => {
    const angle = closeUp
      ? -Math.PI * 0.88 + (index / Math.max(1, treeCount - 1)) * Math.PI * 1.15
      : (index / treeCount) * Math.PI * 2 + 0.5
    const spreadX = closeUp ? 2.15 + (index % 3) * 0.22 : 1.05 + (index % 2) * 0.14
    const spreadZ = closeUp ? 1.45 + (index % 3) * 0.15 : 0.88
    // Keep front path area open on closeUp
    const x = Math.cos(angle) * spreadX
    const z = closeUp ? -Math.abs(Math.sin(angle)) * spreadZ * 0.75 - 0.15 : Math.sin(angle) * spreadZ
    return {
      x,
      y: closeUp ? 0.38 : 0.34,
      z,
      scale: (closeUp ? 1.1 : 0.72) + ((seed + index * 9) % 3) * 0.16,
    }
  })
  addInstances(
    group,
    new ConeGeometry(0.18, 0.58, 7),
    new MeshStandardMaterial({ color: '#479458', roughness: 0.88, flatShading: true }),
    treePositions,
    'islandTree',
  )

  const flowerCount = closeUp ? 28 : 12
  const flowerPositions = Array.from({ length: flowerCount }, (_, index) => {
    const angle = (index / flowerCount) * Math.PI * 2 + seed * 0.00003
    const radiusX = closeUp ? 1.45 + (index % 5) * 0.24 : 0.82 + (index % 3) * 0.15
    const radiusZ = closeUp ? 1.05 + (index % 4) * 0.18 : 0.65 + (index % 3) * 0.12
    return {
      x: Math.cos(angle) * radiusX,
      y: closeUp ? 0.18 : 0.18,
      z: Math.sin(angle) * radiusZ,
      scale: (closeUp ? 0.85 : 0.6) + ((seed + index) % 3) * 0.14,
    }
  })
  addInstances(
    group,
    new IcosahedronGeometry(0.08, 0),
    new MeshStandardMaterial({ color: '#ff9ebb', roughness: 0.72 }),
    flowerPositions,
    'islandFlower',
  )

  const bushCount = closeUp ? 14 : 6
  const bushPositions = Array.from({ length: bushCount }, (_, index) => {
    const angle = (index / bushCount) * Math.PI * 2 + 0.3
    const rx = closeUp ? 1.85 + (index % 3) * 0.2 : 0.96
    const rz = closeUp ? 1.25 + (index % 3) * 0.14 : 0.74
    return {
      x: Math.cos(angle) * rx,
      y: closeUp ? 0.2 : 0.18,
      z: Math.sin(angle) * rz,
      scale: closeUp ? 0.85 + (index % 3) * 0.15 : 0.55,
    }
  })
  addInstances(
    group,
    new SphereGeometry(0.16, 8, 6),
    new MeshStandardMaterial({ color: '#78c97f', roughness: 0.9 }),
    bushPositions,
    'islandGrassPatch',
  )
}

function buildIsland(
  family: UniverseModel['subjects'][number]['families'][number],
  subject: string,
  subjectFamilies: UniverseModel['subjects'][number]['families'] = [family],
  assets?: UniverseAssetSet,
  closeUp = false,
  sprites?: UniverseSpriteTextures,
  numina?: NuminaAssetSet,
): Group {
  const group = new Group()
  const positions = layoutPlanet(subject, subjectFamilies.map((item) => ({
    id: item.id, domain: item.domain, topicCount: item.stages.length,
  })))
  const position = positions.find((item) => item.id === family.id) ?? positions[0]
  group.position.set(position.x, position.y, position.z)
  const style = STATE_STYLE[family.status]
  const isHeroDomain = !closeUp && /fraction|分数/i.test(family.domain)
  const islandScale = closeUp ? 1.0 : isHeroDomain ? 1.15 : 0.92

  // Faceted layered rocky cliff underside
  const rockHeight = closeUp ? 2.6 : 1.55
  const rockRadius = closeUp ? 2.25 : 1.38
  const rock = new Mesh(
    new ConeGeometry(rockRadius, rockHeight, closeUp ? 11 : 9),
    new MeshStandardMaterial({ color: '#8a5c48', roughness: 0.92, flatShading: true, map: surfaceTexture('rock') ?? undefined }),
  )
  rock.rotation.x = Math.PI
  rock.position.y = closeUp ? -1.35 : -0.82
  rock.userData = { type: 'islandRock', islandId: family.id }
  group.add(rock)

  // Multi-strata rocky shelves for sculpted cliff depth
  addInstances(
    group,
    new CylinderGeometry(closeUp ? 1.95 : 1.18, closeUp ? 1.55 : 0.92, closeUp ? 0.45 : 0.28, closeUp ? 12 : 9),
    new MeshStandardMaterial({ color: '#a37159', roughness: 0.94, flatShading: true, map: surfaceTexture('rock') ?? undefined }),
    Array.from({ length: 3 }, (_, index) => ({
      x: 0,
      y: (closeUp ? -0.35 : -0.25) - index * (closeUp ? 0.55 : 0.34),
      z: 0,
      scale: 1 - index * 0.2,
      rotY: index * 0.42,
    })),
    'islandStrata',
  )

  // Sculpted green grass plateau
  const grassRadius = closeUp ? 2.45 : 1.52
  const grassGeometry = new CylinderGeometry(grassRadius, grassRadius * 0.9, closeUp ? 0.32 : 0.24, 18, 1)
  const grassPosition = grassGeometry.getAttribute('position')
  for (let i = 0; i < grassPosition.count; i += 1) {
    const x = grassPosition.getX(i)
    const z = grassPosition.getZ(i)
    const radius = Math.hypot(x, z)
    if (radius < 0.25) continue
    const angle = Math.atan2(z, x)
    const irregular = 1 + Math.sin(angle * 3 + stableSubjectIndex(family.id) * 0.001) * 0.08
      + Math.cos(angle * 5 + stableSubjectIndex(subject) * 0.002) * 0.04
    grassPosition.setX(i, x * irregular)
    grassPosition.setZ(i, z * irregular * (closeUp ? 0.78 : 0.85))
  }
  grassPosition.needsUpdate = true
  grassGeometry.computeVertexNormals()
  const grass = new Mesh(
    grassGeometry,
    new MeshStandardMaterial({ color: '#63b870', roughness: 0.82, map: surfaceTexture('grass') ?? undefined }),
  )
  grass.position.y = 0.04
  group.userData = {
    type: 'island', islandId: family.id, visualState: family.status,
    shape: style.shape, glyph: style.glyph, glowColor: style.glow,
    displayName: family.domain || family.label,
  }
  grass.userData = { ...group.userData, type: 'islandSurface', displayName: family.domain || family.label }
  group.add(grass)

  addIslandFoliage(group, family.id, closeUp)

  if (!closeUp) {
    group.scale.setScalar(islandScale)
    if (family.status === 'learning' || isHeroDomain) {
      const rim = new Mesh(
        new TorusGeometry(1.52, 0.045, 8, 36),
        new MeshBasicMaterial({ color: '#ffe082', transparent: true, opacity: 0.75 }),
      )
      rim.rotation.x = Math.PI / 2
      rim.scale.set(1, 0.85, 1)
      rim.position.y = 0.1
      rim.userData.type = 'islandHalo'
      group.add(rim)
    }
    const kit = assets?.glbs.get('landmark-kit')
    const spriteId = `domain-${domainSlug(family.domain)}`
    if (sprites?.has(spriteId)) {
      addSpriteArt(group, sprites, spriteId, { x: 0, y: 1.15, z: 0.15 }, 1.16)
      const symbolByDomain: Record<string, string> = {
        fractions: '1/2', decimal: '0.1', percentage: '%', ratio: '2:3',
        geometry: '△', measurement: '↔', number: '123',
      }
      const domainKey = symbolByDomain[domainSlug(family.domain)]
      const glyphColors: Record<string, string> = {
        fractions: '#d94f9a', decimal: '#e39b2b', percentage: '#e8559a', ratio: '#2b8fc9',
        geometry: '#2f8fd8', measurement: '#e07b3c', number: '#d24b4b',
      }
      if (domainKey) {
        const slug = domainSlug(family.domain)
        addGlyphPlate(group, domainKey, glyphColors[slug] ?? '#4a3b7c',
          { x: 0, y: 1.05, z: 1.1 }, slug === 'percentage' ? 2.4 : 2.0)
      }
      if (kit) {
        for (const art of group.children) {
          if (art.userData.type === 'domainLandmarkArt') art.visible = false
        }
      }
    } else if (kit) {
      addArtByPrefix(group, kit, domainPrefix(family.domain), {
        type: 'domainLandmarkArt', subject, domain: family.domain,
      }, { x: 0, y: 0.14, z: 0 }, 1.65, true)
    } else {
      const landmarks = assets?.glbs.get('island-landmarks')
      if (landmarks) {
        addArtByPrefix(group, landmarks, `Landmark_${subject}`, {
          type: 'islandArt', subject, domain: family.domain,
        }, { x: 0, y: 0.14, z: 0 }, 1.2, true)
      }
    }
  }

  if (!closeUp && numina) {
    const key = numinaKeyForDomain(family.domain)
    attachNuminaArt(group, numina, key, { x: 0.55, y: 0.85, z: 0.2 }, 0.62, key === 'fractionPie' ? 'orbit' : 'float', family.id)
  }

  return group
}
function addCloseUpWaterfallAndPath(closeUp: Group): void {
  // Aqua pond pool on front-left rim
  const pond = new Mesh(
    new CylinderGeometry(0.55, 0.45, 0.08, 18),
    new MeshStandardMaterial({ color: '#4cc4e0', emissive: '#1e7ba8', emissiveIntensity: 0.25, roughness: 0.25 }),
  )
  pond.position.set(-1.12, 0.18, 0.88)
  pond.userData.type = 'decor'
  closeUp.add(pond)

  // Cascading cyan waterfall over front-left cliff edge
  const waterMat = new MeshStandardMaterial({
    color: '#63ddf2', emissive: '#279ac7', emissiveIntensity: 0.35, roughness: 0.2, transparent: true, opacity: 0.9,
  })
  const fall = new Mesh(new BoxGeometry(0.46, 2.35, 0.14), waterMat)
  fall.position.set(-1.26, -0.95, 1.28)
  fall.rotation.set(0.18, -0.25, 0)
  fall.userData.type = 'decor'
  closeUp.add(fall)

  // White foam splash puffs at base of waterfall
  const foamMat = new MeshBasicMaterial({ color: '#eef7ff', transparent: true, opacity: 0.72, depthWrite: false })
  for (const [fx, fy, fz, fr] of [
    [-1.35, -2.05, 1.48, 0.28],
    [-1.12, -2.12, 1.55, 0.22],
    [-1.52, -2.1, 1.35, 0.2],
  ]) {
    const foam = new Mesh(new SphereGeometry(fr, 10, 8), foamMat)
    foam.position.set(fx, fy, fz)
    foam.userData.type = 'decor'
    closeUp.add(foam)
  }

  // Curved stepping stone path from back-left Cottage -> front-center Dome -> front-right Gate
  const pathCurve = new CatmullRomCurve3([
    new Vector3(-1.35, 0.19, -0.45),
    new Vector3(-0.75, 0.19, 0.25),
    new Vector3(-0.08, 0.19, 0.78),
    new Vector3(0.75, 0.19, 0.72),
    new Vector3(1.42, 0.19, 0.45),
  ])
  const stones = pathCurve.getPoints(14).map((pt) => ({
    x: pt.x, y: pt.y, z: pt.z, scale: 1,
  }))
  addInstances(
    closeUp,
    new CylinderGeometry(0.16, 0.18, 0.05, 10),
    new MeshStandardMaterial({ color: '#efe3c6', roughness: 0.85 }),
    stones,
    'path',
  )
}

function buildStation(
  stage: UniverseModel['subjects'][number]['families'][number]['stages'][number],
  familyId: string,
): Group {
  const group = new Group()
  const position = layoutIsland(familyId, [stage.difficulty])[0]
  group.position.set(position.x, 0.22, position.z)
  const style = STATE_STYLE[stage.status]
  const body = new Mesh(
    new CylinderGeometry(0.32, 0.36, 0.45, 12),
    new MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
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
  sprites?: UniverseSpriteTextures,
  numina?: NuminaAssetSet,
): UniverseScene {
  const root = new Group()
  root.name = `universe-${level}`
  addStarfield(root)
  const pickTargets: Object3D[] = []
  const framingTargets: Object3D[] = []
  const disposed = new Set<Material>()

  if (level === 'universe') {
    addSaturnBackground(root)
    addStarSparkles(root)
    addCreamCloudBanks(root)
    addSoftClouds(root, [
      { x: -4.2, y: -5.4, z: -3.8, sx: 2.2, sy: 0.8, opacity: 0.2 },
      { x: 4.1, y: -4.8, z: -3.8, sx: 2.0, sy: 0.75, opacity: 0.18 },
      { x: -4.5, y: 1.5, z: -4.8, sx: 1.8, sy: 0.65, opacity: 0.14 },
      { x: 4.4, y: 2.2, z: -4.8, sx: 1.7, sy: 0.6, opacity: 0.14 },
    ])

    const positions = layoutUniverse(model.subjects)
    const byId = new Map(positions.map((pos) => [pos.id, pos]))
    const planetObjects = model.subjects.map((subject) => {
      const planet = buildPlanet(subject, assets, sprites, numina)
      const pos = byId.get(subject.id)
      if (pos) planet.position.set(pos.x, pos.y, pos.z)
      root.add(planet)
      framingTargets.push(planet)
      planet.traverse((obj) => {
        if (obj.userData.type === 'planet') pickTargets.push(obj)
      })
      return planet
    })

    if (!assets?.glbs.has('landmark-kit')) {
      addProceduralPlanetLandmarks(root, planetObjects)
    }

    addNavigationRoutes(root, planetObjects.map((planet) => planet.position))
    const bridgePoints: number[] = []
    for (const bridge of model.bridges) {
      const fromIndex = model.subjects.findIndex((s) => s.id === bridge.from_subject)
      const toIndex = model.subjects.findIndex((s) => s.id === bridge.to_subject)
      const from = planetObjects[fromIndex]?.position
      const to = planetObjects[toIndex]?.position
      if (!from || !to) continue
      bridgePoints.push(from.x, from.y, from.z - 0.3, to.x, to.y, to.z - 0.3)
    }
    if (bridgePoints.length) {
      const bridgeGeometry = new BufferGeometry()
      bridgeGeometry.setAttribute('position', new Float32BufferAttribute(bridgePoints, 3))
      const bridges = new LineSegments(
        bridgeGeometry,
        new LineBasicMaterial({ color: '#e6ceff', transparent: true, opacity: 0.55, depthWrite: false, fog: false }),
      )
      bridges.userData = {
        type: 'bridge', count: model.bridges.length,
        sourceTypes: [...new Set(model.bridges.map((b) => b.source_type))],
        edgeCount: model.bridges.reduce((sum, b) => sum + b.edge_count, 0),
      }
      root.add(bridges)
    }
  } else if (level === 'planet') {
    const subject = model.subjects.find((item) => item.subject === focusId) ?? model.subjects[0]
    addSoftClouds(root, [
      { x: -3.6, y: -3.8, z: -3.5, sx: 2.1, sy: 0.72, opacity: 0.24 },
      { x: 3.4, y: -3.9, z: -3.5, sx: 2.2, sy: 0.75, opacity: 0.22 },
      { x: -3.8, y: 2.6, z: -4.2, sx: 1.8, sy: 0.62, opacity: 0.16 },
      { x: 3.6, y: 0.8, z: -4.2, sx: 1.7, sy: 0.6, opacity: 0.15 },
    ])

    for (const family of subject?.families ?? []) {
      const island = buildIsland(family, subject.subject, subject.families, assets, false, sprites, numina)
      root.add(island)
      framingTargets.push(island)
      island.traverse((obj) => {
        if (obj.userData.type === 'island') pickTargets.push(obj)
      })
    }
    const islands = collectIslands(root)
    if (islands.length > 1) {
      // Order along vertical top-to-bottom progression so arrows flow naturally like panel B.
      const ordered = [...islands].sort((a, b) => b.position.y - a.position.y)
      for (let i = 0; i < ordered.length - 1; i += 1) {
        addRoute(root, ordered[i].position, ordered[i + 1].position, 'navigationOrbit', {}, true)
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
        }, true)
      }
    }
  } else {
    const subject = model.subjects.find((item) => item.families.some((f) => f.id === focusId))
    const family = subject?.families.find((item) => item.id === focusId)
    const island = buildIsland({
      id: focusId ?? '',
      domain: family?.domain ?? '',
      label: family?.label ?? '',
      status: family?.status ?? 'available',
      stages: family?.stages ?? [],
    }, subject?.subject ?? '', subject?.families ?? [], assets, true, sprites, numina)

    const closeUp = new Group()
    closeUp.scale.setScalar(2.65)
    closeUp.position.set(0, 0.1, 0)
    island.position.set(0, 0, 0)
    // The close-up landmarks are children of `island`, so the whole island group is the
    // correct framing subject. Without this, island-level framing fell back to the tiny
    // stage colliders and cropped the outer cottage / lock gate at tablet width.
    framingTargets.push(island)
    closeUp.add(island)
    root.add(closeUp)

    addSoftClouds(root, [
      { x: -4.4, y: -4.6, z: -2.5, sx: 2.3, sy: 0.78, opacity: 0.25 },
      { x: 4.2, y: -4.8, z: -2.5, sx: 2.2, sy: 0.76, opacity: 0.24 },
    ])
    addCloseUpWaterfallAndPath(closeUp)

    const kit = assets?.glbs.get('landmark-kit')
    const stages = family?.stages ?? []
    const stageCoords = [
      { x: -1.42, y: 0.18, z: -0.45 },
      { x: -0.08, y: 0.18, z: 0.78 },
      { x: 1.48, y: 0.18, z: 0.42 },
    ]

    if (kit && !sprites?.has('closeup-cottage')) {
      // Station 1: Cream Cottage (Back-Left)
      addArtByPrefix(closeUp, kit, 'CloseUp_Cottage_', {
        type: 'closeUpLandmarkArt', landmark: 'cottage',
      }, stageCoords[0], 1.15, true)
    }
    if (kit && !sprites?.has('closeup-dome')) {
      // Station 2: Lake-Blue Dome Pavilion (Front-Center)
      addArtByPrefix(closeUp, kit, 'CloseUp_Dome_', {
        type: 'closeUpLandmarkArt', landmark: 'dome',
      }, stageCoords[1], 1.08, true)
    }
    if (kit && !sprites?.has('closeup-gate')) {
      // Station 3: Stone Lock Gate (Front-Right)
      addArtByPrefix(closeUp, kit, 'CloseUp_Gate_', {
        type: 'closeUpLockGate', landmark: 'gate',
      }, stageCoords[2], 1.05, true)
    }
    const closeUpMonumentId = 'closeup-monument'
    if (kit && !sprites?.has(closeUpMonumentId)) {
      // Theme Monument (Back-Right, unobstructed)
      const monumentPrefix = /decimal|小数/i.test(family?.domain ?? '')
        ? 'Domain_Decimal_'
        : /percent|百分/i.test(family?.domain ?? '')
          ? 'Domain_Percentage_'
          : /ratio|比例/i.test(family?.domain ?? '')
            ? 'Domain_Ratio_'
            : /geometry|几何/i.test(family?.domain ?? '')
              ? 'Domain_Geometry_'
              : 'CloseUp_FractionMonument_'
      addArtByPrefix(closeUp, kit, monumentPrefix, {
        type: 'closeUpFractionMonument', landmark: 'monument',
      }, { x: 1.15, y: 0.18, z: -0.95 }, 1.25, true)
    }
    if (sprites?.has('closeup-cottage')) {
      addSpriteArt(closeUp, sprites, 'closeup-cottage', stageCoords[0], 1.46)
    }
    if (sprites?.has('closeup-dome')) {
      addSpriteArt(closeUp, sprites, 'closeup-dome', stageCoords[1], 1.08)
    }
    if (sprites?.has('closeup-gate')) {
      addSpriteArt(closeUp, sprites, 'closeup-gate', stageCoords[2], 1.46)
    }
    if (sprites?.has(closeUpMonumentId)) {
      addSpriteArt(closeUp, sprites, closeUpMonumentId, { x: 1.15, y: 0.18, z: -0.95 }, 1.3)
    }
    if (!kit && !sprites?.has(closeUpMonumentId)) {
      // Fallback placeholders for unit tests without landmark-kit
      const monument = new Mesh(new CylinderGeometry(0.45, 0.45, 0.14, 18), new MeshStandardMaterial({ color: '#f6e3b4' }))
      monument.position.set(1.15, 0.35, -0.95)
      monument.userData.type = 'closeUpFractionMonument'
      closeUp.add(monument)
    }
    if (!kit && !sprites?.has('closeup-gate')) {
      const gate = new Mesh(new BoxGeometry(0.45, 0.55, 0.18), new MeshStandardMaterial({ color: '#b7aa9b' }))
      gate.position.set(1.48, 0.45, 0.42)
      gate.userData.type = 'closeUpLockGate'
      closeUp.add(gate)
    }

    for (const [index, stage] of stages.entries()) {
      const coord = stageCoords[index] ?? { x: (index - 1) * 0.9, y: 0.18, z: 0 }
      const station = buildStation(stage, focusId ?? '')
      station.position.set(0, 0, 0)

      const pedestal = new Mesh(
        new CylinderGeometry(0.42, 0.48, 0.08, 16),
        new MeshStandardMaterial({
          color: stage.status === 'learning' ? '#6fd6c8' : stage.status === 'mastered' ? '#f2cb63' : '#e4d2a8',
          emissive: stage.status === 'learning' ? '#36b5a5' : '#000000',
          emissiveIntensity: stage.status === 'learning' ? 0.35 : 0,
          roughness: 0.72,
        }),
      )
      pedestal.position.set(coord.x, 0.18, coord.z)
      pedestal.userData.type = 'stagePedestal'
      closeUp.add(pedestal)

      const body = station.children.find((child) => (child as Mesh).isMesh && (child as Object3D).userData.type === 'stage') as Mesh | undefined
      body?.scale.setScalar(1.0)
      body?.position.set(coord.x, 0.42, coord.z)
      station.userData.displayName = `stage-${stage.difficulty}`
      closeUp.add(station)
      station.traverse((obj) => {
        if (obj.userData.type === 'stage') pickTargets.push(obj)
      })

      if (!kit) {
        const stationGlb = assets?.glbs.get('stage-stations')
        if (stationGlb) {
          const artName = stage.difficulty >= 3 ? 'StageChallenge' : stage.difficulty === 2 ? 'StageAdvanced' : 'StageBasic'
          addArtByPrefix(closeUp, stationGlb, artName, {
            type: 'stageArt', stageId: stage.id, islandId: focusId ?? '',
          }, { x: coord.x, y: 0.25, z: coord.z }, 0.7, true)
        }
      }

      const stageKey = numinaKeyForStage(stage)
      attachNuminaArt(closeUp, numina, stageKey, {
        x: coord.x, y: 0.36, z: coord.z,
      }, stageKey === 'portal' ? 0.42 : 0.38, stageKey === 'portal' ? 'pulse' : 'float', stage.id)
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
    framingTargets,
    numinaAnimator: numina?.animator,
    getBounds: () => {
      const bounds = new Box3()
      root.traverse((obj) => {
        const type = String(obj.userData.type ?? '')
        if (!type || type === 'star' || type === 'starSparkle' || type === 'cloud' || type === 'cloudBank' || type === 'navigationOrbit' || type === 'spriteArt') return
        bounds.expandByObject(obj)
      })
      return bounds.isEmpty() ? new Box3().setFromObject(root) : bounds
    },
    dispose: () => {
      pickTargets.length = 0
      if (numina) {
        root.traverse((obj) => {
          if (obj.userData.type === 'numinaArt') numina.animator.unregister(obj)
        })
      }
      root.traverse((obj) => {
        if (obj.userData.type === 'numinaArt') obj.userData.numinaInstance = true
      })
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
  releaseGeneratedArt()
  surfaceTextures.forEach((texture) => texture.dispose())
  surfaceTextures.clear()
}
