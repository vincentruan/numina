/**
 * CastleSceneBuilder — procedural knowledge castle and its mountain town.
 *
 * Subjects are placed around a central castle on a wooded hillside. Each
 * subject plot grows from a hut to a grand castle as mastery rises, while the
 * shared progress bricks and review windows stay attached to its facade.
 */
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  Fn,
  cos,
  float,
  max,
  positionGeometry,
  sin,
  uniform,
  vec3,
} from 'three/tsl'
import type { Node as WebGPUNode, UniformNode } from 'three/webgpu'
import {
  Group,
  MeshStandardMaterial,
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  BoxGeometry,
  ConeGeometry,
  DodecahedronGeometry,
  IcosahedronGeometry,
  SphereGeometry,
  CylinderGeometry,
  TorusGeometry,
  BufferGeometry,
  TubeGeometry,
  OctahedronGeometry,
  CatmullRomCurve3,
  Vector3,
  Box3,
  DoubleSide,
  type Material,
  type Object3D,
} from 'three'
import type { CastleIndex, CastleTower, CastleFloor, CastleWindow } from '@/api/learning'
import { applyCastleMaterialFinish, subjectModel, type CastleModelSet } from './CastleModelAssets'

const MAX_BRICKS_PER_FLOOR = 8
const FACADE_Z = 0.82
const BRICK_SIZE = { x: 0.22, y: 0.16, z: 0.18 }
const FEATURED_SUBJECTS = [
  'chinese',
  'mathematics',
  'english',
  'ethics_law',
  'art',
  'pe_health',
  'personal_social',
  'information_technology',
]

/** Stable identity colors for the eight storybook landmarks. */
const LANDMARK_ACCENTS: Record<string, string> = {
  chinese: '#c85d5d',
  mathematics: '#4f78c4',
  math: '#4f78c4',
  english: '#8b74c4',
  ethics_law: '#d3a15c',
  politics: '#d3a15c',
  art: '#d97591',
  music: '#b06fc4',
  pe_health: '#63b79b',
  physical_education: '#63b79b',
  personal_social: '#d6a45c',
  information_technology: '#4aa6b8',
  computing: '#4aa6b8',
}

/** Visual growth stages — 1 thatch hut … 5 grand palace (matches the HUD). */
export type CastleStage = 1 | 2 | 3 | 4 | 5

export interface CastleScene {
  root: Group
  towers: Map<string, Group>
  windows: Mesh[]
  windowSubjects: Map<Mesh, string>
  models: CastleModelSet | null
  animated: {
    flags: Object3D[]
    butterflies: Object3D[]
    birds: Object3D[]
    clouds: Object3D[]
    ripples: Object3D[]
    smoke: Object3D[]
    waterHighlights: Object3D[]
  }
}

/**
 * Small deterministic textures turn flat low-poly surfaces into a painterly
 * storybook scene without external assets or DOM canvas dependencies.
 */
function makePatternTexture(kind: 'stone' | 'roof' | 'grass' | 'water' | 'wood'): DataTexture {
  const size = 64
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      let shade: number
      if (kind === 'stone') {
        const row = Math.floor(y / 10)
        const seam = y % 10 === 0 || (x + (row % 2) * 16) % 32 === 0
        shade = seam ? 198 : 232 + ((x * 7 + y * 11) % 14)
      } else if (kind === 'roof') {
        const seam = x % 12 === 0 || (Math.floor(x / 12) % 2 ? y % 16 > 11 : y % 16 < 5)
        shade = seam ? 204 : 235 + ((x + y * 3) % 10)
      } else if (kind === 'grass') {
        shade = 226 + ((x * 13 + y * 7) % 24)
        if ((x + y) % 17 === 0) shade = 205
      } else if (kind === 'water') {
        shade = 224 + Math.round(Math.sin(x / 5 + y / 3) * 12)
        if (y % 13 === 0) shade = 201
      } else {
        shade = 220 + ((x * 3 + y * 5) % 20)
        if (x % 9 === 0) shade = 190
      }
      data[i] = shade
      data[i + 1] = shade
      data[i + 2] = shade
      data[i + 3] = 255
    }
  }
  const texture = new DataTexture(data, size, size)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

/** Tileable lawn texture: soft blade streaks and lighter clover specks. */
function makeGrassTexture(): DataTexture {
  const size = 128
  const data = new Uint8Array(size * size * 4)
  const hash = (x: number, y: number): number => {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
    return n - Math.floor(n)
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      const blade = hash(Math.floor(x / 2), Math.floor(y / 6))
      const speck = hash(x, y) > 0.965
      const wave = Math.sin((x / size) * Math.PI * 4 + Math.sin((y / size) * Math.PI * 2)) * 0.04
      let v = 0.86 + blade * 0.14 + wave
      if (speck) v += 0.1
      data[i] = Math.round(Math.min(1, v * 0.96) * 255)
      data[i + 1] = Math.round(Math.min(1, v) * 255)
      data[i + 2] = Math.round(Math.min(1, v * 0.9) * 255)
      data[i + 3] = 255
    }
  }
  const texture = new DataTexture(data, size, size)
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  texture.magFilter = LinearFilter
  texture.minFilter = LinearMipmapLinearFilter
  texture.generateMipmaps = true
  texture.needsUpdate = true
  return texture
}

const GRASS_TEXTURE = makeGrassTexture()

const PATTERN_TEXTURES = {
  stone: makePatternTexture('stone'),
  roof: makePatternTexture('roof'),
  grass: makePatternTexture('grass'),
  water: makePatternTexture('water'),
  wood: makePatternTexture('wood'),
}

function patternForType(type: string): DataTexture | undefined {
  if (
    [
      'building',
      'keep',
      'turret',
      'central-hall',
      'central-keep',
      'central-turret',
      'stairs',
      'bridge',
    ].includes(type)
  )
    return PATTERN_TEXTURES.stone
  if (['roof', 'spire', 'central-spire', 'tower-cap'].includes(type)) return PATTERN_TEXTURES.roof
  return undefined
}

const GOLD_COLORS = /^#(e8bd57|f2cb63|f6d477|f6d37c|f2c667|f6d37a|fff3c4|fff2cd|ffe6a0|ffe9ad|ffd166|fff1c9|ffe0a0|e8c46c|ffc94d|e8b94a)$/i

function material(color: string, roughness = 0.82, map?: DataTexture, nameHint = ''): MeshStandardMaterial {
  const params: ConstructorParameters<typeof MeshStandardMaterial>[0] = { color, roughness }
  if (map) params.map = map
  const mat = new MeshStandardMaterial(params)
  // applyCastleMaterialFinish() selects its procedural stone/wood/roof
  // variation from mat.name. Naming by colour family here makes that shader
  // path active for the procedural town as well as the imported GLBs.
  const family = GOLD_COLORS.test(color) ? 'gold'
    : LIT_TYPES.test(nameHint) || /water|lake|stream|river|fountain|crystal|orb|window|lamp|glass|light/.test(color) ? 'glass'
    : ROOF_TYPES.test(nameHint) ? 'roof'
    : WOOD_TYPES.test(nameHint) || /wood|bench|rail|door|post/.test(color) ? 'wood'
    : STONE_TYPES.test(nameHint) || /stone|plaster|cream/.test(color) ? 'stone'
    : 'plain'
  mat.name = `castle-${family}`
  applyCastleMaterialFinish(mat)
  // applyCastleMaterialFinish sets roughness for its procedural finish;
  // restore the caller's roughness so stone, roof and wood stay distinct.
  mat.roughness = roughness
  if (GOLD_COLORS.test(color)) {
    mat.metalness = 0.55
    mat.emissive.set('#8a5a12')
    mat.emissiveIntensity = 0.16
  } else if (/water|lake|stream|river|fountain|crystal|orb|window|lamp|glass|light/.test(color)) {
    mat.metalness = 0.42
    mat.emissive.set(color)
    mat.emissiveIntensity = 0.11
  } else if (WOOD_TYPES.test(color) || /wood|bench|rail|door|post/.test(color)) {
    mat.metalness = 0.02
  } else {
    mat.metalness = 0
  }
  return mat
}

/**
 * Batches many small static decorations into one merged mesh per material.
 * Trees, flowers and bricks used to be individual Meshes — hundreds of draw
 * calls per frame. This keeps the identical visuals with a fraction of the
 * calls.
 */
class BatchBuilder {
  private parts = new Map<MeshStandardMaterial, BufferGeometry[]>()
  private materials = new Map<string, MeshStandardMaterial>()

  add(geometry: BufferGeometry, color: string, x: number, y: number, z: number, roughness = 0.82): void {
    // Materials are keyed by colour and finish so stone, wood and gilded
    // trim do not collapse into one plastic-looking bucket.
    const finish = roughness === 0.82 ? surfaceRoughness('batch', color) : roughness
    const key = `${color}|${finish}`
    let mat = this.materials.get(key)
    if (!mat) {
      mat = material(color, finish)
      if (LIT_TYPES.test(color) || /water|crystal|orb|glass|lamp|flower/.test(color)) {
        mat.emissive.set(color)
        mat.emissiveIntensity = 0.08
      } else if (GOLD_COLORS.test(color) || GOLD_TYPES.test(color)) {
        mat.emissive.set('#8a5a12')
        mat.emissiveIntensity = 0.14
      }
      this.materials.set(key, mat)
    }
    const list = this.parts.get(mat)
    const moved = geometry.clone().translate(x, y, z)
    if (list) list.push(moved)
    else this.parts.set(mat, [moved])
  }

  /** Build one merged mesh per colour and add them to `parent`. */
  flush(parent: Group, subject?: string, type = 'batch', castShadow = true): Mesh[] {
    const meshes: Mesh[] = []
    this.parts.forEach((geometries, mat) => {
      // Built-in primitives differ in whether they carry an index; glTF and
      // three.js merge requires every geometry to agree. Normalise first.
      const compatible = geometries.map((g) => {
        if (!g.getIndex()) return g
        const flat = g.toNonIndexed()
        g.dispose()
        return flat
      })
      const merged = mergeGeometries(compatible, false)
      compatible.forEach((g) => g.dispose())
      if (!merged) return
      const mesh = new Mesh(merged, mat)
      mesh.castShadow = castShadow
      mesh.receiveShadow = true
      mesh.userData = subject ? { subject, type } : { type }
      parent.add(mesh)
      meshes.push(mesh)
    })
    this.parts.clear()
    return meshes
  }
}

function addMesh(
  parent: Group,
  geometry: BufferGeometry,
  color: string,
  type: string,
  x = 0,
  y = 0,
  z = 0,
  subject?: string,
): Mesh {
  const meshMaterial = material(color, surfaceRoughness(type), patternForType(type), type)
  if (/window|lamp|glass|crystal|orb|light/.test(type)) {
    meshMaterial.emissive.set(color)
    meshMaterial.emissiveIntensity = 0.45
  } else if (LIT_TYPES.test(type)) {
    meshMaterial.emissive.set(color)
    meshMaterial.emissiveIntensity = 0.09
  } else if (GOLD_TYPES.test(type)) {
    meshMaterial.emissive.set('#8a5a12')
    meshMaterial.emissiveIntensity = 0.14
  }
  const mesh = new Mesh(geometry, meshMaterial)
  mesh.position.set(x, y, z)
  mesh.userData = subject ? { subject, type } : { type }
  mesh.castShadow =
    type === 'building' ||
    type === 'keep' ||
    type === 'spire' ||
    type === 'turret' ||
    type === 'central-spire' ||
    type === 'central-turret' ||
    type === 'tree' ||
    type === 'emblem-plinth'
  mesh.receiveShadow =
    type === 'ground' ||
    type === 'plot' ||
    type === 'path' ||
    type === 'bridge' ||
    type === 'plaza' ||
    type === 'terrace'
  parent.add(mesh)
  return mesh
}

function scaledRock(radius: number, x: number, y: number, z: number): DodecahedronGeometry {
  const geometry = new DodecahedronGeometry(radius, 0)
  geometry.scale(x, y, z)
  return geometry
}

const GOLD_TYPES = /gold|gild|medal|coin|trophy|emblem/
const LIT_TYPES = /window|lamp|glass|crystal|orb|light|water|lake|stream|river|fountain/
const WOOD_TYPES = /wood|bench|rail|deck|door|post|lamp-post|flag-pole/
const ROOF_TYPES = /roof|spire|tower-cap/
const STONE_TYPES = /stone|plaza|path|bridge|stair|wall|terrace|paving|garden/
/** Material finish by motif: matte stone, satin wood, glossy metal and water. */
function surfaceRoughness(type: string, color?: string): number {
  if (GOLD_TYPES.test(type) || (color && GOLD_COLORS.test(color))) return 0.34
  if (LIT_TYPES.test(type)) return 0.28
  if (WOOD_TYPES.test(type)) return 0.86
  if (ROOF_TYPES.test(type)) return 0.72
  if (STONE_TYPES.test(type)) return 0.92
  return 0.82
}

function darkenColor(color: string, factor: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim())
  if (!hex) return '#4a4a4a'
  const value = parseInt(hex[1], 16)
  const r = Math.round(((value >> 16) & 0xff) * factor)
  const g = Math.round(((value >> 8) & 0xff) * factor)
  const b = Math.round((value & 0xff) * factor)
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`
}

/** Stable roof colors keep a subject recognizable when its mastery grows. */
const SUBJECT_ROOFS: Record<string, string> = {
  mathematics: '#4f78c4',
  math: '#4f78c4',
  science: '#b58cd8',
  physics: '#4f78c4',
  chemistry: '#63b79b',
  biology: '#63b79b',
  chinese: '#d97591',
  english: '#8b74c4',
  history: '#d3a15c',
  geography: '#63b79b',
  politics: '#8b74c4',
  ethics_law: '#d3a15c',
  pe_health: '#63b79b',
  physical_education: '#63b79b',
  art: '#d97591',
  personal_social: '#d6a45c',
  information_technology: '#4aa6b8',
}

function roofColor(subject: string): string {
  return SUBJECT_ROOFS[subject] ?? '#ad8b6a'
}

/** Stable identity for the six subjects called out in the reference art. */
function subjectSignature(subject: string): string {
  if (subject === 'mathematics' || subject === 'math') return '📐'
  if (subject === 'english') return 'ABC'
  if (subject === 'chinese') return '语'
  if (subject === 'ethics_law' || subject === 'politics') return '道'
  if (subject === 'art') return '艺'
  if (subject === 'pe_health' || subject === 'physical_education') return '体'
  if (subject === 'personal_social') return '社'
  if (subject === 'information_technology') return 'IT'
  return ''
}

function addSubjectSignature(group: Group, subject: string, y: number, theme: string): void {
  const signature = subjectSignature(subject)
  if (!signature) return
  const badge = addMesh(
    group,
    new BoxGeometry(signature.length > 1 ? 0.9 : 0.62, 0.52, 0.12),
    darkenColor(theme, 0.55),
    'subject-badge',
    0,
    y,
    1.22,
    subject,
  )
  badge.castShadow = false
}

/** Distinct 3D silhouettes for the eight subjects in the reference art. */
function addSubjectSignatureBuilding(group: Group, subject: string, theme: string): void {
  const stone = '#f0d8ab'
  const dark = darkenColor(theme, 0.72)
  if (subject === 'chinese') {
    for (const x of [-0.8, 0.8]) {
      addMesh(group, new CylinderGeometry(0.16, 0.2, 1.3, 8), '#7d5a3e', 'signature-column', x, 1.05, 1.15)
    }
    addMesh(group, new BoxGeometry(2.1, 0.22, 1.2), stone, 'signature-base', 0, 1.7, 1.15)
    for (const x of [-1.15, 1.15]) {
      const eave = addMesh(group, new BoxGeometry(0.8, 0.14, 1.35), theme, 'signature-roof', x, 2.0, 1.15)
      eave.rotation.z = x < 0 ? 0.28 : -0.28
    }
    addMesh(group, new ConeGeometry(0.9, 0.7, 4), theme, 'signature-roof', 0, 2.25, 1.15).rotation.y = Math.PI / 4
    addMesh(group, new BoxGeometry(0.62, 0.78, 0.08), '#fff5dc', 'signature-scroll', 0, 1.45, 1.8)
  } else if (subject === 'mathematics' || subject === 'math') {
    addMesh(group, new CylinderGeometry(1.05, 1.15, 1.5, 8), stone, 'signature-base', 0, 1.15, 1.0)
    addMesh(group, new ConeGeometry(1.2, 1.0, 3), theme, 'signature-roof', 0, 2.4, 1.0).rotation.z = Math.PI
    addMesh(group, new BoxGeometry(1.5, 1.1, 0.1), '#fff1c9', 'signature-board', 0, 1.45, 1.65)
    for (const [x, y, r] of [[-0.42, 1.6, 0.16], [0.35, 1.35, 0.13], [0.05, 1.85, 0.1]] as const) {
      addMesh(group, new TorusGeometry(r, 0.035, 6, 10), theme, 'signature-symbol', x, y, 1.73)
    }
  } else if (subject === 'english') {
    addMesh(group, new CylinderGeometry(0.92, 1.05, 2.6, 10), stone, 'signature-tower', 0, 1.6, 1.0)
    addMesh(group, new ConeGeometry(1.15, 1.2, 10), theme, 'signature-roof', 0, 3.5, 1.0)
    addMesh(group, new SphereGeometry(0.13, 8, 6), '#ffd166', 'signature-orb', 0, 4.18, 1.0)
    addMesh(group, new BoxGeometry(1.35, 0.5, 0.1), '#fff1c9', 'signature-board', 0, 2.05, 1.98)
    for (const x of [-0.45, 0, 0.45]) {
      addMesh(group, new BoxGeometry(0.22, 0.28, 0.06), dark, 'signature-symbol', x, 2.05, 2.05)
    }
  } else if (subject === 'ethics_law') {
    addMesh(group, new CylinderGeometry(0.9, 1.0, 1.3, 10), stone, 'signature-base', 0, 1.0, 1.1)
    addMesh(group, new ConeGeometry(1.1, 0.9, 10), theme, 'signature-roof', 0, 2.1, 1.1)
    addMesh(group, new CylinderGeometry(0.06, 0.06, 1.6, 6), '#7d5a3e', 'signature-scale', 0, 2.4, 1.85)
    addMesh(group, new BoxGeometry(1.8, 0.12, 0.1), '#ffd166', 'signature-scale', 0, 3.05, 1.85)
    for (const x of [-0.75, 0.75]) {
      addMesh(group, new CylinderGeometry(0.25, 0.25, 0.12, 10), '#fff1c9', 'signature-scale', x, 2.72, 1.9)
    }
  } else if (subject === 'art') {
    addMesh(group, new CylinderGeometry(1.15, 1.25, 1.3, 10), stone, 'signature-base', 0, 1.0, 1.0)
    addMesh(group, new ConeGeometry(1.3, 1.0, 12), theme, 'signature-roof', 0, 2.15, 1.0)
    const palette = addMesh(group, new CylinderGeometry(0.8, 0.8, 0.14, 14), '#f6dfb8', 'signature-palette', 0, 2.75, 1.5)
    palette.rotation.x = Math.PI / 2
    for (const [x, y, color] of [[-0.35, 0.2, '#ff7a90'], [0.2, 0.3, '#ffd166'], [0.35, -0.2, '#6fb1d8']] as const) {
      addMesh(group, new SphereGeometry(0.12, 6, 5), color, 'signature-paint', x, 2.75 + y, 1.6)
    }
  } else if (subject === 'pe_health' || subject === 'physical_education') {
    addMesh(group, new CylinderGeometry(1.4, 1.5, 0.5, 16), '#7db36a', 'signature-field', 0, 0.8, 1.0)
    addMesh(group, new TorusGeometry(1.05, 0.06, 6, 20), '#fff1c9', 'signature-track', 0, 1.08, 1.0).rotation.x = Math.PI / 2
    addMesh(group, new SphereGeometry(0.55, 12, 8), '#f4f0df', 'signature-ball', 0, 1.65, 1.05)
    for (const x of [-1.15, 1.15]) {
      addMesh(group, new CylinderGeometry(0.06, 0.06, 1.5, 6), '#7d5a3e', 'signature-flag', x, 1.55, 1.0)
      addMesh(group, new BoxGeometry(0.5, 0.3, 0.06), theme, 'signature-flag', x + 0.25, 2.1, 1.0)
    }
  } else if (subject === 'personal_social') {
    addMesh(group, new BoxGeometry(2.4, 1.7, 1.2), stone, 'signature-hall', 0, 1.25, 1.1)
    addMesh(group, new ConeGeometry(1.6, 0.9, 4), theme, 'signature-roof', 0, 2.5, 1.1).rotation.y = Math.PI / 4
    for (const x of [-0.7, 0.7]) {
      addMesh(group, new CylinderGeometry(0.13, 0.16, 1.3, 8), '#7d5a3e', 'signature-column', x, 1.25, 1.75)
    }
    addMesh(group, new SphereGeometry(0.2, 8, 6), '#ffe1b0', 'signature-figure', -0.35, 1.95, 1.8)
    addMesh(group, new SphereGeometry(0.2, 8, 6), '#ffe1b0', 'signature-figure', 0.35, 1.95, 1.8)
  } else if (subject === 'information_technology') {
    addMesh(group, new CylinderGeometry(1.25, 1.35, 1.2, 12), '#bccfd0', 'signature-lab', 0, 0.95, 1.0)
    const dome = addMesh(group, new SphereGeometry(1.1, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), theme, 'signature-dome', 0, 1.55, 1.0)
    dome.material = material(theme, 0.3)
    addMesh(group, new CylinderGeometry(0.08, 0.08, 1.1, 6), '#ffd166', 'signature-antenna', 0, 3.0, 1.0)
    addMesh(group, new SphereGeometry(0.16, 8, 6), '#ffd166', 'signature-orb', 0, 3.6, 1.0)
    addMesh(group, new BoxGeometry(1.0, 0.5, 0.08), '#243d55', 'signature-screen', 0, 1.35, 2.25)
    addMesh(group, new BoxGeometry(0.7, 0.3, 0.04), theme, 'signature-screen-glow', 0, 1.35, 2.31)
  }
}

function addSubjectThemeProp(group: Group, subject: string, theme: string): void {
  const bodyColor = darkenColor(theme, 0.72)
  if (subject === 'chinese') {
    for (const x of [-1.5, 1.5]) {
      addMesh(
        group,
        new CylinderGeometry(0.12, 0.16, 1.2, 6),
        '#7d5a3e',
        'theme-tree',
        x,
        1.25,
        1.3,
      )
      addMesh(group, new SphereGeometry(0.55, 8, 6), '#f5a7c0', 'theme-blossom', x, 2.15, 1.3)
    }
    addMesh(group, new BoxGeometry(1.45, 0.34, 0.08), bodyColor, 'theme-sign', 0, 2.46, 1.3)
  } else if (subject === 'mathematics' || subject === 'math') {
    const triangle = addMesh(
      group,
      new ConeGeometry(0.62, 1.1, 3),
      theme,
      'theme-symbol',
      0,
      3.45,
      0.1,
    )
    triangle.rotation.z = Math.PI
    addMesh(group, new BoxGeometry(1.1, 0.16, 0.08), '#ffe6a0', 'theme-symbol', 0, 3.15, 0.16)
  } else if (subject === 'english') {
    addMesh(group, new BoxGeometry(1.2, 0.3, 0.08), '#f7e8ff', 'theme-symbol', 0, 3.4, 1.2)
    addMesh(group, new SphereGeometry(0.2, 8, 6), '#ffd166', 'theme-orb', -0.55, 4.05, 0.1)
    addMesh(group, new SphereGeometry(0.2, 8, 6), '#4aa6b8', 'theme-orb', 0.55, 4.05, 0.1)
  } else if (subject === 'ethics_law' || subject === 'politics') {
    addMesh(
      group,
      new CylinderGeometry(0.06, 0.06, 1.3, 6),
      '#7d5a3e',
      'theme-pole',
      -0.9,
      2.85,
      1.05,
    )
    addMesh(group, new BoxGeometry(1.1, 0.2, 0.08), theme, 'theme-symbol', 0, 3.55, 1.05)
    addMesh(group, new BoxGeometry(0.9, 0.08, 0.08), theme, 'theme-symbol', 0, 3.2, 1.05)
  } else if (subject === 'art') {
    addMesh(
      group,
      new CylinderGeometry(0.58, 0.58, 0.08, 12),
      '#f6dfb8',
      'theme-palette',
      0.25,
      3.15,
      1.15,
    )
    for (const [x, c] of [
      [-0.05, '#ff7a90'],
      [0.25, '#ffd166'],
      [0.55, '#6fb1d8'],
    ] as const) {
      addMesh(group, new SphereGeometry(0.1, 6, 5), c, 'theme-paint', x, 3.22, 1.25)
    }
  } else if (subject === 'pe_health' || subject === 'physical_education') {
    addMesh(group, new SphereGeometry(0.48, 12, 8), '#f4f0df', 'theme-ball', 0.8, 3.5, 0.8)
    addMesh(group, new BoxGeometry(0.95, 0.08, 0.5), '#b46c46', 'theme-track', -0.6, 2.85, 1.25)
  } else if (subject === 'personal_social') {
    addMesh(group, new SphereGeometry(0.18, 8, 6), '#ffe1b0', 'theme-figure', -0.45, 3.45, 0.85)
    addMesh(group, new SphereGeometry(0.18, 8, 6), '#ffe1b0', 'theme-figure', 0.45, 3.45, 0.85)
    addMesh(group, new BoxGeometry(1.25, 0.16, 0.1), theme, 'theme-sign', 0, 2.85, 1.2)
  } else if (subject === 'information_technology') {
    addMesh(group, new BoxGeometry(1.2, 0.78, 0.08), '#243d55', 'theme-screen', 0, 3.35, 1.05)
    addMesh(group, new BoxGeometry(0.9, 0.5, 0.04), theme, 'theme-screen-glow', 0, 3.35, 1.11)
    addMesh(group, new BoxGeometry(0.55, 0.1, 0.2), '#7a5a43', 'theme-screen-stand', 0, 2.86, 1.05)
  }
}

export function masteryRatio(tower: CastleTower): number {
  if (tower.total_count <= 0) return 0
  return Math.max(0, Math.min(1, tower.mastered_count / tower.total_count))
}

/**
 * Mastery ratio → visual growth stage. Thresholds match the five-step
 * "城堡升级之路" track on the page; the ratio itself is the real learning data.
 */
export function buildingStage(tower: CastleTower): CastleStage {
  const ratio = masteryRatio(tower)
  if (ratio >= 0.75) return 5
  if (ratio >= 0.5) return 4
  if (ratio >= 0.25) return 3
  if (ratio > 0) return 2
  return 1
}

/**
 * The landscape is fixed scenery: rebuilding its thousands of merged parts
 * on every mount dominated scene construction time. Cache one template per
 * island spread and clone its object graph (geometry/materials stay shared).
 */
const landscapeTemplates = new Map<number, Group>()

/** Shared clock for tree-crown sway; the render loop owns the only writer. */
export const castleWindUniform: UniformNode<'float'> = uniform(0)

type NodePositionMaterial = Material & {
  positionNode?: WebGPUNode
  castShadowPositionNode?: WebGPUNode
}

const windPatchedMaterials = new WeakSet<Material>()
const treeWindPosition = Fn(() => {
  const local = positionGeometry
  const swayX = sin(
    castleWindUniform.add(local.x.mul(0.45)).add(local.z.mul(0.6)),
  ).mul(max(local.y.sub(0.75), float(0))).mul(0.045)
  const swayZ = cos(
    castleWindUniform.mul(0.83).add(local.x.mul(0.5)),
  ).mul(max(local.y.sub(0.9), float(0))).mul(0.02)
  return local.add(vec3(swayX, 0, swayZ))
})()
function patchTreeWind(mat: Material): void {
  if (windPatchedMaterials.has(mat)) return
  windPatchedMaterials.add(mat)
  const nodeMaterial = mat as NodePositionMaterial
  nodeMaterial.positionNode = treeWindPosition
  // WebGPU shadow passes use this node, falling back to positionNode.
  nodeMaterial.castShadowPositionNode = treeWindPosition
}
function applyTreeWind(mesh: Mesh): void {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
  materials.forEach((mat) => { if (mat) patchTreeWind(mat) })
}

function attachSharedLandscape(root: Group, towerCount: number, stage: CastleStage): void {
  const spread = Math.max(17, Math.min(24, towerCount * 1.1 + 13))
  let template = landscapeTemplates.get(spread)
  if (!template) {
    template = new Group()
    buildLandscape(template, towerCount)
    landscapeTemplates.set(spread, template)
  }
  for (const child of template.children) {
    const type = String(child.userData.type ?? '')
    if (stage < 3 && (type === 'rainbow' || type === 'distant-mountain')) continue
    // Low stages keep a quieter landscape: tall waterfall sheets and their
    // pale foam/rock backplates read as unfinished slabs at panorama scale.
    if (/waterfall|lake-bank/.test(type)) continue
    if (stage <= 2 && type === 'mountain') {
      const bands = child.children.filter((item) => item instanceof Mesh)
      const chosen = bands[bands.length - 1]
      if (!chosen) continue
      const clone = chosen.clone(true)
      clone.userData = { ...(clone.userData as Record<string, unknown> ?? {}), sharedLandscape: true }
      root.add(clone)
      continue
    }
    // Low stages keep mature vegetation but thin out crowds and formal plaza
    // furniture; the settlement reads as a garden town still growing rather
    // than a bare map or a fully finished civic square.
    if (stage <= 2 && (type === 'animal' || type === 'stream-ecology')) {
      const parts = child.children.filter((item) => item instanceof Mesh || item instanceof Group)
      parts.forEach((part, index) => {
        if (index % 2 !== 0) return
        const clone = part.clone(true)
        clone.traverse((obj) => {
          obj.userData = { ...(obj.userData as Record<string, unknown> ?? {}), sharedLandscape: true }
        })
        root.add(clone)
      })
      continue
    }
    if (stage <= 2 && /plaza-(detail|tile|furniture)|bench|lamp-(post|light|cap)/.test(type)) continue
    // Only one ridge band remains at low stages; its soft unlit front face
    // reads as distant hills rather than the pale slabs of the full wall.
    if (stage <= 2 && type === 'mountain') {
      const bands = child.children.filter((item) => item instanceof Mesh)
      const chosen = bands[bands.length - 1]
      if (!chosen) continue
      const clone = chosen.clone(true)
      clone.userData = { ...(clone.userData as Record<string, unknown> ?? {}), sharedLandscape: true }
      root.add(clone)
      continue
    }
    const clone = child.clone(true)
    clone.traverse((obj) => {
      obj.userData = { ...(obj.userData as Record<string, unknown> ?? {}), sharedLandscape: true }
      if (obj.userData.type === 'tree' && obj instanceof Mesh) applyTreeWind(obj)
    })
    root.add(clone)
  }
}

/** Build the full castle landscape from API data. */
export function buildCastleScene(
  castle: CastleIndex,
  models: CastleModelSet | null = null,
  stageOverride?: number,
): CastleScene {
  const root = new Group()
  const towers = new Map<string, Group>()
  const windows: Mesh[] = []
  const windowSubjects = new Map<Mesh, string>()

  const count = Math.max(1, castle.towers.length)
  const townStage = (stageOverride ?? Math.max(
    ...castle.towers.map((tower) => buildingStage(tower)),
    1,
  )) as CastleStage
  const animated: CastleScene['animated'] = {
    flags: [],
    butterflies: [],
    birds: [],
    clouds: [],
    ripples: [],
    smoke: [],
    waterHighlights: [],
  }
  attachSharedLandscape(root, count, townStage)

  // The central keep is a backdrop landmark: it sits behind the subject
  // plots and must never hide them from the default camera.
  const central = new Group()
  central.userData.type = 'central-castle'
  central.position.set(0, 1.62, -13.0)
  central.scale.setScalar(0.34)
  root.add(central)
  // Small dark scallops just above the mound ground the keep without
  // becoming an oversized shadow plane.
  const keepContact = new BatchBuilder()
  for (let i = 0; i < 22; i++) {
    const angle = (i / 22) * Math.PI * 2
    keepContact.add(
      new CylinderGeometry(0.38, 0.44, 0.035, 10),
      i % 2 === 0 ? '#36583b' : '#456848',
      Math.cos(angle) * 3.7,
      1.64,
      -13.0 + Math.sin(angle) * 2.4,
    )
  }
  keepContact.flush(root, undefined, 'contact-shadow', false)
  buildCentralCastle(central, castle.streak_days, townStage)
  addHeroKnowledgeHall(central, townStage)

  const town = new Group()
  town.userData.type = 'town'
  root.add(town)

  // v61: the reference expects named disciplines to be visible as real plots.
  // Stable aliases map the API's subject mix onto twelve readable slots; any
  // remaining subject keeps a smaller rear terrace.
  const namedSlots = new Map<string, readonly [number, number]>([
    ['chinese', [-13.4, 0.2]],
    ['mathematics', [-10.2, -4.8]],
    ['math', [-11.8, -7.0]],
    ['english', [-6.3, -7.2]],
    ['ethics_law', [6.3, -7.2]],
    ['politics', [4.2, -8.6]],
    ['art', [10.2, -4.8]],
    ['pe_health', [13.4, 0.2]],
    ['physical_education', [15.4, 2.2]],
    ['music', [15.4, -1.8]],
    ['personal_social', [-9.2, 6.6]],
    ['information_technology', [9.2, 6.6]],
    ['computing', [11.4, 7.9]],
    ['geography', [-18.2, 6.0]],
    ['history', [-17.8, -7.4]],
    ['science', [17.8, -7.4]],
    ['biology', [18.0, 6.2]],
  ])
  const canonicalAlias = new Map<string, string>([
    ['math', 'mathematics'],
    ['politics', 'ethics_law'],
    ['physical_education', 'pe_health'],
    ['music', 'pe_health'],
    ['computing', 'information_technology'],
  ])
  const canonicalSubject = (subject: string): string => canonicalAlias.get(subject) ?? subject
  const otherTowers = castle.towers.filter((tower) => ! namedSlots.has(canonicalSubject(tower.subject)) && ! namedSlots.has(tower.subject))
  castle.towers.forEach((tower, index) => {
    // The eight subjects scored in the brief occupy a stable half-ring around
    // the central keep; every other subject becomes a small rear terraced plot.
    const namedSlot = namedSlots.get(canonicalSubject(tower.subject)) ?? namedSlots.get(tower.subject)
    let x = 0
    let z = 0
    if (namedSlot && count > 1) {
      ;[x, z] = namedSlot
    } else if (count > 1) {
      // Subjects without a bespoke landmark line the outer east and west
      // wings, clear of the central keep and the eight featured plots.
      const otherIndex = otherTowers.findIndex((other) => other.subject === tower.subject)
      const totalOthers = Math.max(1, otherTowers.length)
      const half = Math.ceil(totalOthers / 2)
      const side = otherIndex < half ? -1 : 1
      const rank = otherIndex < half ? otherIndex : otherIndex - half
      const rows = Math.max(1, otherIndex < half ? half : totalOthers - half)
      const t = rows > 1 ? rank / (rows - 1) : 0.5
      x = side * (12.4 - Math.abs(t - 0.5) * 1.2)
      z = -6.4 + t * 9.6
    }
    // With GLB art present, the plot keeps only growth anchors, progress
    // bricks and picking surfaces; the GLB owns the visible architecture.
    const stage = (stageOverride && stageOverride >= 1 && stageOverride <= 5
      ? stageOverride
      : buildingStage(tower)) as CastleStage
    const artAvailable = Boolean(models && subjectModel(models, tower.subject, stage))
    const group = buildTower(tower, x, z, {
      ornamentalLandmarks: !models,
      artBuilding: artAvailable,
      // Subjects without a bespoke GLB landmark keep a low terraced outpost so
      // the skyline stays owned by the eight storybook buildings and the keep.
      compact: Boolean(models) && (!artAvailable || canonicalAlias.has(tower.subject)),
      stageOverride,
    })
    if ((!namedSlot || canonicalAlias.has(tower.subject)) && count > 1) {
      group.scale.setScalar(0.58)
      group.position.y = 0.32
    }
    // A single elevated pennant repeats the subject accent above every
    // landmark. It makes the building itself readable from the overview even
    // when the DOM plaque is hidden by collision avoidance.
    if (FEATURED_SUBJECTS.includes(tower.subject as never) || canonicalAlias.has(tower.subject)) {
      const accent = LANDMARK_ACCENTS[tower.subject] ?? '#d4a85f'
      const pole = addMesh(group, new CylinderGeometry(0.035, 0.04, 2.6, 8), '#fff5df', 'landmark-pennant-pole', 1.15, 3.7, -0.6)
      const cloth = addMesh(group, new ConeGeometry(0.5, 1.05, 3), accent, 'landmark-pennant', 1.65, 4.55, -0.6)
      cloth.rotation.z = Math.PI / 2
      pole.userData.castleArt = true
      cloth.userData.castleArt = true
    }
    town.add(group)
    towers.set(tower.subject, group)

    const art = models ? subjectModel(models, tower.subject, stage) : null
    if (art) {
      // Blender models face +Y, which the glTF exporter turns into -Z.
      // Rotate them to face the camera (+Z). The plot origin is the single
      // stable ground anchor, so upgrading swaps the model without moving it.
      art.rotation.y = Math.PI
      // The Blender kit is sized to its plot, but the panorama camera sits
      // far above the town. A stage-scaled presentation lift keeps the real
      // architecture legible without a CSS/canvas trick or a fake billboard.
      art.scale.setScalar(stage >= 5 ? 1.38 : stage >= 4 ? 1.26 : stage >= 3 ? 1.12 : stage >= 2 ? 1.0 : 0.88)
      art.userData.type = 'subject-art'
      group.add(art)
    }
    // Blender buildings bring their own fence, garden and lanterns; adding
    // the legacy low-poly decor on top would clash with them.
    if (!art) buildPlotDecor(group, tower.subject, index, castle.streak_days)

    const towerWindows = castle.windows.filter((w) => w.subject === tower.subject)
    const windowMeshes = buildWindows(towerWindows, group, buildingStage(tower))
    windowMeshes.forEach((mesh) => {
      windows.push(mesh)
      windowSubjects.set(mesh, tower.subject)
    })
  })

  buildPaths(town, towers)
  addScenicLife(root, animated)
  if (townStage <= 2) {
    // The shared fountain stays animated, but its formal book crest, crystal
    // finial, swans and outer ring are mature civic details. Hide them at
    // low preview stages so a starting town is visibly simpler.
    root.traverse((obj) => {
      const type = String(obj.userData?.type ?? '')
      if (/^(fountain-book|fountain-crystal|plaza-ring|swan|swan-neck)$/.test(type)) obj.visible = false
    })
  }
  for (const [x, z, radius] of [
    [0, 1.6, 1.1],
    [-9.2, 9.4, 1.4],
    [5.6, 7.2, 0.9],
  ] as const) {
    for (let i = 0; i < 3; i += 1) {
      const ripple = new Mesh(
        new TorusGeometry(radius, 0.035, 6, 36),
        new MeshBasicMaterial({ color: '#d9faff', transparent: true, opacity: 0.48, depthWrite: false }),
      )
      ripple.rotation.x = -Math.PI / 2
      ripple.position.set(x, 1.02 + i * 0.006, z)
      ripple.userData.rippleIndex = animated.ripples.length
      root.add(ripple)
      animated.ripples.push(ripple)
    }
  }
  const islandSpread = Math.max(17, Math.min(24, count * 1.1 + 13))
  for (let i = 0; i < 18; i += 1) {
    const angle = (i / 18) * Math.PI * 2
    const radius = islandSpread - 0.85
    const highlight = new Mesh(
      new BoxGeometry(1.45, 0.035, 0.1),
      new MeshBasicMaterial({ color: '#d8f8ff', transparent: true, opacity: 0.26, depthWrite: false }),
    )
    highlight.position.set(Math.cos(angle) * radius, -0.53, Math.sin(angle) * radius)
    highlight.rotation.y = -angle
    highlight.userData.waterHighlightIndex = animated.waterHighlights.length
    highlight.userData.baseAngle = angle
    highlight.userData.baseRadius = radius
    root.add(highlight)
    animated.waterHighlights.push(highlight)
  }
  return { root, towers, windows, windowSubjects, models, animated }
}

/**
 * Subject-colour ground medallion placed beside the plot front, clear of the
 * central entrance and tower labels. All parts are batched by colour.
 */
function addPlotGroundEmblem(group: Group, subject: string, theme: string): void {
  // The v3 GLB already supplies each courtyard and entrance. A full disc here
  // used to cover the plot floor and read as a cheap coloured badge. Keep only
  // a narrow stone threshold at the building entrance.
  const emblem = new BatchBuilder()
  emblem.add(new BoxGeometry(0.9, 0.08, 0.38), '#dfd1ac', 0, 0.48, 1.9)
  emblem.flush(group, subject, 'plot-ground-emblem', false)
}

/** A small low-poly animal placed on the lawn, with a stable ground anchor. */
function addAnimal(
  parent: Group,
  kind: 'deer' | 'rabbit' | 'squirrel' | 'bird',
  x: number,
  z: number,
  scale = 1,
): Group {
  const animal = new Group()
  animal.userData = { type: 'animal', kind }
  const fur = kind === 'deer' ? '#c68b52' : kind === 'rabbit' ? '#f7efe0' : '#b56b3a'
  const white = '#fff8e8'
  if (kind === 'deer') {
    addMesh(animal, new SphereGeometry(0.34 * scale, 12, 8), fur, 'animal-body', 0, 0.6 * scale, 0)
    addMesh(animal, new SphereGeometry(0.2 * scale, 10, 8), fur, 'animal-head', 0.32 * scale, 0.95 * scale, 0)
    for (const side of [-1, 1]) {
      addMesh(animal, new CylinderGeometry(0.035 * scale, 0.045 * scale, 0.4 * scale, 6), fur, 'animal-leg', side * 0.2 * scale, 0.2 * scale, 0.12 * scale)
      addMesh(animal, new CylinderGeometry(0.018 * scale, 0.03 * scale, 0.32 * scale, 6), '#7d5a3e', 'animal-antler', 0.3 * scale + side * 0.08 * scale, 1.22 * scale, 0)
    }
    addMesh(animal, new SphereGeometry(0.05 * scale, 8, 6), white, 'animal-tail', -0.35 * scale, 0.68 * scale, 0)
  } else if (kind === 'rabbit') {
    addMesh(animal, new SphereGeometry(0.24 * scale, 12, 8), fur, 'animal-body', 0, 0.38 * scale, 0)
    addMesh(animal, new SphereGeometry(0.16 * scale, 10, 8), fur, 'animal-head', 0.2 * scale, 0.6 * scale, 0)
    for (const side of [-1, 1]) {
      addMesh(animal, new CylinderGeometry(0.045 * scale, 0.03 * scale, 0.34 * scale, 8), fur, 'animal-ear', 0.22 * scale + side * 0.07 * scale, 0.83 * scale, 0)
    }
    addMesh(animal, new SphereGeometry(0.1 * scale, 8, 6), white, 'animal-tail', -0.25 * scale, 0.42 * scale, 0)
  } else if (kind === 'squirrel') {
    addMesh(animal, new SphereGeometry(0.2 * scale, 10, 8), fur, 'animal-body', 0, 0.35 * scale, 0)
    addMesh(animal, new SphereGeometry(0.14 * scale, 10, 8), fur, 'animal-head', 0.16 * scale, 0.6 * scale, 0)
    const tail = addMesh(animal, new SphereGeometry(0.26 * scale, 10, 8), fur, 'animal-tail', -0.28 * scale, 0.62 * scale, 0)
    tail.scale.set(0.75, 1.35, 0.75)
  } else {
    for (const side of [-1, 1]) {
      const wing = addMesh(animal, new SphereGeometry(0.11 * scale, 8, 6), '#bcd8f0', 'animal-wing', side * 0.12 * scale, 0.05 * scale, 0)
      wing.scale.set(1.3, 0.3, 0.6)
    }
    addMesh(animal, new SphereGeometry(0.1 * scale, 8, 6), '#6f9ec4', 'animal-head', 0, 0.1 * scale, 0.08 * scale)
  }
  animal.position.set(x, 0.56, z)
  parent.add(animal)
  return animal
}

/**
 * A few small animated details and a visible wildlife cast give the
 * miniature town the lived-in feeling of the reference illustration.
 */
function addScenicLife(root: Group, animated: CastleScene['animated']): void {
  for (const [x, z, height] of [
    [-10.6, 6.0, 4.4],
    [10.6, 5.8, 4.4],
    [0, -8.8, 4.2],
  ] as const) {
    const pole = addMesh(root, new CylinderGeometry(0.035, 0.045, height, 8), '#a98a62', 'flag-pole', x, 0.6 + height / 2, z)
    pole.castShadow = false
    const cloth = addMesh(root, new BoxGeometry(0.52, 0.34, 0.035), '#f2c66b', 'flag', x + 0.28, 0.6 + height - 0.22, z)
    cloth.castShadow = false
    animated.flags.push(cloth)
  const chimneySmoke = new Group()
  chimneySmoke.userData.type = 'chimney-smoke'
  for (let i = 0; i < 4; i += 1) {
    const puff = addMesh(
      chimneySmoke,
      new SphereGeometry(0.16 + i * 0.07, 8, 6),
      '#f8f3e8',
      'smoke-puff',
      0,
      i * 0.33,
      0,
    )
    puff.castShadow = false
  }
  chimneySmoke.position.set(x - 0.44, 3.0, z)
  chimneySmoke.userData.baseX = x - 0.44
  chimneySmoke.userData.baseY = 3.0
  chimneySmoke.userData.smokeIndex = animated.smoke.length
  root.add(chimneySmoke)
  animated.smoke.push(chimneySmoke)
  }
  for (let i = 0; i < 12; i++) {
    const x = -11 + i * 2.0
    const z = 3.2 + (i % 3) * 1.7
    const butterfly = new Group()
    butterfly.userData.type = 'butterfly'
    for (const side of [-1, 1]) {
      const wing = addMesh(butterfly, new SphereGeometry(0.16, 6, 4), i % 2 ? '#ffd166' : '#f2a6bd', 'butterfly-wing', side * 0.13, 0, 0)
      wing.scale.set(1, 0.5, 0.35)
      wing.castShadow = false
    }
    butterfly.position.set(x, 1.45, z)
    root.add(butterfly)
    animated.butterflies.push(butterfly)
  }

  for (let i = 0; i < 5; i++) {
    const bird = new Group()
    bird.userData.type = 'bird'
    for (const side of [-1, 1]) {
      const wing = addMesh(bird, new BoxGeometry(0.34, 0.025, 0.1), '#ffffff', 'bird-wing', side * 0.18, 0, 0)
      wing.rotation.z = side * 0.24
      wing.castShadow = false
    }
    bird.position.set(-7 + i * 6, 8.5 + i * 0.6, -12 - i * 1.5)
    root.add(bird)
    animated.birds.push(bird)
  }

  // Grounded wildlife at the lawn edges, away from entrances and labels.
  // Deer/rabbit pairs occupy the visible z=2..9 band above the bottom HUD.
  const spots: Array<['deer' | 'rabbit' | 'squirrel' | 'bird', number, number, number]> = [
    ['deer', -15.0, 1.0, 2.4],
    ['rabbit', -13.8, 2.2, 1.45],
    ['deer', -12.0, 3.4, 2.1],
    ['rabbit', -10.6, 2.4, 1.9],
    ['rabbit', -8.6, 4.2, 1.35],
    ['squirrel', -5.4, 5.2, 1.05],
    ['deer', 15.0, 1.0, 2.4],
    ['rabbit', 13.8, 2.2, 1.45],
    ['deer', 12.0, 3.4, 2.1],
    ['rabbit', 10.6, 2.4, 1.9],
    ['squirrel', 6.2, -8.8, 0.85],
    ['bird', -2.8, 7.4, 1.1],
    ['bird', 3.2, 8.2, 1.05],
    ['rabbit', -3.8, 10.0, 1.1],
    ['deer', 2.0, 11.2, 1.15],
    ['squirrel', 9.8, 9.2, 0.95],
  ]
  for (const [kind, x, z, scale] of spots) addAnimal(root, kind, x, z, scale)
}

/**
 * One reusable facade kit: framed windows, arched niches, cornices, a small
 * balcony, buttresses, roof trim and a pennant. All parts are batched per
 * colour so the storybook buildings gain real depth without draw-call cost.
 */
function addStorybookFacadeDetail(
  group: Group,
  theme: string,
  subject: string,
  halfWidth: number,
  frontZ: number,
  centerY: number,
  height: number,
  sideX: number,
): void {
  const detail = new BatchBuilder()
  const trim = '#c9a875'
  const cream = '#fff1c9'
  const gold = '#f6d477'
  const lowerY = centerY + height * 0.18
  const upperY = centerY + height * 0.68

  // Two horizontal cornices separate the ground floor, upper storey and roof.
  for (const [dy, depth] of [[0.08, 0.14], [0.92, 0.12]] as const) {
    detail.add(new BoxGeometry(halfWidth * 2.12, 0.1, depth), trim, 0, centerY + height * dy, frontZ + 0.05)
    for (const side of [-1, 1]) {
      detail.add(new BoxGeometry(0.12, 0.1, halfWidth * 1.86), trim, sideX + side * 0.04, centerY + height * dy, 0)
    }
  }

  for (const side of [-1, 1]) {
    const wx = side * halfWidth * 0.55
    // Lower framed window with a shallow stone arch.
    detail.add(new BoxGeometry(0.46, 0.52, 0.05), theme, wx, lowerY, frontZ + 0.06)
    detail.add(new BoxGeometry(0.34, 0.4, 0.04), cream, wx, lowerY, frontZ + 0.1)
    detail.add(new TorusGeometry(0.23, 0.04, 6, 12, Math.PI), trim, wx, lowerY + 0.25, frontZ + 0.12)
    // Upper arched niche reads as a separate storey at panorama distance.
    detail.add(new BoxGeometry(0.36, 0.44, 0.04), theme, wx, upperY, frontZ + 0.06)
    detail.add(new TorusGeometry(0.18, 0.035, 6, 12, Math.PI), gold, wx, upperY + 0.2, frontZ + 0.1)
    // Front buttress with a small cap, kept outside the door and windows.
    const bx = side * halfWidth * 0.9
    detail.add(new BoxGeometry(0.17, height * 0.62, 0.18), trim, bx, centerY + height * 0.32, frontZ + 0.08)
    detail.add(new ConeGeometry(0.13, 0.22, 6), trim, bx, centerY + height * 0.66, frontZ + 0.08)
    // Side-face windows and their arches, oriented once into named geometry.
    const sideFrame = new BoxGeometry(0.05, 0.4, 0.3)
    const sidePane = new BoxGeometry(0.03, 0.3, 0.22)
    const sideArch = new TorusGeometry(0.19, 0.035, 6, 12, Math.PI)
    sideArch.rotateY(Math.PI / 2)
    for (const z of [-halfWidth * 0.32, halfWidth * 0.32]) {
      detail.add(sideFrame, theme, sideX + side * 0.05, lowerY, z)
      detail.add(sidePane, cream, sideX + side * 0.08, lowerY, z)
      detail.add(sideArch, trim, sideX + side * 0.1, lowerY + 0.2, z)
    }
  }

  // A compact balcony above the doorway leaves the entrance itself clear.
  const balconyY = centerY + height * 0.54
  detail.add(new BoxGeometry(halfWidth * 0.96, 0.08, 0.24), trim, 0, balconyY, frontZ + 0.16)
  detail.add(new BoxGeometry(halfWidth * 0.96, 0.06, 0.06), gold, 0, balconyY + 0.24, frontZ + 0.24)
  for (let i = -3; i <= 3; i++) {
    detail.add(new CylinderGeometry(0.028, 0.028, 0.22, 6), cream, i * halfWidth * 0.14, balconyY + 0.13, frontZ + 0.24)
  }

  // Contrast roof band and a slim roof pennant finish the silhouette.
  detail.add(new BoxGeometry(halfWidth * 2.0, 0.08, 0.1), theme, 0, centerY + height * 0.98, frontZ + 0.02)
  for (const side of [-1, 1]) {
    detail.add(new BoxGeometry(0.1, 0.08, halfWidth * 1.6), theme, sideX + side * 0.04, centerY + height * 0.98, 0)
  }
  const poleX = halfWidth * 0.72
  const poleY = centerY + height * 0.98 + 0.36
  detail.add(new CylinderGeometry(0.032, 0.04, 0.72, 6), '#7a5a43', poleX, poleY, -halfWidth * 0.16)
  const pennant = new BoxGeometry(0.34, 0.2, 0.03)
  pennant.rotateY(0.18)
  detail.add(pennant, theme, poleX + 0.18, poleY + 0.22, -halfWidth * 0.16)

  detail.flush(group, subject, 'facade-detail', false)
}

function addFallingWater(root: Group, x: number, topY: number, baseY: number, z: number): void {
  const band = new BatchBuilder()
  const count = 10
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1)
    const y = topY + (baseY - topY) * t
    band.add(new BoxGeometry(1.3 + t * 0.5, (topY - baseY) / count + 0.05, 0.16), '#dff4f7', x + Math.sin(t * Math.PI) * 0.18, y, z + t * 0.8)
  }
  band.flush(root, undefined, 'waterfall', false)
  const mist = addMesh(root, new SphereGeometry(0.8, 10, 8), '#e6f6f7', 'waterfall-mist', x, baseY + 0.1, z + 0.8)
  mist.scale.y = 0.45
  mist.castShadow = false
}

/** v63: a tall right-rear cascade feeding the winding stream and pond. */
function addV63Waterfall(root: Group): void {
  const fallX = 15.6
  const fallZ = -4.8
  const shelf = new BatchBuilder()
  for (let i = 0; i < 6; i++) {
    const rock = new DodecahedronGeometry(0.85 + i * 0.08, 0)
    rock.scale(1.65, 0.6, 0.9)
    shelf.add(rock, i % 2 === 0 ? '#b5a78c' : '#d2c1a0', fallX, 2.2 + i * 1.05, fallZ - 0.35 - i * 0.16)
  }
  const sheet = new BatchBuilder()
  for (let i = 0; i < 10; i++) {
    const t = i / 9
    const width = 2.0 + Math.sin(t * Math.PI) * 0.55
    sheet.add(new BoxGeometry(width + 0.55, 0.58, 0.2), i % 2 === 0 ? '#b9f0ff' : '#58cdea', fallX, 8.2 - t * 6.5, fallZ + 0.28 + t * 0.8, 0.1)
    sheet.add(new BoxGeometry(width * 0.75, 0.5, 0.08), '#e9fbff', fallX + 0.18, 8.2 - t * 6.5, fallZ + 0.42 + t * 0.8, 0.1)
    if (i % 3 === 1) {
      sheet.add(new BoxGeometry(width * 0.4, 0.24, 0.08), '#ffffff', fallX + (i % 2 ? 0.5 : -0.45), 8.0 - t * 6.5, fallZ + 0.5 + t * 0.8, 0.1)
    }
  }
  for (let i = 0; i < 9; i++) {
    const t = i / 8
    const foam = new BoxGeometry(1.5 - t * 0.45, 0.06, 0.35)
    foam.rotateY(-0.25 - t * 0.18)
    sheet.add(foam, '#dff4f7', fallX - 0.5 - t * 1.6, 1.18, fallZ + 1.1 + t * 1.4)
  }
  shelf.flush(root, undefined, 'mountain', false)
  sheet.flush(root, undefined, 'waterfall', false)
  const pool = addMesh(root, new CylinderGeometry(2.7, 2.9, 0.12, 32), '#79dcec', 'lake', fallX - 1.2, 1.05, fallZ + 2.1)
  pool.scale.set(1.2, 1, 0.82)
  pool.castShadow = false
  const mist = addMesh(root, new SphereGeometry(1.0, 10, 8), '#e6f6f7', 'waterfall-mist', fallX, 1.4, fallZ + 1.05)
  mist.scale.set(1.5, 0.45, 0.9)
  mist.castShadow = false

  // The pool drains into the right-hand bend of the foreground stream.
  const runout = new CatmullRomCurve3([
    new Vector3(fallX - 1.2, 1.0, fallZ + 2.1),
    new Vector3(15.2, 1.0, -5.4),
    new Vector3(14.6, 1.0, -1.2),
    new Vector3(14.1, 1.0, 2.0),
    new Vector3(13.5, 1.0, 4.2),
  ])
  const runoutPoints = runout.getPoints(24)
  const runoutRibbon = (halfWidth: number, y: number): BufferGeometry => {
    const positions: number[] = []
    const indices: number[] = []
    runoutPoints.forEach((pt, i) => {
      const prev = runoutPoints[Math.max(0, i - 1)]
      const next = runoutPoints[Math.min(runoutPoints.length - 1, i + 1)]
      const dx = next.x - prev.x
      const dz = next.z - prev.z
      const len = Math.hypot(dx, dz) || 1
      const nx = -dz / len
      const nz = dx / len
      positions.push(pt.x + nx * halfWidth, y, pt.z + nz * halfWidth)
      positions.push(pt.x - nx * halfWidth, y, pt.z - nz * halfWidth)
      if (i > 0) {
        const a = (i - 1) * 2
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      }
    })
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  const runoutBank = material('#e2d0aa', 0.9)
  runoutBank.side = DoubleSide
  const bankMesh = new Mesh(runoutRibbon(1.7, 0.96), runoutBank)
  bankMesh.userData.type = 'stream-bank'
  root.add(bankMesh)
  const runoutWater = material('#38d5e8', 0.16)
  runoutWater.side = DoubleSide
  const waterMesh = new Mesh(runoutRibbon(1.55, 1.0), runoutWater)
  waterMesh.userData.type = 'stream'
  root.add(waterMesh)
}

/**
 * v83: a continuous water/ecology layer for the camera-visible midground.
 * Everything is real geometry batched by colour; no mesh billboards, no
 * chained geometry rotations, and no changes to castle or subject architecture.
 */
function addV83Ecology(root: Group, spread: number): void {
  const limitX = Math.min(spread - 2.6, 18.4)
  const limitZ = Math.min(spread - 2.6, 10.6)
  const clampX = (v: number): number => Math.max(-limitX, Math.min(limitX, v))
  const clampZ = (v: number): number => Math.max(-limitZ, Math.min(limitZ, v))
  const plotAnchors = [
    [-13.4, 0.2], [-10.2, -4.8], [-6.3, -7.2], [6.3, -7.2],
    [10.2, -4.8], [13.4, 0.2], [-9.2, 6.6], [9.2, 6.6],
    [-18.2, 6.0], [-17.8, -7.4], [17.8, -7.4], [18.0, 6.2],
    [0, -10.4],
  ] as const
  const clearOfPlot = (x: number, z: number, margin: number): boolean =>
    plotAnchors.every(([px, pz]) => Math.hypot(x - px, z - pz) > margin)

  const orientedBox = (
    batch: BatchBuilder,
    width: number,
    height: number,
    depth: number,
    rotation: number,
    color: string,
    x: number,
    y: number,
    z: number,
    roughness = 0.82,
  ): void => {
    const geometry = new BoxGeometry(width, height, depth)
    geometry.rotateY(rotation)
    batch.add(geometry, color, x, y, z, roughness)
  }

  // A bright winding stream runs through the visible z=-8..-1 band and joins
  // the existing right-hand cascade. Wide pale banks and foam read at a
  // distance without raising the water above the plaza or plot entrances.
  const stream = new BatchBuilder()
  const streamCurve = new CatmullRomCurve3([
    new Vector3(-16.0, 0.9, -5.0),
    new Vector3(-12.6, 0.9, -2.4),
    new Vector3(-9.4, 0.9, -2.0),
    new Vector3(-6.2, 0.9, -3.4),
    new Vector3(-2.8, 0.9, -2.2),
    new Vector3(0.6, 0.9, -2.6),
    new Vector3(4.2, 0.9, -3.0),
    new Vector3(7.8, 0.9, -4.2),
    new Vector3(11.4, 0.9, -5.2),
    new Vector3(14.4, 0.9, -6.8),
  ])
  const streamSamples = streamCurve.getSpacedPoints(30)
  streamSamples.forEach((point, i) => {
    const previous = streamSamples[Math.max(0, i - 1)]
    const next = streamSamples[Math.min(streamSamples.length - 1, i + 1)]
    const dx = next.x - previous.x
    const dz = next.z - previous.z
    const rotation = Math.atan2(dx, dz)
    const nx = -dz / (Math.hypot(dx, dz) || 1)
    const nz = dx / (Math.hypot(dx, dz) || 1)
    for (let lane = -3; lane <= 3; lane++) {
      const color = lane === 0
        ? '#7df0ff'
        : Math.abs(lane) === 3
          ? '#35bcd8'
          : Math.abs(lane) === 2
            ? '#4ed3e6'
            : '#63e2f3'
      orientedBox(
        stream,
        0.64,
        0.1,
        0.92,
        rotation,
        color,
        point.x + nx * lane * 0.7,
        0.91 + (i % 3) * 0.006,
        point.z + nz * lane * 0.7,
        0.18,
      )
    }
    if (i % 2 === 0) {
      orientedBox(stream, 0.12, 0.05, 0.62, rotation, '#f2fdff', point.x, 1.0, point.z, 0.14)
    }
    for (const side of [-1, 1]) {
      const bank = new DodecahedronGeometry(0.24 + ((i * 3) % 4) * 0.04, 0)
      bank.scale(1.5, 0.55, 0.9)
      stream.add(bank, i % 3 === 0 ? '#e7d6b2' : '#cdbb98', point.x + nx * side * 2.5, 0.94, point.z + nz * side * 2.5)
    }
  })
  const pondSurface = new CylinderGeometry(2.55, 2.7, 0.1, 32)
  pondSurface.scale(1.25, 1, 0.78)
  stream.add(pondSurface, '#59d9ea', -9.4, 0.9, -2.0, 0.18)
  const pondRim = new TorusGeometry(2.68, 0.15, 8, 32)
  pondRim.rotateX(Math.PI / 2)
  pondRim.scale(1.25, 1, 0.78)
  stream.add(pondRim, '#e3d0a8', -9.4, 0.97, -2.0)
  const pondFoam = new TorusGeometry(2.05, 0.055, 6, 28)
  pondFoam.rotateX(Math.PI / 2)
  pondFoam.scale(1.25, 1, 0.78)
  stream.add(pondFoam, '#f4ffff', -9.4, 0.99, -2.0, 0.14)
  stream.flush(root, undefined, 'stream', false)

  // Three arched stone bridges are large enough to read from the panorama and
  // sit directly on the new water route.
  const bridges = new BatchBuilder()
  const arch = new TorusGeometry(0.92, 0.12, 8, 20, Math.PI)
  arch.rotateX(Math.PI)
  const addBridge = (x: number, z: number, rotation: number, span: number, width: number): void => {
    orientedBox(bridges, width, 0.16, span, rotation, '#ead9b5', x, 1.16, z)
    orientedBox(bridges, width + 0.16, 0.06, 0.2, rotation, '#cbb68e', x, 1.27, z - span * 0.42)
    orientedBox(bridges, width + 0.16, 0.06, 0.2, rotation, '#cbb68e', x, 1.27, z + span * 0.42)
    bridges.add(arch, '#bda77e', x, 1.0, z)
    for (const side of [-1, 1]) {
      const rail = new BoxGeometry(0.09, 0.09, span * 0.86)
      rail.rotateY(rotation)
      bridges.add(rail, '#cbb68e', x + Math.cos(rotation) * side * width * 0.46, 1.48, z - Math.sin(rotation) * side * width * 0.46)
      for (let post = -1; post <= 1; post++) {
        bridges.add(
          new BoxGeometry(0.09, 0.32, 0.09),
          '#cbb68e',
          x + Math.cos(rotation) * side * width * 0.46 + Math.sin(rotation) * post * span * 0.36,
          1.3,
          z - Math.sin(rotation) * side * width * 0.46 + Math.cos(rotation) * post * span * 0.36,
        )
      }
    }
  }
  for (const [bx, bz] of [
    [-12.6, -2.4], [-2.8, -2.2], [7.8, -4.2],
  ] as const) {
    addBridge(bx, bz, 0, 2.8, 1.0)
  }
  bridges.flush(root, undefined, 'bridge', false)

  // Right-side cascade: a taller, forward sheet in front of the existing
  // ledges, with its own pool and run-out into the winding stream. v140
  // moves it to the clear east bank where the waterfall is visible from the
  // default panorama camera instead of being hidden by the science plot.
  const fallX = 17.6
  const fallZ = -3.2
  const ledges = new BatchBuilder()
  // v188: replace the flat olive cliff box with irregular overlapping rock
  // masses. The fall still reads as water over stone, but the source ridge is
  // no longer a single opaque rectangular block.
  for (let i = 0; i < 9; i++) {
    const chunk = new DodecahedronGeometry(1.15 + (i % 3) * 0.18, 0)
    chunk.scale(1.25, 0.95, 0.72)
    ledges.add(chunk,
      i % 3 === 0 ? '#6f7b60' : i % 3 === 1 ? '#848b6d' : '#a49d7d',
      fallX + Math.sin(i * 2.1) * 0.72,
      1.1 + i * 0.92,
      fallZ - 1.35 - (i % 2) * 0.32,
      0.94)
  }
  const ledge = new DodecahedronGeometry(0.98, 0)
  ledge.scale(1.65, 0.52, 0.86)
  for (let i = 0; i < 5; i++) {
    ledges.add(ledge, i % 2 === 0 ? '#c6b79a' : '#a99c84', fallX, 2.1 + i * 1.45, fallZ - 0.5 - i * 0.14)
    const shelf = new BoxGeometry(2.8 - i * 0.12, 0.16, 0.5)
    ledges.add(shelf, i % 2 ? '#d9c8a6' : '#b9aa8e', fallX, 2.35 + i * 1.45, fallZ - 0.15 - i * 0.14)
  }
  ledges.flush(root, undefined, 'mountain', false)

  // v154: a continuous translucent sheet turns the visible east cascade from
  // stacked ledges into readable falling water. The ledges remain behind it
  // as natural rock steps; the sheet, highlight and foam are all real meshes.
  const fallSteps = 18
  const fallPositions: number[] = []
  const fallUvs: number[] = []
  const fallIndices: number[] = []
  for (let i = 0; i <= fallSteps; i++) {
    const t = i / fallSteps
    const y = 8.5 - t * 7.1
    const z = fallZ + 0.72 + t * 1.06
    const width = 2.85 + t * 1.05
    const sway = Math.sin(t * Math.PI * 2.2) * 0.14
    fallPositions.push(fallX + sway - width / 2, y, z)
    fallPositions.push(fallX + sway + width / 2, y, z + 0.02)
    fallUvs.push(0, t, 1, t)
    if (i > 0) {
      const a = (i - 1) * 2
      fallIndices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
  }
  const fallGeometry = new BufferGeometry()
  fallGeometry.setAttribute('position', new Float32BufferAttribute(fallPositions, 3))
  fallGeometry.setAttribute('uv', new Float32BufferAttribute(fallUvs, 2))
  fallGeometry.setIndex(fallIndices)
  fallGeometry.computeVertexNormals()
  const sheetMat = material('#7de3f5', 0.12)
  sheetMat.side = DoubleSide
  sheetMat.transparent = true
  sheetMat.opacity = 0.42
  const waterSheet = new Mesh(fallGeometry, sheetMat)
  waterSheet.userData.type = 'waterfall'
  waterSheet.renderOrder = 1
  root.add(waterSheet)
  const highlightMat = material('#eafcff', 0.1)
  highlightMat.side = DoubleSide
  highlightMat.transparent = true
  highlightMat.opacity = 0.32
  const highlight = new Mesh(fallGeometry.clone(), highlightMat)
  highlight.scale.x = 0.3
  highlight.position.x = fallX - 0.83
  highlight.userData.type = 'waterfall-foam'
  highlight.renderOrder = 2
  root.add(highlight)
  const rightHighlight = new Mesh(fallGeometry.clone(), highlightMat)
  rightHighlight.scale.x = 0.18
  rightHighlight.position.x = fallX + 1.02
  rightHighlight.userData.type = 'waterfall-foam'
  rightHighlight.renderOrder = 2
  root.add(rightHighlight)
  const cascadeRock = new BatchBuilder()
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const rock = new DodecahedronGeometry(0.42 + (i % 3) * 0.12, 0)
      rock.scale(0.85, 1.25, 0.72)
      cascadeRock.add(rock, i % 2 ? '#7f876c' : '#9d9a7e',
        fallX + side * (1.75 + (i % 2) * 0.18), 1.4 + i * 1.3, fallZ - 0.85 + (i % 2) * 0.2)
    }
  }
  cascadeRock.flush(root, undefined, 'waterfall-rock', false)

  const falls = new BatchBuilder()
  for (let i = 0; i < 12; i++) {
    const t = i / 11
    const width = 2.15 + Math.sin(t * Math.PI) * 0.5
    falls.add(new BoxGeometry(width + 0.65, 0.62, 0.2), i % 3 === 0 ? '#67d8f0' : i % 3 === 1 ? '#b6f2ff' : '#3fc3e4', fallX, 8.2 - t * 6.7, fallZ + 0.48 + t * 0.42, 0.1)
    falls.add(new BoxGeometry(width * 0.72, 0.54, 0.1), '#effdff', fallX + 0.2, 8.2 - t * 6.7, fallZ + 0.62 + t * 0.42, 0.1)
    if (i % 2 === 0) {
      falls.add(new BoxGeometry(width * 0.32, 0.28, 0.08), '#ffffff', fallX + (i % 4 === 0 ? 0.55 : -0.5), 8.0 - t * 6.7, fallZ + 0.72 + t * 0.42, 0.1)
    }
  }
  const waterfallPool = new CylinderGeometry(2.7, 2.95, 0.12, 32)
  waterfallPool.scale(1.22, 1, 0.82)
  falls.add(waterfallPool, '#73e3f0', fallX - 0.7, 0.96, fallZ + 1.9, 0.16)
  const waterfallFoam = new TorusGeometry(2.4, 0.09, 8, 32)
  waterfallFoam.rotateX(Math.PI / 2)
  waterfallFoam.scale(1.22, 1, 0.82)
  falls.add(waterfallFoam, '#f4ffff', fallX - 0.7, 1.04, fallZ + 1.9, 0.12)
  for (let i = 0; i < 5; i++) {
    const poolFoam = new TorusGeometry(0.55 + i * 0.32, 0.035, 6, 24)
    poolFoam.rotateX(Math.PI / 2)
    poolFoam.scale(1.22, 1, 0.82)
    falls.add(poolFoam, i % 2 ? '#ffffff' : '#dff4f7',
      fallX - 0.7, 1.06 + i * 0.006, fallZ + 1.9)
  }
  for (let i = 0; i < 8; i++) {
    const t = i / 7
    const fromX = fallX - 0.7 + (14.4 - (fallX - 0.7)) * t
    const fromZ = fallZ + 1.9 + (-6.8 - (fallZ + 1.9)) * t
    const angle = Math.atan2(-1.5, 2.1)
    orientedBox(falls, 1.6, 0.09, 0.7, angle, i % 2 ? '#5bd9e9' : '#79e2ee', fromX, 0.93, fromZ, 0.16)
    if (i % 2 === 0) {
      orientedBox(falls, 0.1, 0.04, 0.5, angle, '#f4ffff', fromX, 1.0, fromZ, 0.12)
    }
  }
  for (const [mx, my, mz] of [
    [fallX, 1.26, fallZ + 1.1],
    [fallX - 1.0, 1.18, fallZ + 1.5],
    [fallX + 1.0, 1.2, fallZ + 1.4],
  ] as const) {
    const mist = new SphereGeometry(0.82, 10, 8)
    mist.scale(1.25, 0.38, 0.85)
    falls.add(mist, '#eafbff', mx, my, mz, 0.12)
  }
  falls.flush(root, undefined, 'waterfall', false)

  // Four dense blossom groves and their understory give the midground the
  // layered pink/white canopy hierarchy of the reference illustration.
  const ecology = new BatchBuilder()
  for (const [cx, cz, seed] of [
    [-15.5, 2.8, 405], [-4.6, -5.6, 420], [4.6, -5.6, 435], [15.4, 2.8, 450],
  ] as const) {
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2 + seed * 0.01
      const x = clampX(cx + Math.cos(angle) * 1.3)
      const z = clampZ(cz + Math.sin(angle) * 1.05)
      if (!clearOfPlot(x, z, 2.2)) continue
      // These seeds always select the pink blossom tree palette.
      batchTree(ecology, x, z, 0.72 + ((i * 3) % 5) / 14, seed + i * 15)
      addShrub(ecology, clampX(x + 0.42), clampZ(z + 0.3), 0.52, seed + i)
    }
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2
      const fx = clampX(cx + Math.cos(angle) * 1.62)
      const fz = clampZ(cz + Math.sin(angle) * 1.24)
      if (!clearOfPlot(fx, fz, 1.8)) continue
      ecology.add(new SphereGeometry(0.11, 6, 5), i % 3 === 0 ? '#ff8fa3' : i % 3 === 1 ? '#fff7e6' : '#ffd166', fx, 0.96, fz)
    }
  }

  // Conifer bands sit behind the groves, on the outer slopes and clear of the
  // keep and subject plots.
  for (let i = 0; i < 16; i++) {
    const x = clampX(-17.0 + i * 2.27)
    const z = clampZ(-8.8 + ((i * 5) % 3) * 0.34)
    if (Math.abs(x) < 7.4 || !clearOfPlot(x, z, 2.1)) continue
    const scale = 0.74 + ((i * 3) % 5) / 12
    for (let layer = 0; layer < 3; layer++) {
      const cone = new ConeGeometry((0.5 - layer * 0.09) * scale, 0.74 * scale, 7)
      ecology.add(cone, layer === 2 ? '#6bb277' : i % 2 ? '#3f7759' : '#4f8c65', x, (0.8 + layer * 0.38) * scale, z)
    }
  }

  // Low shrubs, rocks and flower beds fill the gaps between canopy and path.
  for (const [bx, bz, seed] of [
    [-16.4, -1.0, 511], [-7.2, -2.4, 512], [7.2, -2.6, 513],
    [16.4, -1.2, 514], [-11.5, -8.8, 515], [11.5, -8.8, 516],
  ] as const) {
    for (let i = 0; i < 4; i++) {
      const sx = clampX(bx + ((i * 7) % 5 - 2) * 0.38)
      const sz = clampZ(bz + ((i * 3) % 5 - 2) * 0.32)
      if (!clearOfPlot(sx, sz, 1.8)) continue
      addShrub(ecology, sx, sz, 0.46 + ((i * 3) % 4) / 14, seed + i)
    }
  }
  for (let i = 0; i < 22; i++) {
    const x = clampX(Math.cos(i * 2.399) * 16.6)
    const z = clampZ(-1.6 + Math.sin(i * 2.399) * 5.4)
    if (!clearOfPlot(x, z, 1.7)) continue
    const stone = new DodecahedronGeometry(0.2 + ((i * 3) % 5) * 0.035, 0)
    stone.scale(1.4, 0.6, 1)
    ecology.add(stone, i % 2 ? '#c8b99b' : '#ded0ae', x, 0.93, z)
  }
  for (const [bx, bz] of [
    [-15.4, 1.1], [-5.2, -3.9], [5.2, -3.9], [15.2, 1.2], [-11.2, -8.7], [11.2, -8.7],
  ] as const) {
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2
      const fx = clampX(bx + Math.cos(angle) * 0.62)
      const fz = clampZ(bz + Math.sin(angle) * 0.5)
      if (!clearOfPlot(fx, fz, 1.7)) continue
      ecology.add(new SphereGeometry(0.1, 6, 5), i % 3 === 0 ? '#ff8fa3' : i % 3 === 1 ? '#ffffff' : '#ffd166', fx, 0.95, fz)
    }
  }



  // Static butterflies keep the winged life visible in the same band where
  // deer and rabbits graze; the original animated butterflies remain intact.
  for (const [bx, bz] of [
    [-10.4, -2.0], [-4.8, -3.2], [5.0, -3.2], [10.8, -2.2],
  ] as const) {
    for (const side of [-1, 1]) {
      const wing = new SphereGeometry(0.15, 6, 4)
      wing.scale(1.45, 0.55, 0.38)
      wing.rotateY(side * 0.45)
      ecology.add(wing, side < 0 ? '#ffd166' : '#f2a6bd', bx + side * 0.15, 1.72, bz)
    }
  }
  ecology.flush(root, undefined, 'tree', false)

  for (const [kind, x, z, scale] of [
    ['deer', -12.2, -7.0, 1.05],
    ['deer', 12.8, -7.0, 1.1],
    ['rabbit', -15.2, -1.0, 1.0],
    ['rabbit', -6.6, -4.6, 0.9],
    ['rabbit', 6.8, -4.6, 0.9],
    ['rabbit', 14.2, -1.0, 1.0],
  ] as const) {
    if (!clearOfPlot(x, z, 1.6)) continue
    addAnimal(root, kind, clampX(x), clampZ(z), scale)
  }
}

/**
 * Continuous low-poly ridge wall. A single jagged top line with a front
 * slope and a flat base reads as one mountain chain; isolated cones read as
 * separate toy trees and were the main background defect in v32.
 */
function ridgeBandGeometry(width: number, height: number, seed: number, depth: number): BufferGeometry {
  const steps = 32
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const crest: number[] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const x = (t - 0.5) * width
    const undulation =
      Math.sin(t * Math.PI * 5 + seed) * 0.13 +
      Math.sin(t * Math.PI * 11 + seed * 1.7) * 0.06 +
      Math.cos(t * Math.PI * 3 + seed * 0.6) * 0.1
    const edge = Math.min(1, Math.min(t, 1 - t) * 7)
    const peak = Math.max(0.22, Math.min(1, 0.66 + undulation)) * (0.42 + 0.58 * edge)
    const y = height * peak
    positions.push(x, y, -depth * 0.45)
    positions.push(x, y * 0.46, depth * 0.12)
    positions.push(x, 0, depth * 0.42)
    uvs.push(t, 1, t, 0.55, t, 0)
    crest.push(y)
    if (i > 0) {
      const a = (i - 1) * 3
      const b = i * 3
      indices.push(a, a + 1, b + 1, a, b + 1, b)
      indices.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1)
    }
  }
  // Close both cut ends with a low tapered triangle instead of leaving an
  // open cardboard edge at the ends of the chain.
  const left = 0
  const right = steps * 3
  indices.push(left, left + 2, left + 1)
  indices.push(right, right + 1, right + 2)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  geometry.userData.crest = crest
  return geometry
}

function ridgeCapMaterial(color: string, opacity = 1): MeshBasicMaterial {
  // Ridge slopes face in several directions; unlit material keeps every face
  // at the chosen palette value, so AO/normals cannot create black facets.
  const ridgeMaterial = new MeshBasicMaterial({ color, side: DoubleSide, toneMapped: false })
  if (opacity < 1) {
    ridgeMaterial.transparent = true
    ridgeMaterial.opacity = opacity
  }
  return ridgeMaterial
}

function addV63Landscape(root: Group, spread: number): void {
  const density = new BatchBuilder()
  const maxX = Math.min(spread - 2.2, 17.2)
  const maxZ = Math.min(spread - 2.2, 10.8)
  const clamp = (v: number, limit: number): number => Math.max(-limit, Math.min(limit, v))
  const blossom = new SphereGeometry(0.2, 6, 5)
  const conifer = new ConeGeometry(0.52, 1.05, 7)
  const rock = new DodecahedronGeometry(0.28, 0)
  const flower = new SphereGeometry(0.12, 6, 5)

  // Three pinwheel-shaped groves add visible blossoms and conifers without
  // entering the plaza, the plot entrances or the foreground water.
  for (const [cx, cz, seed] of [
    [-15.8, 2.6, 201], [-11.4, 11.0, 202], [15.8, 2.4, 203],
    [11.0, 11.2, 204], [-19.0, -3.2, 205], [19.0, -2.6, 206],
  ] as const) {
    const gx = clamp(cx, maxX)
    const gz = clamp(cz, maxZ)
    batchTree(density, gx, gz, 1.05, seed)
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2 + seed
      const tx = clamp(gx + Math.cos(angle) * 1.15, maxX)
      const tz = clamp(gz + Math.sin(angle) * 0.95, maxZ)
      batchTree(density, tx, tz, 0.82, seed + i)
      addShrub(density, clamp(tx + 0.3, maxX), clamp(tz + 0.25, maxZ), 0.55, seed + i)
      density.add(blossom, i % 2 === 0 ? '#f3a6c4' : '#ffd166', clamp(tx + 0.5, maxX), 1.75, tz)
    }
  }
  for (const [cx, cz, seed] of [
    [-20.4, 1.8, 211], [-17.8, 7.8, 212], [18.2, 7.6, 213], [20.2, 1.6, 214],
  ] as const) {
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + seed
      const tx = clamp(cx + Math.cos(angle) * 0.75, maxX)
      const tz = clamp(cz + Math.sin(angle) * 0.65, maxZ)
      density.add(conifer, i % 2 === 0 ? '#4f8c65' : '#3f7759', tx, 1.55, tz)
      density.add(rock, i % 2 === 0 ? '#b5a78c' : '#d2c1a0', clamp(tx + 0.4, maxX), 1.0, clamp(tz + 0.3, maxZ))
    }
  }
  for (const [bx, bz] of [
    [-13.6, 6.8], [-6.8, 10.8], [6.8, 10.8], [13.6, 6.8],
    [-4.2, 2.2], [4.2, 2.2],
  ] as const) {
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2
      density.add(flower, i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? '#ff8fa3' : '#f6f1ff', clamp(bx + Math.cos(angle) * 0.68, maxX), 1.18, clamp(bz + Math.sin(angle) * 0.55, maxZ))
    }
  }
  density.flush(root, undefined, 'tree', false)

  // v96: a stepped coastal shelf widens the visible blue shoreline so the
  // town reads as a floating island rather than a landlocked valley.
  const shore = new BatchBuilder()
  for (let i = 0; i < 48; i++) {
    const angle = (i / 48) * Math.PI * 2
    const radius = spread - 1.8 + (i % 3) * 0.16
    const stone = new DodecahedronGeometry(0.54 + (i % 4) * 0.09, 0)
    stone.scale(1.5, 0.42, 0.8)
    shore.add(stone, i % 2 === 0 ? '#d9c9a4' : '#c8b890',
      Math.cos(angle) * radius, 0.38, Math.sin(angle) * radius * 0.94)
    if (i % 2 === 0) {
      const foam = new SphereGeometry(0.22 + (i % 3) * 0.06, 8, 6)
      shore.add(foam, i % 4 === 0 ? '#d9faff' : '#a9eef7',
        Math.cos(angle) * (spread + 0.6), 0.16, Math.sin(angle) * (spread + 0.6) * 0.94)
    }
  }
  shore.flush(root, undefined, 'island-rock', false)

  // A short stone bridge reads on the right-rear cascade run-out.
  const bridgeX = 14.4
  const bridgeZ = 1.8
  const bridge = new BatchBuilder()
  const deck = new BoxGeometry(1.1, 0.14, 2.6)
  deck.rotateY(-0.1)
  bridge.add(deck, '#e6d5ae', bridgeX, 1.18, bridgeZ)
  const arch = new TorusGeometry(0.85, 0.12, 8, 22, Math.PI)
  arch.rotateX(Math.PI)
  arch.rotateY(Math.PI / 2 - 0.1)
  bridge.add(arch, '#c2ad84', bridgeX, 1.04, bridgeZ)
  for (const side of [-1, 1]) {
    const rail = new BoxGeometry(0.1, 0.1, 2.2)
    rail.rotateY(-0.1)
    bridge.add(rail, '#c2ad84', bridgeX + side * 0.5, 1.54, bridgeZ)
    for (const dz of [-0.8, 0, 0.8]) {
      bridge.add(new BoxGeometry(0.08, 0.34, 0.08), '#c2ad84', bridgeX + side * 0.5, 1.32, bridgeZ + dz)
    }
  }
  bridge.flush(root, undefined, 'bridge', false)

  // Outward rocks emphasise the island rim without changing its radius.
  const rim = new BatchBuilder()
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2
    const radius = (spread - 1.4) * (0.92 + ((i * 3) % 5) / 50)
    const stoneGeo = new DodecahedronGeometry(0.36, 0)
    stoneGeo.scale(1.4, 0.55, 1)
    rim.add(stoneGeo, i % 2 === 0 ? '#9b9a84' : '#aaa68d', Math.cos(angle) * radius, 0.9, Math.sin(angle) * radius * 0.9)
  }
  rim.flush(root, undefined, 'island-rock', false)
}

function buildLandscape(root: Group, towerCount: number): void {
  const spread = Math.max(17, Math.min(24, towerCount * 1.1 + 13))
  addV63Landscape(root, spread)


  addV83Ecology(root, spread)
  // v92: foreground trees near the plaza are kept outside the buildable plot
  // radius so the extra ecology adds depth without covering the buildings.
  const foregroundGrove = new BatchBuilder()
  for (const [x, z, trunk, crown] of [
    [-16.2, 4.2, '#7a5a34', '#6fa85f'],
    [-15.1, 7.6, '#825f36', '#87b96b'],
    [15.8, 4.6, '#795733', '#659f58'],
    [16.6, 8.0, '#7c5c35', '#78ad61'],
    [-6.8, 9.4, '#6f5130', '#7eb76a'],
    [6.4, 9.5, '#725432', '#8cc173'],
  ] as const) {
    foregroundGrove.add(new CylinderGeometry(0.16, 0.22, 1.6, 8), trunk, x, 1.7, z)
    const canopy = new DodecahedronGeometry(0.95, 0)
    canopy.scale(1.1, 1.35, 1.1)
    foregroundGrove.add(canopy, crown, x, 3.0, z)
    const smaller = new DodecahedronGeometry(0.62, 0)
    smaller.scale(1, 1.15, 1)
    foregroundGrove.add(smaller, crown, x + 0.5, 3.55, z + 0.25)
  }
  foregroundGrove.flush(root, undefined, 'tree', false)

  // v101: small blossom trees and flower beds fill the gaps between the
  // landmark plots. They live in the cached landscape template, so extra
  // density does not rebuild on every mount.
  const meadow = new BatchBuilder()
  for (const [x, z, crown] of [
    [-15.8, 2.6, '#f3a9c2'], [-14.6, 5.4, '#f7c0d1'],
    [-11.2, 8.4, '#ef9cb8'], [-5.2, -8.6, '#f4b4cc'],
    [5.4, -8.6, '#f1a8c4'], [11.4, 8.4, '#f5b9cf'],
    [14.6, 5.6, '#ef9fbb'], [15.8, 2.8, '#f6c3d5'],
  ] as const) {
    meadow.add(new CylinderGeometry(0.11, 0.16, 1.2, 8), '#7a5a34', x, 1.6, z)
    const blossom = new DodecahedronGeometry(0.72, 0)
    blossom.scale(1.05, 1.2, 1.05)
    meadow.add(blossom, crown, x, 2.45, z)
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2
      const flower = new SphereGeometry(0.13, 6, 5)
      meadow.add(flower, i % 2 ? '#ffd166' : '#fff1c9',
        x + Math.cos(angle) * 1.05, 1.04, z + Math.sin(angle) * 0.85)
    }
  }
  meadow.flush(root, undefined, 'tree', false)

  // v173: dense foreground garden bands make the island read as a lived-in
  // kingdom rather than a green tabletop. Every part is batched; tree and
  // flower clusters sit in the open lawn between plots, plaza and shoreline.
  const garden = new BatchBuilder()
  const gardenBeds: Array<[number, number, number, number]> = [
    [-10.6, 6.4, 1.1, 741], [-7.4, 8.1, 1.0, 748],
    [-3.4, 9.2, 0.9, 755], [3.6, 9.0, 0.95, 762],
    [7.4, 8.0, 1.05, 769], [10.8, 6.2, 1.1, 776],
    [-15.2, 6.8, 1.15, 783], [15.2, 6.6, 1.15, 790],
    [-12.4, 9.8, 1.0, 797], [12.4, 9.6, 1.0, 804],
    [-5.6, 4.6, 0.85, 811], [5.8, 4.4, 0.85, 818],
  ]
  for (const [cx, cz, scale, seed] of gardenBeds) {
    const bed = new CylinderGeometry(0.72 * scale, 0.82 * scale, 0.08, 18)
    garden.add(bed, '#79b963', cx, 0.95, cz)
    const rim = new TorusGeometry(0.72 * scale, 0.045, 6, 18)
    rim.rotateX(Math.PI / 2)
    garden.add(rim, '#d8c59c', cx, 1.0, cz)
    for (let i = 0; i < 11; i++) {
      const angle = (i / 11) * Math.PI * 2 + seed * 0.01
      const color = i % 4 === 0 ? '#fff1c9' : i % 4 === 1 ? '#ffd166' : i % 4 === 2 ? '#ff8fa3' : '#f3a6c4'
      garden.add(new SphereGeometry(0.11 * scale, 6, 5), color,
        cx + Math.cos(angle) * 0.55 * scale, 1.08, cz + Math.sin(angle) * 0.42 * scale)
    }
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + 0.4
      const stone = new DodecahedronGeometry(0.13 * scale, 0)
      stone.scale(1.35, 0.55, 0.9)
      garden.add(stone, i % 2 ? '#c8b99b' : '#e1d3ae',
        cx + Math.cos(angle) * 0.88 * scale, 1.0, cz + Math.sin(angle) * 0.67 * scale)
    }
  }
  for (const [x, z, scale, seed] of [
    [-12.6, 8.6, 1.45, 921], [-9.6, 10.2, 1.25, 928],
    [12.6, 8.4, 1.45, 935], [9.6, 10.0, 1.25, 942],
    [-16.6, 4.4, 1.35, 949], [16.6, 4.2, 1.35, 956],
    [-7.2, 11.0, 1.15, 963], [7.2, 10.8, 1.15, 970],
  ] as const) {
    batchTree(garden, x, z, scale, seed)
    addShrub(garden, x + 0.7, z - 0.35, 0.58, seed + 3)
    addShrub(garden, x - 0.65, z + 0.28, 0.5, seed + 7)
  }
  garden.flush(root, undefined, 'garden', false)

  meadow.flush(root, undefined, 'tree', false)

  const waterTexture = PATTERN_TEXTURES.water.clone()
  waterTexture.repeat.set(8, 8)
  waterTexture.needsUpdate = true
  const sea = addMesh(root, new CylinderGeometry(spread, spread + 2, 1.4, 64), '#2aa9d0', 'water', 0, -1.3, 0)
  ;(sea.material as MeshStandardMaterial).map = waterTexture
  ;(sea.material as MeshStandardMaterial).roughness = 0.38
  const groundTexture = GRASS_TEXTURE.clone()
  groundTexture.repeat.set(18, 18)
  groundTexture.needsUpdate = true
  const ground = addMesh(
    root,
    new CylinderGeometry(spread - 1.9, spread - 1.9, 1.2, 64),
    '#77bd5a',
    'ground',
    0,
    -0.55,
    0,
  )
  ;(ground.material as MeshStandardMaterial).map = groundTexture
  ;(ground.material as MeshStandardMaterial).roughness = 0.95

  // Layered hills and a tall central ridge echo the illustrated world.
  // The town sits on a shallow bowl: a raised castle mound at the back
  // lifts the central keep above the subject plots, while the front lawn
  // stays level so every building meets the ground it stands on.
  const moundTexture = GRASS_TEXTURE.clone()
  moundTexture.repeat.set(6, 6)
  moundTexture.needsUpdate = true
  const mound = addMesh(
    root,
    new CylinderGeometry(7.4, 10.6, 2.4, 56),
    '#8fd76a',
    'terrace',
    0,
    0.55,
    -10.2,
  )
  ;(mound.material as MeshStandardMaterial).map = moundTexture
  mound.scale.set(1.25, 1, 0.82)
  mound.receiveShadow = true
  const moundTop = addMesh(
    root,
    new CylinderGeometry(7.4, 7.5, 0.12, 56),
    '#a9e27c',
    'terrace',
    0,
    1.8,
    -10.2,
  )
  ;(moundTop.material as MeshStandardMaterial).map = moundTexture
  moundTop.scale.set(1.25, 1, 0.82)
  moundTop.receiveShadow = true
  const moundCliff = addMesh(
    root,
    new CylinderGeometry(9.2, 10.7, 1.5, 48),
    '#b3a78c',
    'cliff',
    0,
    -0.1,
    -10.2,
  )
  moundCliff.scale.set(1.25, 1, 0.82)

  const mountainBatch = new BatchBuilder()
  // Three overlapping bands form one continuous chain instead of a row of
  // individual cones. Their top lines are seeded but meet in the same ridge.
  const ridgeBands: Array<{ geometry: BufferGeometry; color: string; z: number }> = []
  for (const [index, color, rock, height, z] of [
    [1, '#8fae9c', '#b7b4a8', 11.8, -18.6],
    [4, '#94ae9a', '#aaa99c', 9.2, -15.9],
    [7, '#a5c0a3', '#c1b8aa', 7.0, -13.8],
  ] as const) {
    const band = ridgeBandGeometry(44, height, index, 5.2)
    ridgeBands.push({ geometry: band, color, z })
    mountainBatch.add(band, color, 0, -0.35, z)
    // Exposed rock strata sit on the lower slope, not as isolated triangles.
    for (let i = 0; i < 9; i++) {
      const x = -22 + i * 5.5 + (i % 2) * 0.8
      mountainBatch.add(
        scaledRock(1.15 + (i % 3) * 0.3, 1.35, 0.32, 0.65),
        rock,
        x,
        0.72 + (i % 3) * 0.22,
        z + 1.5,
      )
    }
  }
  mountainBatch.flush(root, undefined, 'mountain', false).forEach((mesh) => {
    const ridgeMaterial = mesh.material as MeshStandardMaterial
    const ridgeColor = `#${ridgeMaterial.color.getHexString()}`
    mesh.material = ridgeCapMaterial(ridgeColor)
    ridgeMaterial.dispose()
  })

  // A slightly lighter secondary slope keeps facet variation readable now
  // that the ridge itself uses unlit material.
  for (const [index, band] of ridgeBands.entries()) {
    const softFace = new BufferGeometry()
    const source = band.geometry.getAttribute('position')
    const positions: number[] = []
    const indices: number[] = []
    for (let i = 0; i <= 32; i++) {
      const x = source.getX(i * 3) * 0.98
      const y = source.getY(i * 3)
      positions.push(x, y * 0.98, -2.28)
      positions.push(x, y * 0.48, 0.18)
      if (i > 0) {
        const a = (i - 1) * 2
        const b = i * 2
        indices.push(a, a + 1, b + 1, a, b + 1, b)
      }
    }
    softFace.setAttribute('position', new Float32BufferAttribute(positions, 3))
    softFace.setIndex(indices)
    softFace.computeVertexNormals()
    const softMesh = new Mesh(
      softFace,
      ridgeCapMaterial(index === 0 ? '#a8c0ad' : index === 1 ? '#a3bca2' : '#b0c9a8'),
    )
    softMesh.position.set(0, -0.35, band.z)
    softMesh.userData.type = 'mountain'
    root.add(softMesh)
  }

  // Cool distant peaks sit behind the main ridge, as in the reference art.
  const distantBand = ridgeBandGeometry(48, 11.8, 13, 4.2)
  const distantRidge = new Mesh(distantBand, ridgeCapMaterial('#aec9cf', 0.92))
  distantRidge.position.set(0, -0.35, -21.4)
  distantRidge.userData.type = 'distant-mountain'
  root.add(distantRidge)

  // v167: a dense rear tree line fills the flat gap between the pale ridge
  // and the town. Trees stay behind the subject plots and outside the keep
  // mound, so the skyline gains layered canopies without covering labels.
  const ridgeForest = new BatchBuilder()
  for (let i = 0; i < 48; i++) {
    const t = i / 47
    const x = -22 + t * 44
    if (Math.abs(x) < 7.4) continue
    const z = -15.4 + Math.sin(i * 1.73) * 1.35
    const scale = 1.32 + ((i * 7) % 5) / 7
    batchTree(ridgeForest, x, z, scale, 900 + i * 11)
    if (i % 3 === 0) {
      const blossom = new DodecahedronGeometry(0.44 * scale, 0)
      blossom.scale(1.1, 0.9, 1.1)
      ridgeForest.add(blossom, i % 2 ? '#f3a6c4' : '#fff1c9', x + 0.52 * scale, 1.62 * scale, z + 0.18 * scale)
    }
  }
  ridgeForest.flush(root, undefined, 'tree', false)

  // Two short falls drop from the rear ridge foot into a small brook that
  // feeds the river. They stay behind the keep and below the tree line.
  for (const x of [-13.4, 12.6]) {
    const fall = addMesh(
      root,
      new BoxGeometry(0.5, 1.9, 0.12),
      '#eafbff',
      'waterfall',
      x,
      1.75,
      -12.6,
    )
    fall.rotation.x = -0.42
    fall.castShadow = false
    const mist = addMesh(root, new SphereGeometry(0.55, 10, 8), '#e4f7fb', 'waterfall-mist', x, 0.95, -11.9)
    mist.scale.y = 0.4
    mist.castShadow = false
  }

  // A visible blue stream curves behind the plaza and joins the east river,
  // giving the town a foreground/midground water layer like the reference.
  const streamCurve = new CatmullRomCurve3([
    new Vector3(-14.8, 0.98, -5.6),
    new Vector3(-12.4, 0.98, -2.2),
    new Vector3(-9.2, 0.98, 0.8),
    new Vector3(-6.0, 0.98, 5.8),
    new Vector3(-3.6, 0.98, 8.0),
    new Vector3(-0.4, 0.98, 8.6),
    new Vector3(3.0, 0.98, 8.4),
    new Vector3(6.4, 0.98, 7.4),
    new Vector3(10.2, 0.98, 4.6),
    new Vector3(13.8, 0.9, -11.5),
  ])
  const streamPoints = streamCurve.getPoints(48)
  const streamRibbon = (halfWidth: number, y: number): BufferGeometry => {
    const positions: number[] = []
    const indices: number[] = []
    streamPoints.forEach((pt, i) => {
      const prev = streamPoints[Math.max(0, i - 1)]
      const next = streamPoints[Math.min(streamPoints.length - 1, i + 1)]
      const dx = next.x - prev.x
      const dz = next.z - prev.z
      const len = Math.hypot(dx, dz) || 1
      const nx = -dz / len
      const nz = dx / len
      positions.push(pt.x + nx * halfWidth, y, pt.z + nz * halfWidth)
      positions.push(pt.x - nx * halfWidth, y, pt.z - nz * halfWidth)
      if (i > 0) {
        const a = (i - 1) * 2
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      }
    })
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  // A visible waterfall on the east ridge feeds the midground stream. Its
  // wider sheet and foamed run-out connect the rear ridge to the blue water.
  addFallingWater(root, 11.8, 8.6, 1.4, -9.6)
  addFallingWater(root, -13.2, 7.6, 1.3, -10.2)
  const outflow = new BatchBuilder()
  for (let i = 0; i < 8; i++) {
    const t = i / 7
    const foam = new BoxGeometry(1.25 + t * 0.5, 0.06, 0.34)
    foam.rotateY(-0.35)
    outflow.add(foam, i % 2 ? '#dff4f7' : '#eafbff', 11.8 - t * 0.8, 1.0 + t * 0.06, -8.8 + t * 0.95)
  }
  outflow.flush(root, undefined, 'water', false)

  const riverCurve = new CatmullRomCurve3([
    new Vector3(13.8, 0.9, -11.5),
    new Vector3(15.0, 0.9, -6.4),
    new Vector3(14.4, 0.9, 0.2),
    new Vector3(15.0, 0.9, 6.2),
    new Vector3(13.4, 0.9, 10.6),
    new Vector3(10.2, 0.9, 12.6),
  ])
  const streamBankMat = material('#c2ad84', 0.9)
  streamBankMat.side = DoubleSide
  // v43: irregular pale stones make both banks legible at panorama distance;
  // reeds, lily pads and flowers keep the water from reading as a flat strip.
  const waterLife = new BatchBuilder()
  const bankSamples = streamCurve.getSpacedPoints(30)
  bankSamples.forEach((pt, i) => {
    const prev = bankSamples[Math.max(0, i - 1)]
    const next = bankSamples[Math.min(bankSamples.length - 1, i + 1)]
    const dx = next.x - prev.x
    const dz = next.z - prev.z
    const len = Math.hypot(dx, dz) || 1
    const nx = -dz / len
    const nz = dx / len
    for (const side of [-1, 1]) {
      const rock = new DodecahedronGeometry(0.26 + ((i * 3) % 4) * 0.05, 0)
      rock.scale(1.5, 0.55, 0.9)
      waterLife.add(rock, i % 3 === 0 ? '#cdbb9a' : '#e4d3b1', pt.x + nx * side * 1.1, 1.02, pt.z + nz * side * 1.1)
      if (i % 3 === 1) {
        for (let j = 0; j < 3; j++) {
          const blade = new ConeGeometry(0.045, 0.55 + j * 0.12, 5)
          blade.rotateZ(side * (0.12 + j * 0.1))
          waterLife.add(
            blade,
            j === 1 ? '#7fa663' : '#5f9361',
            pt.x + nx * side * 0.95 + dx / len * (j - 1) * 0.16,
            1.18,
            pt.z + nz * side * 0.95 + dz / len * (j - 1) * 0.16,
          )
        }
      }
      if (i % 4 === 2) {
        const pad = new CylinderGeometry(0.24, 0.24, 0.055, 10)
        waterLife.add(pad, '#6ca865', pt.x + nx * side * 0.38, 0.99, pt.z + nz * side * 0.38)
        waterLife.add(new SphereGeometry(0.1, 8, 6), i % 8 === 2 ? '#fff4d2' : '#f3a6c4', pt.x + nx * side * 0.38, 1.08, pt.z + nz * side * 0.38)
      }
    }
  })
  const riverSamples = riverCurve.getSpacedPoints(24)
  riverSamples.forEach((pt, i) => {
    const prev = riverSamples[Math.max(0, i - 1)]
    const next = riverSamples[Math.min(riverSamples.length - 1, i + 1)]
    const dx = next.x - prev.x
    const dz = next.z - prev.z
    const len = Math.hypot(dx, dz) || 1
    const nx = -dz / len
    const nz = dx / len
    for (const side of [-1, 1]) {
      const rock = new DodecahedronGeometry(0.28 + ((i * 5) % 4) * 0.06, 0)
      rock.scale(1.4, 0.5, 0.85)
      waterLife.add(rock, i % 2 === 0 ? '#c5b593' : '#e1d0ae', pt.x + nx * side * 1.42, 1.0, pt.z + nz * side * 1.42)
      if (i % 3 === 0) {
        const reed = new ConeGeometry(0.06, 0.7, 5)
        reed.rotateZ(side * 0.14)
        waterLife.add(reed, '#5f9361', pt.x + nx * side * 1.2, 1.24, pt.z + nz * side * 1.2)
      }
      if (i % 5 === 2) {
        waterLife.add(new CylinderGeometry(0.22, 0.22, 0.05, 10), '#74b06a', pt.x + nx * side * 0.5, 0.97, pt.z + nz * side * 0.5)
      }
    }
  })
  waterLife.flush(root, undefined, 'water-life', false)

  const streamBankMesh = new Mesh(streamRibbon(1.15, 0.93), streamBankMat)
  streamBankMesh.userData.type = 'stream-bank'
  root.add(streamBankMesh)
  const streamMat = material('#49bcd8', 0.22)
  streamMat.side = DoubleSide
  const streamMesh = new Mesh(streamRibbon(0.82, 0.96), streamMat)
  streamMesh.userData.type = 'stream'
  root.add(streamMesh)

  // The water is a flat ribbon laid on the lawn (a tube would read as a
  // raised pipe), with sandy banks along both edges.
  const riverShape = riverCurve.getPoints(72)
  const ribbon = (halfWidth: number, y: number): BufferGeometry => {
    const positions: number[] = []
    const indices: number[] = []
    riverShape.forEach((pt, i) => {
      const prev = riverShape[Math.max(0, i - 1)]
      const next = riverShape[Math.min(riverShape.length - 1, i + 1)]
      const dx = next.x - prev.x
      const dz = next.z - prev.z
      const len = Math.hypot(dx, dz) || 1
      const nx = -dz / len
      const nz = dx / len
      positions.push(pt.x + nx * halfWidth, y, pt.z + nz * halfWidth)
      positions.push(pt.x - nx * halfWidth, y, pt.z - nz * halfWidth)
      if (i > 0) {
        const a = (i - 1) * 2
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      }
    })
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  const bankGeometry = ribbon(1.55, 0.9)
  const riverBankMat = material('#c2ad84', 0.9)
  riverBankMat.side = DoubleSide
  const bankMesh = new Mesh(bankGeometry, riverBankMat)
  bankMesh.userData.type = 'river-bank'
  bankMesh.receiveShadow = true
  root.add(bankMesh)
  const riverWaterMat = material('#49bcd8', 0.28)
  riverWaterMat.side = DoubleSide
  const waterMesh = new Mesh(ribbon(1.2, 0.94), riverWaterMat)
  waterMesh.userData.type = 'river'
  root.add(waterMesh)

  // A small mill pond in the foreground garden, with stepping islets.
  const pond = addMesh(root, new CylinderGeometry(3.2, 3.5, 0.12, 40), '#6fd8ea', 'lake', -9.2, 0.9, 9.4)
  pond.scale.set(1.25, 1, 0.8)
  pond.castShadow = false
  const pondBank = addMesh(root, new TorusGeometry(3.35, 0.18, 8, 40), '#d8c69c', 'lake-bank', -9.2, 0.94, 9.4)
  pondBank.scale.set(1.25, 1, 0.8)
  for (const [x, z, r] of [
    [-10.4, 9.2, 0.6],
    [-8.0, 9.8, 0.5],
  ] as const) {
    addMesh(root, new CylinderGeometry(r, r + 0.1, 0.18, 16), '#8dba6d', 'islet', x, 0.27, z)
    addTree(root, x, z, 0.5, Math.round(x + z + 20))
  }

  // v180: connect the mill pond to a visible foreground brook. This is a
  // real ribbon on the lawn with stone banks, foam and a small bridge, not a
  // texture or a scaled canvas overlay.
  const brookCurve = new CatmullRomCurve3([
    new Vector3(-9.2, 0.96, 9.4),
    new Vector3(-7.2, 0.96, 7.9),
    new Vector3(-4.5, 0.96, 7.1),
    new Vector3(-1.5, 0.96, 6.8),
    new Vector3(1.5, 0.96, 6.8),
    new Vector3(4.5, 0.96, 7.1),
    new Vector3(7.2, 0.96, 7.9),
    new Vector3(9.4, 0.96, 9.2),
  ])
  const brookPoints = brookCurve.getPoints(48)
  const brookRibbon = (halfWidth: number, y: number): BufferGeometry => {
    const positions: number[] = []
    const indices: number[] = []
    brookPoints.forEach((point, i) => {
      const previous = brookPoints[Math.max(0, i - 1)]
      const next = brookPoints[Math.min(brookPoints.length - 1, i + 1)]
      const dx = next.x - previous.x
      const dz = next.z - previous.z
      const len = Math.hypot(dx, dz) || 1
      const nx = -dz / len
      const nz = dx / len
      positions.push(point.x + nx * halfWidth, y, point.z + nz * halfWidth)
      positions.push(point.x - nx * halfWidth, y, point.z - nz * halfWidth)
      if (i > 0) {
        const a = (i - 1) * 2
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      }
    })
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  const brookBankMat = material('#d8c69f', 0.9)
  brookBankMat.side = DoubleSide
  const brookBank = new Mesh(brookRibbon(1.15, 0.94), brookBankMat)
  brookBank.userData.type = 'brook-bank'
  root.add(brookBank)
  const brookWaterMat = material('#55d5e8', 0.18)
  brookWaterMat.side = DoubleSide
  const brookWater = new Mesh(brookRibbon(0.86, 0.97), brookWaterMat)
  brookWater.userData.type = 'brook'
  root.add(brookWater)
  const brookDetail = new BatchBuilder()
  for (let i = 0; i < 18; i++) {
    const point = brookPoints[Math.floor((i / 17) * (brookPoints.length - 1))]
    const foam = new BoxGeometry(0.68, 0.04, 0.12)
    foam.rotateY(-0.1 + i * 0.02)
    brookDetail.add(foam, i % 2 ? '#f2fdff' : '#c9f4fb', point.x, 1.0, point.z, 0.12)
    if (i % 3 === 0) {
      const stone = new DodecahedronGeometry(0.16 + (i % 3) * 0.04, 0)
      stone.scale(1.5, 0.55, 0.9)
      brookDetail.add(stone, i % 2 ? '#cbb994' : '#e4d5b1', point.x + 1.15, 0.98, point.z + 0.12)
    }
  }
  brookDetail.flush(root, undefined, 'brook-detail', false)
  const brookBridge = new BatchBuilder()
  const bridgeX = -1.5
  const bridgeZ = 6.8
  brookBridge.add(new BoxGeometry(2.2, 0.14, 1.1), '#ead9b5', bridgeX, 1.16, bridgeZ)
  brookBridge.add(new BoxGeometry(2.34, 0.06, 0.14), '#cbb68e', bridgeX, 1.28, bridgeZ - 0.48)
  brookBridge.add(new BoxGeometry(2.34, 0.06, 0.14), '#cbb68e', bridgeX, 1.28, bridgeZ + 0.48)
  for (const side of [-1, 1]) {
    brookBridge.add(new BoxGeometry(0.09, 0.09, 1.0), '#cbb68e', bridgeX + side * 0.98, 1.46, bridgeZ)
    for (const dz of [-0.34, 0.34]) {
      brookBridge.add(new BoxGeometry(0.08, 0.3, 0.08), '#cbb68e', bridgeX + side * 0.98, 1.3, bridgeZ + dz)
    }
  }
  brookBridge.flush(root, undefined, 'bridge', false)

  // The central plaza: a stone-paved court that every subject path leads to.
  const plaza = addMesh(root, new CylinderGeometry(3.95, 4.2, 0.14, 48), '#d0bd93', 'plaza', 0, 0.9, 1.6)
  plaza.receiveShadow = true
  const plazaRing = addMesh(root, new TorusGeometry(3.95, 0.12, 8, 56), '#b8a679', 'plaza-ring', 0, 0.98, 1.6)
  plazaRing.rotation.x = Math.PI / 2
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2
    addMesh(
      root,
      new BoxGeometry(0.16, 0.02, 4.4),
      i % 2 ? '#d9c79f' : '#d8c69b',
      'plaza-tile',
      Math.cos(angle) * 2.3,
      0.98,
      1.6 + Math.sin(angle) * 2.3,
    ).rotation.y = -angle + Math.PI / 2
  }

  // Patterned radiating paving breaks up the large bare disk and gives the
  // court the hand-laid stone look of the reference town square.
  const paving = new BatchBuilder()
  const tileGeometry = new BoxGeometry(0.22, 0.035, 0.62)
  for (let ring = 0; ring < 3; ring++) {
    const radius = 2.9 + ring * 0.62
    const count = 20 + ring * 8
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + ring * 0.08
      const geo = tileGeometry.clone().rotateY(-angle + Math.PI / 2)
      paving.add(geo, ring % 2 === 0 ? '#e2cfa5' : '#d9c59a', Math.cos(angle) * radius, 1.01, 1.6 + Math.sin(angle) * radius)
    }
  }
  paving.flush(root, undefined, 'plaza-tile', false)

  // The plaza is a garden court: a ring bed around the fountain, benches and
  // four lime trees that give the open centre scale and shade.
  const bed = addMesh(root, new CylinderGeometry(2.1, 2.2, 0.16, 36), '#8dba6d', 'plaza-bed', 0, 1.0, 1.6)
  bed.receiveShadow = true
  const bedRim = addMesh(root, new TorusGeometry(2.1, 0.1, 8, 40), '#b8a679', 'plaza-ring', 0, 1.08, 1.6)
  bedRim.rotation.x = Math.PI / 2
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2
    addMesh(
      root,
      new SphereGeometry(0.11, 8, 6),
      i % 3 === 0 ? '#ff8fa3' : i % 3 === 1 ? '#ffd166' : '#ffffff',
      'flower',
      Math.cos(angle) * 1.75,
      1.2,
      1.6 + Math.sin(angle) * 1.75,
    )
  }
  for (let i = 0; i < 4; i++) {
    const angle = Math.PI / 4 + (i / 4) * Math.PI * 2
    const tx = Math.cos(angle) * 3.85
    const tz = 1.6 + Math.sin(angle) * 3.85
    addTree(root, tx, tz, 0.82, i * 3 + 2)
    // A curved bench faces the fountain beside each tree.
    const bx = Math.cos(angle + 0.42) * 3.5
    const bz = 1.6 + Math.sin(angle + 0.42) * 3.5
    const bench = addMesh(root, new BoxGeometry(0.9, 0.1, 0.34), '#a9825a', 'bench', bx, 1.16, bz)
    bench.rotation.y = -angle - Math.PI / 2 + 0.42
    bench.castShadow = true
    const back = addMesh(root, new BoxGeometry(0.9, 0.3, 0.07), '#a9825a', 'bench', bx, 1.34, bz)
    back.rotation.y = bench.rotation.y
    back.translateZ(-0.14)
  }

  // Lamps and stone sculptures at the four approach corners make the open
  // square feel furnished instead of unfinished.
  for (let i = 0; i < 4; i++) {
    const angle = (i / 4) * Math.PI * 2 + Math.PI / 4
    const lx = Math.cos(angle) * 3.75
    const lz = 1.6 + Math.sin(angle) * 3.75
    addMesh(root, new CylinderGeometry(0.08, 0.11, 1.35, 8), '#7d5a3e', 'lamp-post', lx, 1.65, lz)
    addMesh(root, new SphereGeometry(0.2, 10, 8), '#ffe6a0', 'lamp-light', lx, 2.4, lz)
    addMesh(root, new ConeGeometry(0.26, 0.24, 8), '#7d5a3e', 'lamp-cap', lx, 2.62, lz)
  }

  // v44: small crescent beds, low stone steps and extra lamps break up the
  // open plaza while keeping the fountain and its sightline unobstructed.
  const plazaDetail = new BatchBuilder()
  const plazaStep = new BoxGeometry(1.0, 0.1, 0.36)
  const plazaFlower = new SphereGeometry(0.12, 6, 5)
  const plazaBedStone = new DodecahedronGeometry(0.18, 0)
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + Math.PI / 6
    const bx = Math.cos(angle) * 3.35
    const bz = 1.6 + Math.sin(angle) * 3.35
    const bed = new CylinderGeometry(0.58, 0.64, 0.1, 14)
    plazaDetail.add(bed, '#8fbd6b', bx, 1.05, bz)
    const bedRim = new TorusGeometry(0.56, 0.05, 6, 18)
    bedRim.rotateX(Math.PI / 2)
    plazaDetail.add(bedRim, '#b8a679', bx, 1.12, bz)
    for (let j = 0; j < 5; j++) {
      const a = (j / 5) * Math.PI * 2
      plazaDetail.add(plazaFlower, j % 2 ? '#ffd166' : '#ff8fa3', bx + Math.cos(a) * 0.34, 1.18, bz + Math.sin(a) * 0.34)
    }
    for (let s = 0; s < 3; s++) {
      const step = plazaStep.clone()
      step.rotateY(-angle)
      plazaDetail.add(step, s % 2 ? '#ddcba4' : '#cdb892', bx + Math.cos(angle) * (0.85 + s * 0.3), 0.96 + s * 0.04, bz + Math.sin(angle) * (0.85 + s * 0.3))
    }
    plazaDetail.add(plazaBedStone, '#b9ab93', bx + Math.cos(angle) * 0.6, 1.08, bz + Math.sin(angle) * 0.6)
    const lampX = Math.cos(angle + 0.28) * 4.35
    const lampZ = 1.6 + Math.sin(angle + 0.28) * 4.35
    plazaDetail.add(new CylinderGeometry(0.05, 0.07, 0.85, 6), '#7d5a3e', lampX, 1.62, lampZ)
    plazaDetail.add(new SphereGeometry(0.13, 8, 6), '#ffe6a0', lampX, 2.12, lampZ)
    plazaDetail.add(new ConeGeometry(0.16, 0.16, 6), '#7d5a3e', lampX, 2.3, lampZ)
  }
  plazaDetail.flush(root, undefined, 'plaza-detail', false)

  // v46: patterned crescent beds, a low perimeter wall, lantern rows and
  // stone benches fill the remaining empty court without blocking the paths.
  const plazaFurniture = new BatchBuilder()
  const pavingTile = new BoxGeometry(0.22, 0.035, 0.46)
  for (const ring of [3.7, 4.2]) {
    const count = ring > 4 ? 36 : 28
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2
      const tile = pavingTile.clone()
      tile.rotateY(-angle)
      plazaFurniture.add(tile, i % 2 ? '#ead9b1' : '#d9c49a', Math.cos(angle) * ring * 0.86, 1.02, 1.6 + Math.sin(angle) * ring * 0.86)
    }
  }
  for (const [bx, bz, seed] of [[-2.7, -0.6, 61], [2.7, -0.6, 62], [-2.7, 4.0, 63], [2.7, 4.0, 64]] as const) {
    plazaFurniture.add(new CylinderGeometry(0.42, 0.48, 0.12, 14), '#8fbd6b', bx, 1.05, bz)
    const rim = new TorusGeometry(0.4, 0.05, 6, 16)
    rim.rotateX(Math.PI / 2)
    plazaFurniture.add(rim, '#b8a679', bx, 1.13, bz)
    for (let i = 0; i < 4; i++) {
      const a = seed + i * Math.PI / 2
      plazaFurniture.add(new SphereGeometry(0.11, 6, 5), i % 2 ? '#ffd166' : '#ff8fa3', bx + Math.cos(a) * 0.24, 1.2, bz + Math.sin(a) * 0.24)
    }
  }
  for (let i = 0; i < 18; i++) {
    if (i > 5 && i < 12) continue
    const angle = (i / 18) * Math.PI * 2
    plazaFurniture.add(new BoxGeometry(0.65, 0.24, 0.16), '#cdb892', Math.cos(angle) * 4.42, 1.16, 1.6 + Math.sin(angle) * 4.42)
  }
  for (const [sx, sz, rot] of [[-2.6, 1.6, Math.PI / 2], [2.6, 1.6, Math.PI / 2]] as const) {
    const benchSeat = new BoxGeometry(0.86, 0.1, 0.3)
    benchSeat.rotateY(rot)
    plazaFurniture.add(benchSeat, '#a9825a', sx, 1.16, sz)
    const benchBack = new BoxGeometry(0.86, 0.28, 0.07)
    benchBack.rotateY(rot)
    plazaFurniture.add(benchBack, '#a9825a', sx + Math.cos(rot) * 0.14, 1.34, sz - Math.sin(rot) * 0.14)
  }
  for (const [lx, lz] of [[-3.9, -0.8], [-3.9, 4.0], [3.9, -0.8], [3.9, 4.0]] as const) {
    plazaFurniture.add(new CylinderGeometry(0.05, 0.07, 0.82, 6), '#7d5a3e', lx, 1.63, lz)
    plazaFurniture.add(new SphereGeometry(0.14, 8, 6), '#ffe6a0', lx, 2.14, lz)
    plazaFurniture.add(new ConeGeometry(0.17, 0.16, 6), '#7d5a3e', lx, 2.32, lz)
  }
  plazaFurniture.flush(root, undefined, 'plaza-detail', false)

  const bridgeBatch = new BatchBuilder()
  for (const [x, z] of [
    [14.7, -3.8],
    [14.6, 6.0],
  ] as const) {
    const riverArch = new TorusGeometry(1.7, 0.14, 8, 22, Math.PI)
    riverArch.rotateX(Math.PI)
    riverArch.rotateY(Math.PI / 2)
    bridgeBatch.add(riverArch, '#c2ad84', x, 0.94, z)
    bridgeBatch.add(new BoxGeometry(0.7, 0.14, 3.2), '#cdb892', x, 0.99, z)
    for (const side of [-1, 1]) {
      for (const dz of [-1.1, 0, 1.1]) {
        bridgeBatch.add(new BoxGeometry(0.1, 0.34, 0.1), '#c2ad84', x + side * 0.3, 1.22, z + dz)
      }
      bridgeBatch.add(new BoxGeometry(0.08, 0.08, 2.9), '#c2ad84', x + side * 0.3, 1.4, z)
    }
  }
  bridgeBatch.flush(root, undefined, 'bridge', false)

  // A short staircase links the front plaza rim to the visible stream bank.
  const stairBatch = new BatchBuilder()
  for (let i = 0; i < 4; i++) {
    stairBatch.add(new BoxGeometry(2.4 - i * 0.12, 0.16, 0.5), '#ead9b1', 0, 0.9 + i * 0.04, 6.1 - i * 0.5)
  }
  for (const side of [-1, 1]) {
    stairBatch.add(new CylinderGeometry(0.1, 0.12, 0.9, 8), '#7d5a3c', side * 1.5, 1.42, 5.9)
    stairBatch.add(new SphereGeometry(0.2, 10, 8), '#ffd166', side * 1.5, 1.94, 5.9)
  }
  stairBatch.flush(root, undefined, 'stairs', false)

  // Three small arched bridges cross the stream behind the plaza, making
  // the water connection readable from the default panorama camera.
  const streamBridgeBatch = new BatchBuilder()
  for (const [x, z, rot] of [[-7.6, 3.0, 0.8], [-0.4, 8.6, 0.05], [7.4, 6.4, -0.8]] as const) {
    const bridgeDeck = new BoxGeometry(0.8, 0.12, 2.4)
    bridgeDeck.rotateY(rot)
    streamBridgeBatch.add(bridgeDeck, '#cdb892', x, 1.02, z)
    const arch = new TorusGeometry(0.65, 0.1, 8, 18, Math.PI)
    arch.rotateX(Math.PI)
    arch.rotateY(Math.PI / 2 + rot)
    streamBridgeBatch.add(arch, '#c2ad84', x, 0.94, z)
    for (const side of [-1, 1]) {
      for (const dz of [-0.8, 0, 0.8]) {
        const px = x + Math.cos(rot) * side * 0.34 + Math.sin(rot) * dz
        const pz = z - Math.sin(rot) * side * 0.34 + Math.cos(rot) * dz
        streamBridgeBatch.add(new BoxGeometry(0.08, 0.3, 0.08), '#c2ad84', px, 1.2, pz)
      }
    }
  }
  streamBridgeBatch.flush(root, undefined, 'stream-bridge', false)

  // v43: two additional crossings where the stream meets the side paths.
  // Named rotations avoid chained geometry transforms.
  const creekBridgeBatch = new BatchBuilder()
  for (const [x, z, rot] of [[-12.5, -3.4, -0.65], [9.3, 5.8, 0.65]] as const) {
    const deck = new BoxGeometry(0.78, 0.12, 2.3)
    deck.rotateY(rot)
    creekBridgeBatch.add(deck, '#cdb892', x, 1.02, z)
    const arch = new TorusGeometry(0.62, 0.1, 8, 18, Math.PI)
    arch.rotateX(Math.PI)
    arch.rotateY(Math.PI / 2 + rot)
    creekBridgeBatch.add(arch, '#c2ad84', x, 0.94, z)
    for (const side of [-1, 1]) {
      for (const dz of [-0.75, 0, 0.75]) {
        const px = x + Math.cos(rot) * side * 0.32 + Math.sin(rot) * dz
        const pz = z - Math.sin(rot) * side * 0.32 + Math.cos(rot) * dz
        creekBridgeBatch.add(new BoxGeometry(0.08, 0.3, 0.08), '#c2ad84', px, 1.2, pz)
      }
      const rail = new BoxGeometry(0.08, 0.08, 2.0)
      rail.rotateY(rot)
      creekBridgeBatch.add(rail, '#c2ad84', x + Math.cos(rot) * side * 0.32, 1.4, z - Math.sin(rot) * side * 0.32)
    }
  }
  creekBridgeBatch.flush(root, undefined, 'stream-bridge', false)

  addMesh(root, new CylinderGeometry(1.1, 1.3, 0.28, 24), '#d3c096', 'fountain-base', 0, 1.06, 1.6)
  addMesh(
    root,
    new CylinderGeometry(0.75, 0.9, 0.18, 20),
    '#7cc9dd',
    'fountain-water',
    0,
    1.29,
    1.6,
  )
  for (const side of [-1, 1]) {
    const page = addMesh(
      root,
      new BoxGeometry(0.62, 0.08, 0.42),
      '#fff7df',
      'fountain-book',
      side * 0.33,
      1.49,
      1.6,
    )
    page.rotation.z = side * 0.28
  }
  addMesh(root, new OctahedronGeometry(0.24, 0), '#b58cd8', 'fountain-crystal', 0, 2.09, 1.6)
  addMesh(root, new ConeGeometry(0.18, 0.5, 8), '#8b74c4', 'fountain-crystal', 0, 2.59, 1.6)
  // The fountain's jet is animated by the scene loop: one rising column and
  // twelve falling droplets stay attached to the single fixed water basin.
  const jet = addMesh(root, new CylinderGeometry(0.045, 0.09, 1.15, 8), '#a8e9f7', 'fountain-jet', 0, 1.88, 1.6)
  jet.userData.fountainJet = true
  for (let i = 0; i < 12; i += 1) {
    const angle = (i / 12) * Math.PI * 2
    const drop = addMesh(
      root,
      new SphereGeometry(0.055, 6, 5),
      '#bcefff',
      'fountain-drop',
      Math.cos(angle) * 0.38,
      1.46,
      1.6 + Math.sin(angle) * 0.38,
    )
    drop.userData.fountainDrop = i
  }
  for (const side of [-1, 1]) {
    addMesh(root, new SphereGeometry(0.14, 8, 6), '#fff6e8', 'swan', -9.2 + side * 1.2, 1.0, 9.4)
    addMesh(
      root,
      new CylinderGeometry(0.04, 0.04, 0.38, 6),
      '#fff6e8',
      'swan-neck',
      -9.2 + side * 1.2 + side * 0.1,
      1.22,
      9.32,
    )
  }

  // A soft rainbow arc behind the central keep, as in the reference art.
  const rainbowColors = ['#f5a3a3', '#f7d58b', '#b7dd92', '#8ec7e8', '#b8a5e8']
  rainbowColors.forEach((color, i) => {
    const points: Vector3[] = []
    const radius = 5.8 + i * 0.14
    for (let step = 0; step <= 24; step++) {
      const angle = Math.PI * (step / 24)
      points.push(
        new Vector3(Math.cos(angle) * radius, 1.6 + Math.sin(angle) * radius, -11 + i * 0.05),
      )
    }
    const arc = addMesh(
      root,
      new TubeGeometry(new CatmullRomCurve3(points), 48, 0.1, 6, false),
      color,
      'rainbow',
    )
    arc.castShadow = false
  })

  // Boulders are partly buried and sit on the outer rim, not across the lawn.
  const islandRockBatch = new BatchBuilder()
  for (let i = 0; i < 36; i++) {
    const angle = (i / 36) * Math.PI * 2
    const radius = (spread - 0.4) * (0.98 + ((i * 5) % 7) / 140)
    const x = Math.cos(angle) * radius
    const z = Math.sin(angle) * radius * 0.9
    if (Math.abs(x) < 7 && z > 4) continue
    const rockGeometry = new IcosahedronGeometry(1.15 + ((i * 3) % 5) / 8, 0)
    rockGeometry.rotateZ(i * 0.1)
    rockGeometry.rotateY(i * 0.7)
    rockGeometry.rotateX(i * 0.2)
    rockGeometry.scale(1, 0.45, 1)
    islandRockBatch.add(
      rockGeometry,
      i % 3 === 0 ? '#9b9a84' : '#aaa68d',
      x,
      -0.55,
      z,
    )
  }
  islandRockBatch.flush(root, undefined, 'island-rock', false)

  // Dense woodland, with a clear corridor for the foreground water and paths.
  // All town trees are batched per colour — one draw call each instead of
  // six per tree.
  const treeBatch = new BatchBuilder()
  for (let i = 0; i < 92; i++) {
    const angle = (i / 92) * Math.PI * 2
    const radius = spread * (0.58 + ((i * 7) % 11) / 36)
    const x = Math.cos(angle) * radius
    const z = Math.sin(angle) * radius * 0.84
    if (Math.abs(x) < 7 && z > 2.1 && z < 9.5) continue
    if (Math.abs(x) < 3.5 && z < -6) continue
    batchTree(treeBatch, x, z, 0.75 + ((i * 5) % 9) / 10, i)
  }
  for (let i = 0; i < 54; i++) {
    const x = -spread * 0.82 + (((i * 13) % 100) / 100) * spread * 1.64
    const z = -spread * 0.62 + (((i * 17) % 100) / 100) * spread * 1.15
    if (Math.hypot(x, z) < 6 || (Math.abs(x) < 8 && z > 2)) continue
    batchTree(treeBatch, x, z, 0.55 + ((i * 3) % 7) / 14, i + 31)
  }
  // Dense blossom groves at the lower left and right edges frame the town
  // like the reference illustration without entering any subject plot.
  for (const [cx, cz] of [[-18.5, 5.2], [17.8, 5.6]] as const) {
    for (let i = 0; i < 8; i++) {
      const x = cx + ((i * 7) % 5) * 0.7 - 1.4
      const z = cz + ((i * 11) % 5) * 0.85 - 1.7
      batchTree(treeBatch, x, z, 0.95 + ((i * 3) % 5) / 12, i + (cx < 0 ? 91 : 101))
    }
  }
  // Shrub clusters fill the gaps between trees and buildings, giving the
  // miniature town the dense planted edge of the reference image.
  for (let i = 0; i < 72; i++) {
    const angle = (i / 72) * Math.PI * 2
    const radius = spread * (0.46 + ((i * 11) % 13) / 42)
    const x = Math.cos(angle) * radius
    const z = Math.sin(angle) * radius * 0.88
    if (Math.abs(x) < 6 && z > -1 && z < 8.5) continue
    if (Math.abs(x) < 4 && z < -7) continue
    addShrub(treeBatch, x, z, 0.7 + ((i * 7) % 9) / 12, i)
  }
  treeBatch.flush(root, undefined, 'tree')

  // Tidy flower borders under the trees and along the paths turn the bare
  // lawn into a tended miniature garden.
  const borderBatch = new BatchBuilder()
  const borderFlower = new SphereGeometry(0.09, 6, 5)
  for (let i = 0; i < 96; i++) {
    const angle = (i / 96) * Math.PI * 2
    const rx = 13.8 + ((i * 7) % 5) * 0.16
    const rz = 9.2 + ((i * 11) % 5) * 0.16
    const x = Math.cos(angle) * rx
    const z = Math.sin(angle) * rz
    if (Math.abs(x) < 5 && z > 0) continue
    borderBatch.add(borderFlower, i % 3 === 0 ? '#ff8fa3' : i % 3 === 1 ? '#ffd166' : '#ffffff', x, 0.94, z)
  }
  borderBatch.flush(root, undefined, 'flower', false)

  // Flower beds along the water edge soften the stone and grass junction.
  const flowerBatch = new BatchBuilder()
  const flowerGeometry = new SphereGeometry(0.13, 6, 5)
  for (let i = 0; i < 48; i++) {
    const angle = (i / 48) * Math.PI * 2
    const radius = 9.2 + ((i * 3) % 7) / 10
    const x = Math.cos(angle) * radius
    const z = 6.4 + Math.sin(angle) * (5.6 + ((i * 5) % 5) / 10)
    if (Math.abs(x) < 3.5 && z < 7.5) continue
    flowerBatch.add(
      flowerGeometry,
      i % 3 === 0 ? '#ff8fa3' : i % 3 === 1 ? '#ffd166' : '#b9a5e8',
      x,
      0.92,
      z,
    )
  }
  flowerBatch.flush(root, undefined, 'flower', false)

  // Modest riverside clusters soften the bank without covering buildings or
  // the subject labels. All parts join the existing per-colour batches.
  const riverside = new BatchBuilder()
  for (const [bx, bz] of [
    [-4.6, -5.6, 0], [-1.4, -4.3, 1], [2.6, -4.0, 0], [5.4, -6.0, 1],
    [13.0, -2.2, 0], [15.4, 2.6, 1], [14.0, 7.0, 0], [11.6, 10.4, 1],
  ] as const) {
    for (let i = 0; i < 5; i++) {
      const dx = ((i * 7) % 5 - 2) * 0.24
      const dz = ((i * 3) % 5 - 2) * 0.22
      riverside.add(
        flowerGeometry,
        i % 3 === 0 ? '#ff8fa3' : i % 3 === 1 ? '#ffd166' : '#b9a5e8',
        bx + dx * 0.6,
        0.93,
        bz + dz * 0.6,
      )
      if (i % 3 === 0) {
        riverside.add(
          new DodecahedronGeometry(0.2 + (i % 2) * 0.06, 0),
          '#b9ab93',
          bx + dx,
          1.0,
          bz + dz,
        )
      }
    }
  }
  riverside.flush(root, undefined, 'flower', false)

  // v40 ecology: denser stream-bank planting and two additional small
  // crossings, all merged into the existing per-colour batches.
  const bankGrove = new BatchBuilder()
  const bankFlower = new SphereGeometry(0.14, 6, 5)
  for (const [bx, bz] of [
    [-13.0, -5.6], [-10.8, -3.6], [-7.4, -0.2], [-4.4, 4.0],
    [-3.2, 9.6], [2.6, 9.8], [5.0, 5.8], [8.0, 4.4], [12.0, 5.2],
  ] as const) {
    for (let i = 0; i < 8; i++) {
      const dx = ((i * 7) % 7 - 3) * 0.22
      const dz = ((i * 5) % 7 - 3) * 0.2
      bankGrove.add(bankFlower, i % 3 === 0 ? '#ff8fa3' : i % 3 === 1 ? '#ffd166' : '#f6f1ff', bx + dx * 0.7, 0.94, bz + dz * 0.7)
      if (i % 4 === 0) addShrub(bankGrove, bx + dx, bz + dz, 0.46, Math.round(bx * 3 + dz * 5))
      if (i === 2) batchTree(bankGrove, bx + dx * 1.5, bz + dz * 1.3, 0.62, Math.round(bx * 7 + bz))
    }
  }
  bankGrove.flush(root, undefined, 'flower', false)

  const fordBatch = new BatchBuilder()
  const fordDeck = new BoxGeometry(0.7, 0.12, 2.0)
  const fordArch = new TorusGeometry(0.55, 0.08, 8, 18, Math.PI)
  fordArch.rotateX(Math.PI)
  for (const [x, z, rot] of [[-9.0, 1.1, 0.55], [7.9, 6.8, -0.7]] as const) {
    const deck = fordDeck.clone()
    deck.rotateY(rot)
    fordBatch.add(deck, '#cdb892', x, 1.0, z)
    const arch = fordArch.clone()
    arch.rotateY(Math.PI / 2 + rot)
    fordBatch.add(arch, '#c2ad84', x, 0.93, z)
    for (const side of [-1, 1]) {
      for (const dz of [-0.7, 0, 0.7]) {
        const px = x + Math.cos(rot) * side * 0.3 + Math.sin(rot) * dz
        const pz = z - Math.sin(rot) * side * 0.3 + Math.cos(rot) * dz
        fordBatch.add(new BoxGeometry(0.07, 0.24, 0.07), '#c2ad84', px, 1.18, pz)
      }
    }
  }
  fordBatch.flush(root, undefined, 'bridge', false)

  // v41 stream ecology: pale bank stones, reeds and flower clusters along
  // the visible curve. All are merged by colour into a single batch.
  const streamEcology = new BatchBuilder()
  const pebbleGeometry = new DodecahedronGeometry(0.18, 0)
  const reedStemGeometry = new CylinderGeometry(0.035, 0.05, 0.62, 6)
  const reedTipGeometry = new ConeGeometry(0.07, 0.22, 6)
  for (const [x, z] of [
    [-12.8, -3.4], [-10.6, -0.4], [-7.2, 2.2], [-4.6, 6.4],
    [-2.0, 8.9], [2.2, 9.2], [5.8, 7.0], [8.6, 5.0], [11.2, 2.4],
  ] as const) {
    for (let i = 0; i < 6; i++) {
      const dx = ((i * 7) % 6 - 2.5) * 0.19
      const dz = ((i * 5) % 6 - 2.5) * 0.19
      streamEcology.add(
        pebbleGeometry,
        i % 2 === 0 ? '#efe3c9' : '#c9b99a',
        x + dx,
        1.0,
        z + dz,
      )
      if (i % 2 === 0) {
        streamEcology.add(
          reedStemGeometry,
          '#7fa86b',
          x + dx * 0.6,
          1.28,
          z + dz * 0.6 + 0.24,
        )
        streamEcology.add(
          reedTipGeometry,
          '#d8ae73',
          x + dx * 0.6,
          1.7,
          z + dz * 0.6 + 0.24,
        )
      }
      if (i % 3 === 1) {
        streamEcology.add(
          new SphereGeometry(0.12, 6, 5),
          i % 2 === 0 ? '#ff8fa3' : '#ffd166',
          x + dx * 1.1,
          1.06,
          z - dz * 0.7,
        )
      }
    }
  }
  streamEcology.flush(root, undefined, 'stream-ecology', false)

  // Two additional arched crossings sit exactly where the stream meets the
  // east-west garden paths; their decks stay above the water ribbon.
  const pathBridgeBatch = new BatchBuilder()
  const pathDeck = new BoxGeometry(0.82, 0.12, 2.5)
  const pathArch = new TorusGeometry(0.62, 0.1, 8, 18, Math.PI)
  pathArch.rotateX(Math.PI)
  for (const [x, z, rot] of [[-6.0, 5.8, 0.9], [6.4, 7.4, -0.75]] as const) {
    const deck = pathDeck.clone()
    deck.rotateY(rot)
    pathBridgeBatch.add(deck, '#cdb892', x, 1.04, z)
    const arch = pathArch.clone()
    arch.rotateY(Math.PI / 2 + rot)
    pathBridgeBatch.add(arch, '#c2ad84', x, 0.96, z)
    for (const side of [-1, 1]) {
      for (const dz of [-0.85, 0, 0.85]) {
        const px = x + Math.cos(rot) * side * 0.33 + Math.sin(rot) * dz
        const pz = z - Math.sin(rot) * side * 0.33 + Math.cos(rot) * dz
        pathBridgeBatch.add(new BoxGeometry(0.08, 0.3, 0.08), '#c2ad84', px, 1.26, pz)
      }
    }
  }
  pathBridgeBatch.flush(root, undefined, 'bridge', false)

  // v42: break up the remaining straight-looking water edges with two more
  // visible arched crossings and a wider scatter of bank ecology. All parts
  // are pre-rotated geometry variables and merged by colour.
  const v42Crossings = new BatchBuilder()
  const v42Deck = new BoxGeometry(0.82, 0.12, 2.3)
  const v42Arch = new TorusGeometry(0.62, 0.1, 8, 18, Math.PI)
  v42Arch.rotateX(Math.PI)
  for (const [x, z, rot] of [[-11.2, -1.9, 0.62], [3.2, 8.5, -0.16]] as const) {
    const deck = v42Deck.clone()
    deck.rotateY(rot)
    v42Crossings.add(deck, '#e8d9b8', x, 1.04, z)
    const arch = v42Arch.clone()
    arch.rotateY(Math.PI / 2 + rot)
    v42Crossings.add(arch, '#c2ad84', x, 0.96, z)
  }
  v42Crossings.flush(root, undefined, 'bridge', false)

  const v42Ecology = new BatchBuilder()
  const lilyPad = new CylinderGeometry(0.24, 0.28, 0.035, 10)
  const stone = new DodecahedronGeometry(0.22, 0)
  const reedStem = new CylinderGeometry(0.035, 0.05, 0.58, 6)
  const reedTip = new ConeGeometry(0.07, 0.2, 6)
  const flower = new SphereGeometry(0.11, 6, 5)
  for (const [bx, bz] of [
    [-12.0, -3.0], [-10.2, -0.2], [-7.0, 1.4], [-4.4, 4.6],
    [-2.6, 8.0], [1.8, 8.6], [4.8, 8.1], [8.4, 5.8], [11.6, 2.0],
  ] as const) {
    for (let i = 0; i < 7; i++) {
      const dx = ((i * 7) % 7 - 3) * 0.23
      const dz = ((i * 5) % 7 - 3) * 0.2
      v42Ecology.add(stone, i % 2 ? '#efe3c9' : '#c9b99a', bx + dx, 1.0, bz + dz)
      if (i % 2 === 1) {
        v42Ecology.add(reedStem, '#7fa86b', bx + dx * 0.4, 1.28, bz + dz * 0.4 + 0.3)
        v42Ecology.add(reedTip, '#d8ae73', bx + dx * 0.4, 1.68, bz + dz * 0.4 + 0.3)
      }
      if (i % 3 === 0) {
        v42Ecology.add(lilyPad, '#83c58a', bx + dx + 0.5, 0.97, bz - dz * 0.5)
      }
      if (i % 3 === 1) {
        v42Ecology.add(flower, '#ff8fa3', bx + dx * 0.8, 1.06, bz - dz * 0.8)
      }
    }
  }
  v42Ecology.flush(root, undefined, 'stream-ecology', false)

  // v45: the brook and river are one continuous blue-green ribbon. Sampling
  // both curves into a single path removes the visible seam at the east bend,
  // while wide pale banks keep the water legible from the panorama camera.
  const v45StreamBand = [
    ...streamCurve.getPoints(44),
    ...riverCurve.getPoints(30).slice(1),
  ]
  const v45WaterRibbonAt = (halfWidth: number, y: number): BufferGeometry => {
    const positions: number[] = []
    const indices: number[] = []
    v45StreamBand.forEach((pt, i) => {
      const prev = v45StreamBand[Math.max(0, i - 1)]
      const next = v45StreamBand[Math.min(v45StreamBand.length - 1, i + 1)]
      const dx = next.x - prev.x
      const dz = next.z - prev.z
      const len = Math.hypot(dx, dz) || 1
      const nx = -dz / len
      const nz = dx / len
      positions.push(pt.x + nx * halfWidth, y, pt.z + nz * halfWidth)
      positions.push(pt.x - nx * halfWidth, y, pt.z - nz * halfWidth)
      if (i > 0) {
        const a = (i - 1) * 2
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      }
    })
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  const v45BankMaterial = material('#c2ad84', 0.9)
  v45BankMaterial.side = DoubleSide
  const v45ContinuousBank = new Mesh(v45WaterRibbonAt(1.72, 0.92), v45BankMaterial)
  v45ContinuousBank.userData.type = 'stream-bank'
  root.add(v45ContinuousBank)
  const v45WaterMaterial = material('#48b8bd', 0.24)
  v45WaterMaterial.side = DoubleSide
  const v45ContinuousWater = new Mesh(v45WaterRibbonAt(1.28, 0.98), v45WaterMaterial)
  v45ContinuousWater.userData.type = 'stream'
  root.add(v45ContinuousWater)

  // Pale irregular bank stones, reeds, lily pads and flowers follow the
  // entire water path. Deterministic spacing avoids a repeating fence look.
  const v45BankLife = new BatchBuilder()
  const v45BankStone = new DodecahedronGeometry(0.34, 0)
  const v45ReedStem = new CylinderGeometry(0.035, 0.05, 0.62, 6)
  const v45ReedTip = new ConeGeometry(0.075, 0.24, 6)
  const v45LilyPad = new CylinderGeometry(0.28, 0.31, 0.05, 10)
  const v45FlowerHead = new SphereGeometry(0.14, 6, 5)
  const v45BankSamples = streamCurve.getSpacedPoints(42)
  const v45EastSamples = riverCurve.getSpacedPoints(28)
  const v48Blossom = new SphereGeometry(0.16, 6, 5)
  for (const [x, z] of [
    [-7.2, 4.4], [-1.8, 9.6], [4.8, 8.2], [10.4, 5.2],
    [-11.0, -0.6], [3.4, 6.4],
  ] as const) {
    // Flowers only; no extra animals here because other clusters already
    // place deer, rabbits, ducks and fish along the stream in this batch.
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2
      v45BankLife.add(
        v48Blossom,
        i % 2 === 0 ? '#f3a6c4' : '#ffd166',
        x + Math.cos(angle) * 0.38,
        1.16,
        z + Math.sin(angle) * 0.34,
      )
    }
  }
  for (const [samples, offset] of [[v45BankSamples, 0], [v45EastSamples, 42]] as const) {
    samples.forEach((pt, i) => {
      const prev = samples[Math.max(0, i - 1)]
      const next = samples[Math.min(samples.length - 1, i + 1)]
      const dx = next.x - prev.x
      const dz = next.z - prev.z
      const len = Math.hypot(dx, dz) || 1
      const nx = -dz / len
      const nz = dx / len
      for (const side of [-1, 1]) {
        const sx = pt.x + nx * side * 1.54
        const sz = pt.z + nz * side * 1.54
        const stone = v45BankStone.clone()
        v45BankLife.add(
          stone.scale(1.35 + ((i + offset) % 3) * 0.18, 0.42, 0.85),
          (i + offset) % 3 === 0 ? '#cdbb9a' : '#d9c8a2',
          sx,
          1.02,
          sz,
        )
        if ((i + offset) % 3 === 1) {
          v45BankLife.add(v45ReedStem, '#7fa86b', sx - side * 0.18, 1.3, sz)
          v45BankLife.add(v45ReedTip, '#5f9361', sx - side * 0.18, 1.72, sz)
        }
        if ((i + offset) % 4 === 2) {
          const px = pt.x + nx * side * 0.56
          const pz = pt.z + nz * side * 0.56
          v45BankLife.add(v45LilyPad, '#6ca865', px, 1.03, pz)
          v45BankLife.add(v45FlowerHead, (i + offset) % 8 === 2 ? '#fff4d2' : '#f3a6c4', px, 1.14, pz)
        }
        if ((i + offset) % 5 === 0) {
          v45BankLife.add(v45FlowerHead, (i + offset) % 2 ? '#ffd166' : '#ff8fa3', sx + side * 0.22, 1.14, sz - side * 0.2)
        }
      }
    })
  }
  v45BankLife.flush(root, undefined, 'stream-ecology', false)

  // Three broad, unmistakable arched crossings over the continuous water:
  // west, centre and east. Every rotated geometry is prepared separately.
  const v45Bridges = new BatchBuilder()
  const v45Decks: Array<[number, number, number]> = [[-7.4, 3.1, -0.85], [-0.4, 8.6, 0.04], [7.4, 6.6, 0.7]]
  for (const [x, z, rot] of v45Decks) {
    const deck = new BoxGeometry(1.15, 0.16, 3.1)
    deck.rotateY(rot)
    v45Bridges.add(deck, '#d9c8a2', x, 1.14, z)
    const arch = new TorusGeometry(0.88, 0.13, 8, 22, Math.PI)
    arch.rotateX(Math.PI)
    const sideArch = arch.rotateY(Math.PI / 2 + rot)
    v45Bridges.add(sideArch, '#c2ad84', x, 1.02, z)
    for (const side of [-1, 1]) {
      const rail = new BoxGeometry(0.1, 0.1, 2.7)
      rail.rotateY(rot)
      const rx = x + Math.cos(rot) * side * 0.5
      const rz = z - Math.sin(rot) * side * 0.5
      v45Bridges.add(rail, '#c2ad84', rx, 1.56, rz)
      for (const dz of [-1.0, 0, 1.0]) {
        const px = rx + Math.sin(rot) * dz
        const pz = rz + Math.cos(rot) * dz
        v45Bridges.add(new BoxGeometry(0.09, 0.4, 0.09), '#c2ad84', px, 1.34, pz)
      }
      v45Bridges.add(new SphereGeometry(0.1, 8, 6), '#ffd166', rx, 1.64, rz - Math.sin(rot) * 1.2)
    }
  }
  v45Bridges.flush(root, undefined, 'bridge', false)

  // Riverside groves and a small wildlife cast occupy the gaps between the
  // water and the subject plots, never the plot entrances or label anchors.
  const riversideGrove = new BatchBuilder()
  for (const [x, z, scale, seed] of [
    [-12.1, -2.8, 0.68, 21], [-5.2, 5.4, 0.7, 24], [2.2, 9.8, 0.66, 27],
    [8.2, 8.6, 0.72, 30], [13.2, 7.4, 0.64, 33], [-3.0, 10.4, 0.6, 36],
  ] as const) {
    batchTree(riversideGrove, x, z, scale, seed)
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2
      addShrub(riversideGrove, x + Math.cos(a) * 0.72, z + Math.sin(a) * 0.6, 0.44, seed + i)
      riversideGrove.add(
        v45FlowerHead,
        i % 3 === 0 ? '#f3a6c4' : i % 3 === 1 ? '#ffd166' : '#fff4d2',
        x + Math.cos(a) * 1.05,
        1.08,
        z + Math.sin(a) * 0.9,
      )
    }
  }
  // Simple batched deer/rabbit silhouettes read as animals at panorama scale.
  for (const [x, z, scale, coat] of [
    [-4.0, 7.0, 0.9, '#c68b52'],
    [5.4, 8.8, 0.82, '#f7efe0'],
    [12.0, 5.8, 0.76, '#c68b52'],
    [-8.2, 2.6, 0.72, '#f7efe0'],
    [2.0, 7.6, 0.78, '#c68b52'],
    [8.4, 6.8, 0.7, '#f7efe0'],
  ] as const) {
    riversideGrove.add(new SphereGeometry(0.34 * scale, 10, 8), coat, x, 1.02, z)
    riversideGrove.add(new SphereGeometry(0.2 * scale, 8, 6), coat, x + 0.32 * scale, 1.28, z)
    for (const side of [-1, 1]) {
      riversideGrove.add(new CylinderGeometry(0.04 * scale, 0.05 * scale, 0.4 * scale, 6), coat, x + side * 0.2 * scale, 0.68, z + 0.12 * scale)
    }
    riversideGrove.add(new SphereGeometry(0.08 * scale, 8, 6), '#fff8e8', x - 0.34 * scale, 1.06, z)
  }
  riversideGrove.flush(root, undefined, 'tree', false)

  // A few low shrubs and small trees fill bare foreground corners only.
  const foreground = new BatchBuilder()
  for (const [x, z, scale] of [
    [-13.5, 8.8, 0.7], [-11.5, 11.0, 0.65], [-6.4, 11.2, 0.6],
    [5.6, 11.4, 0.62], [8.2, 9.8, 0.72], [-1.0, 12.2, 0.58],
  ] as const) {
    addShrub(foreground, x, z, scale, Math.round(x * 3 + z))
    if (scale > 0.65) batchTree(foreground, x + 0.9, z + 0.6, scale * 0.55, Math.round(x + z))
  }
  foreground.flush(root, undefined, 'tree')

  // v46: the continuous ribbon carries moving surface details, while the
  // banks get clear crossings, blossom clusters and shoreline creatures.
  const waterSparkle = new BatchBuilder()
  const sparkleStrip = new BoxGeometry(0.06, 0.02, 0.34)
  v45StreamBand.forEach((pt, i) => {
    if (i % 3 !== 0) return
    const jitter = ((i * 7) % 5 - 2) * 0.16
    waterSparkle.add(sparkleStrip, '#d8f7f7', pt.x + jitter, 1.01, pt.z + jitter * 0.6)
  })
  waterSparkle.flush(root, undefined, 'water', false)

  // Three narrow cascades drop from the pale banks into the water. The
  // upstream stones stay below the crossings and inside the island bounds.
  for (const [wx, wz] of [[-12.6, -2.4], [-6.1, 5.9], [8.2, 5.1]] as const) {
    addFallingWater(root, wx, 2.2, 1.0, wz)
  }

  const shoreline = new BatchBuilder()
  const duckBody = new SphereGeometry(0.24, 10, 8)
  const duckHead = new SphereGeometry(0.13, 8, 6)
  const fishBody = new SphereGeometry(0.16, 8, 6)
  const fin = new ConeGeometry(0.08, 0.2, 4)
  for (const [dx, dz] of [[-9.8, 1.5], [-2.3, 9.1], [5.6, 7.2]] as const) {
    shoreline.add(duckBody, '#fff9e9', dx, 1.08, dz)
    shoreline.add(duckHead, '#fff9e9', dx + 0.22, 1.28, dz - 0.05)
    shoreline.add(new ConeGeometry(0.05, 0.12, 6), '#e8a23d', dx + 0.35, 1.26, dz - 0.05)
  }
  for (const [fx, fz] of [[-4.8, 7.3], [2.4, 9.0], [11.4, 3.0]] as const) {
    shoreline.add(fishBody, '#f5b46b', fx, 1.0, fz)
    shoreline.add(fin, '#e99756', fx - 0.18, 1.0, fz)
  }
  shoreline.flush(root, undefined, 'animal', false)

  const bankGarden = new BatchBuilder()
  const groves: Array<[number, number, number]> = [
    [-20.5, -7.0, 41], [-18.6, -4.4, 42], [-16.8, -6.4, 43],
    [-15.6, -11.2, 44], [-12.8, -9.4, 45], [-10.4, -11.6, 46],
    [-7.6, -10.5, 47], [-4.8, -12.6, 48], [-1.9, -10.8, 49],
    [1.8, -12.4, 50], [4.8, -10.6, 51], [7.8, -12.2, 52],
    [10.8, -10.2, 53], [13.6, -11.8, 54], [16.4, -8.9, 55],
    [18.6, -6.2, 56], [-20.2, 0.8, 57], [-18.0, 3.4, 58],
    [18.2, 2.9, 59], [20.1, 0.6, 60], [-14.5, 8.6, 61],
    [-5.8, 5.2, 62], [1.8, 10.2, 63], [8.0, 9.0, 64], [12.8, 8.2, 65],
  ]
  for (const [tx, tz, seed] of groves) {
    batchTree(bankGarden, tx, tz, seed < 56 ? 1.05 : 0.86, seed)
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2
      addShrub(bankGarden, tx + Math.cos(angle) * 0.9, tz + Math.sin(angle) * 0.78, 0.62, seed + i)
    }
  }
  bankGarden.flush(root, undefined, 'tree')

  // v51: the hero stream sits in the visible midground band just behind the
  // plaza and in front of the subject plots. Its wide S bends reach x±10,
  // stay inside the island, and remain above the bottom HUD at 1440x900.
  const v49StreamCurve = new CatmullRomCurve3([
    new Vector3(-26, 0.98, 2.2),
    new Vector3(-13.5, 0.98, -7.8),
    new Vector3(-7.5, 0.98, -6.2),
    new Vector3(0, 0.98, -4.4),
    new Vector3(7.5, 0.98, -6.2),
    new Vector3(13.5, 0.98, -7.8),
    new Vector3(26, 0.98, 2.2),
  ])
  const v49StreamBand = v49StreamCurve.getPoints(80)
  const v49RibbonGeometry = (halfWidth: number, y: number): BufferGeometry => {
    const positions: number[] = []
    const indices: number[] = []
    v49StreamBand.forEach((pt, i) => {
      const prev = v49StreamBand[Math.max(0, i - 1)]
      const next = v49StreamBand[Math.min(v49StreamBand.length - 1, i + 1)]
      const dx = next.x - prev.x
      const dz = next.z - prev.z
      const len = Math.hypot(dx, dz) || 1
      const nx = -dz / len
      const nz = dx / len
      positions.push(pt.x + nx * halfWidth, y, pt.z + nz * halfWidth)
      positions.push(pt.x - nx * halfWidth, y, pt.z - nz * halfWidth)
      if (i > 0) {
        const a = (i - 1) * 2
        indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      }
    })
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    return geometry
  }
  const v49BankMaterial = material('#eddfb8', 0.86)
  v49BankMaterial.side = DoubleSide
  const v49BankMesh = new Mesh(v49RibbonGeometry(2.35, 0.96), v49BankMaterial)
  v49BankMesh.userData.type = 'stream-bank'
  root.add(v49BankMesh)
  const v49WaterMaterial = material('#45e0f2', 0.09)
  v49WaterMaterial.side = DoubleSide
  const v49WaterMesh = new Mesh(v49RibbonGeometry(2.25, 1.0), v49WaterMaterial)
  v49WaterMesh.userData.type = 'stream'
  root.add(v49WaterMesh)

  // v71: bright foam highlights make the widened S-stream unmistakable from
  // the default camera. They sit on the same curve, inside the bank ribbon.
  const v71Foam = new BatchBuilder()
  for (let i = 5; i < v49StreamBand.length - 5; i += 7) {
    const pt = v49StreamBand[i]
    const prev = v49StreamBand[i - 1]
    const next = v49StreamBand[i + 1]
    const len = Math.hypot(next.x - prev.x, next.z - prev.z) || 1
    const nx = -(next.z - prev.z) / len
    const nz = (next.x - prev.x) / len
    const streak = new BoxGeometry(0.08, 0.02, 0.85)
    streak.rotateY(Math.atan2(nx, nz))
    v71Foam.add(streak, i % 2 ? '#dffbff' : '#b9eff8', pt.x + nx * 0.42, 1.04, pt.z + nz * 0.42)
  }
  v71Foam.flush(root, undefined, 'water', false)

  // Three arched crossings sit at the S-curve extrema, with stepping-stone
  // fords between them. They are slightly larger than the older bridges so
  // the foreground stream reads as a finished landscape feature.
  const v49Bridges = new BatchBuilder()
  for (const [x, z, rot] of [[-13.5, -7.8, -0.1], [0, -4.4, 0.08], [13.5, -7.8, -0.06]] as const) {
    const deck = new BoxGeometry(1.35, 0.16, 2.4)
    deck.rotateY(rot)
    v49Bridges.add(deck, '#e6d5ae', x, 1.18, z)
    const arch = new TorusGeometry(0.95, 0.15, 8, 22, Math.PI)
    arch.rotateX(Math.PI)
    arch.rotateY(Math.PI / 2 + rot)
    v49Bridges.add(arch, '#c2ad84', x, 1.04, z)
    for (const side of [-1, 1]) {
      const rail = new BoxGeometry(0.11, 0.1, 2.2)
      rail.rotateY(rot)
      const rx = x + Math.cos(rot) * side * 0.58
      const rz = z - Math.sin(rot) * side * 0.58
      v49Bridges.add(rail, '#c2ad84', rx, 1.58, rz)
      for (const dz of [-0.85, 0, 0.85]) {
        v49Bridges.add(
          new BoxGeometry(0.1, 0.38, 0.1),
          '#c2ad84',
          rx + Math.sin(rot) * dz,
          1.36,
          rz + Math.cos(rot) * dz,
        )
      }
    }
  }
  for (const [fx, fz] of [[-6.2, -5.8], [6.2, -5.8]] as const) {
    for (let i = -1; i <= 1; i++) {
      const step = new CylinderGeometry(0.42, 0.46, 0.12, 12)
      v49Bridges.add(step, '#e8d9b8', fx + i * 0.92, 1.04, fz + i * 0.18)
    }
  }
  v49Bridges.flush(root, undefined, 'bridge', false)

  // v71: two additional prominent stone crossings make the water circuit
  // legible from the default camera. They reuse the same arched bridge kit.
  const v71Bridges = new BatchBuilder()
  for (const [x, z, rot] of [[-7.5, -6.2, -0.35], [7.5, -6.2, 0.35]] as const) {
    const deck = new BoxGeometry(1.25, 0.16, 2.5)
    deck.rotateY(rot)
    v71Bridges.add(deck, '#f0dcb5', x, 1.18, z)
    const arch = new TorusGeometry(0.9, 0.14, 8, 22, Math.PI)
    arch.rotateX(Math.PI)
    arch.rotateY(Math.PI / 2 + rot)
    v71Bridges.add(arch, '#d8c69c', x, 1.04, z)
    for (const side of [-1, 1]) {
      const rail = new BoxGeometry(0.1, 0.1, 2.25)
      rail.rotateY(rot)
      v71Bridges.add(rail, '#d8c69c', x + Math.cos(rot) * side * 0.54, 1.58, z - Math.sin(rot) * side * 0.54)
      for (const dz of [-0.8, 0.8]) {
        v71Bridges.add(new BoxGeometry(0.1, 0.34, 0.1), '#d8c69c', x + Math.sin(rot) * dz, 1.36, z + Math.cos(rot) * dz)
      }
    }
  }
  v71Bridges.flush(root, undefined, 'bridge', false)

  // Bank planting and low water life follow the same sampled centreline.
  // Everything stays below roofline and clear of the plot entrances.
  const v49BankLife = new BatchBuilder()
  const v49Stone = new DodecahedronGeometry(0.34, 0)
  const v49ReedStem = new CylinderGeometry(0.035, 0.05, 0.66, 6)
  const v49ReedTip = new ConeGeometry(0.07, 0.22, 6)
  const v49LilyPad = new CylinderGeometry(0.27, 0.3, 0.05, 10)
  const v49Flower = new SphereGeometry(0.13, 6, 5)
  const v49Samples = v49StreamCurve.getSpacedPoints(46)
  v49Samples.forEach((pt, i) => {
    const prev = v49Samples[Math.max(0, i - 1)]
    const next = v49Samples[Math.min(v49Samples.length - 1, i + 1)]
    const dx = next.x - prev.x
    const dz = next.z - prev.z
    const len = Math.hypot(dx, dz) || 1
    const nx = -dz / len
    const nz = dx / len
    for (const side of [-1, 1]) {
      const sx = pt.x + nx * side * 1.72
      const sz = pt.z + nz * side * 1.72
      const stone = v49Stone.clone()
      stone.scale(1.3 + (i % 3) * 0.16, 0.42, 0.85)
      v49BankLife.add(
        stone,
        i % 3 === 0 ? '#efe3c9' : '#d9c8a2',
        sx,
        1.02,
        sz,
      )
      if (i % 3 === 1) {
        v49BankLife.add(v49ReedStem, '#7fa86b', sx - side * 0.2, 1.34, sz)
        v49BankLife.add(v49ReedTip, '#5f9361', sx - side * 0.2, 1.76, sz)
      }
      if (i % 4 === 2) {
        const px = pt.x + nx * side * 0.58
        const pz = pt.z + nz * side * 0.58
        v49BankLife.add(v49LilyPad, '#6ca865', px, 1.04, pz)
        v49BankLife.add(v49Flower, i % 8 === 2 ? '#fff4d2' : '#f3a6c4', px, 1.14, pz)
      }
      if (i % 5 === 0) {
        for (let j = 0; j < 3; j++) {
          const angle = (j / 3) * Math.PI * 2
          v49BankLife.add(
            v49Flower,
            j === 0 ? '#ffd166' : '#ff8fa3',
            sx + side * 0.22 + Math.cos(angle) * 0.3,
            1.12,
            sz - side * 0.2 + Math.sin(angle) * 0.26,
          )
        }
      }
    }
  })
  for (const [dx, dz] of [[-9.6, 5.0], [-2.6, 3.8], [9.6, 5.0]] as const) {
    v49BankLife.add(new SphereGeometry(0.26, 10, 8), '#fff9e9', dx, 1.12, dz)
    v49BankLife.add(new SphereGeometry(0.14, 8, 6), '#fff9e9', dx + 0.24, 1.34, dz - 0.06)
    v49BankLife.add(new ConeGeometry(0.05, 0.12, 6), '#e8a23d', dx + 0.37, 1.32, dz - 0.06)
  }
  for (const [fx, fz] of [[-6.4, 6.4], [3.4, 4.2], [11.6, 4.8]] as const) {
    const fish = new SphereGeometry(0.18, 8, 6)
    fish.scale(1.35, 0.6, 0.65)
    v49BankLife.add(fish, '#f5b46b', fx, 1.02, fz)
    const tail = new ConeGeometry(0.09, 0.22, 4)
    tail.rotateZ(Math.PI / 2)
    v49BankLife.add(tail, '#e99756', fx - 0.28, 1.02, fz)
  }
  for (const [bx, bz, color] of [
    [-11.2, 4.6, '#ffd166'], [-7.2, 5.8, '#f2a6bd'], [-3.2, 4.0, '#ffd166'],
    [3.2, 4.0, '#f2a6bd'], [7.2, 5.8, '#ffd166'], [11.2, 4.6, '#f2a6bd'],
  ] as const) {
    const wing = new SphereGeometry(0.15, 6, 4)
    wing.scale(1.15, 0.45, 0.35)
    for (const side of [-1, 1]) {
      v49BankLife.add(wing, color, bx + side * 0.14, 1.52, bz)
    }
    v49BankLife.add(new SphereGeometry(0.06, 6, 5), '#6f9ec4', bx, 1.53, bz + 0.04)
  }
  v49BankLife.flush(root, undefined, 'stream-ecology', false)
  addAnimal(root, 'deer', -12.8, 3.2, 1.18)
  addAnimal(root, 'rabbit', -8.4, 5.4, 1.05)
  addAnimal(root, 'deer', 12.8, 3.2, 1.15)
  addAnimal(root, 'rabbit', 8.4, 5.4, 1.0)

  // A second deer and two rabbits sit at the far bank edge, away from the
  // plaza sightline and outside the subject plot entrances.
  addAnimal(root, 'deer', -7.6, -3.4, 1.05)
  addAnimal(root, 'rabbit', -2.2, 4.2, 0.92)
  addAnimal(root, 'rabbit', 12.4, 9.6, 0.88)

  // v34 foreground ecology: low planted bands on the near lawn and along the
  // creek edge, kept away from the plaza, the keep door and subject labels.
  const v34Ecology = new BatchBuilder()
  const v34FlowerGeometry = new SphereGeometry(0.16, 6, 5)
  const v34PebbleGeometry = new DodecahedronGeometry(0.16, 0)
  const flowerColors = ['#ff8fa3', '#ffd166', '#f6f1ff', '#b9a5e8']
  for (const [cx, cz] of [[-3.0, 11.8], [1.4, 11.6], [4.6, 11.4]] as const) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      const radius = 0.34 + ((i * 3) % 4) * 0.14
      v34Ecology.add(
        v34FlowerGeometry,
        flowerColors[i % flowerColors.length],
        cx + Math.cos(a) * radius,
        0.96,
        cz + Math.sin(a) * radius,
      )
      if (i % 4 === 0) {
        v34Ecology.add(
          v34PebbleGeometry,
          '#b9ab93',
          cx + Math.cos(a) * (radius + 0.2),
          1.0,
          cz + Math.sin(a) * (radius + 0.2),
        )
      }
    }
    addShrub(v34Ecology, cx + 0.8, cz - 0.4, 0.72, Math.round(cx * 3 + cz))
  }
  v34Ecology.flush(root, undefined, 'flower', false)

  // v53: denser stone, grass and flower clusters trace both stream banks.
  const v53Banks = new BatchBuilder()
  const v53Stone = new DodecahedronGeometry(0.25, 0)
  const v53Grass = new ConeGeometry(0.05, 0.5, 5)
  const v53Flower = new SphereGeometry(0.15, 6, 5)
  const v53Samples = v49StreamCurve.getSpacedPoints(38)
  v53Samples.forEach((pt, i) => {
    const prev = v53Samples[Math.max(0, i - 1)]
    const next = v53Samples[Math.min(v53Samples.length - 1, i + 1)]
    const dx = next.x - prev.x
    const dz = next.z - prev.z
    const len = Math.hypot(dx, dz) || 1
    const nx = -dz / len
    const nz = dx / len
    for (const side of [-1, 1]) {
      const bx = pt.x + nx * side * (2.05 + (i % 3) * 0.14)
      const bz = pt.z + nz * side * (2.05 + (i % 3) * 0.14)
      v53Banks.add(v53Stone, i % 2 ? '#efe3c9' : '#c9b99a', bx, 1.01, bz)
      if (i % 2 === 0) {
        const blade = v53Grass.clone()
        blade.rotateZ(side * 0.18)
        v53Banks.add(blade, '#6fa36a', bx - side * 0.22, 1.25, bz)
      }
      for (let j = 0; j < 3; j++) {
        const angle = (j / 3) * Math.PI * 2 + i
        v53Banks.add(
          v53Flower,
          j === 0 ? '#ffd166' : j === 1 ? '#ff8fa3' : '#f6f1ff',
          bx + Math.cos(angle) * 0.3,
          1.14,
          bz + Math.sin(angle) * 0.26,
        )
      }
    }
  })
  v53Banks.flush(root, undefined, 'flower', false)

  // v58: dense layered planting and a clear waterfall on the visible
  // midground side of the stream. Bounded per-clusters keep the 20-mount
  // test near its existing budget while reading as a valley from the camera.
  const v58Valley = new BatchBuilder()
  const v58Blossom = new SphereGeometry(0.18, 6, 5)
  const v58Flower = new SphereGeometry(0.12, 6, 5)
  const v58Rock = new DodecahedronGeometry(0.3, 0)
  const v58Conifer = new ConeGeometry(0.55, 1.1, 7)
  // Tall blossom groves frame the stream without entering the plot discs.
  for (const [tx, tz, seed] of [
    [-19.2, 5.8, 111], [-17.4, 8.2, 112], [-15.8, 9.4, 113],
    [-13.6, 10.4, 114], [-11.8, 11.2, 115], [-8.6, 11.0, 116],
    [-6.6, 10.2, 104], [-4.8, 10.4, 105], [-2.8, 11.4, 117],
    [2.8, 11.4, 118], [4.4, 10.6, 106], [6.6, 10.2, 107],
    [8.6, 11.0, 119], [11.8, 11.2, 120], [13.6, 10.4, 121],
    [15.8, 9.4, 122], [17.4, 6.0, 110], [19.2, 5.8, 123],
  ] as const) {
    batchTree(v58Valley, tx, tz, 1.18, seed)
    for (let i = 0; i < 5; i++) {
      const angle = (i / 5) * Math.PI * 2
      addShrub(v58Valley, tx + Math.cos(angle) * 0.9, tz + Math.sin(angle) * 0.7, 0.7, seed + i)
      v58Valley.add(v58Blossom, i % 2 ? '#f3a6c4' : '#ffd166', tx + Math.cos(angle) * 1.3, 2.15, tz + Math.sin(angle) * 1.0)
    }
  }
  // A stepped rock shelf and a bright sheet of water make the valley's
  // waterfall legible at panorama scale; foam feeds into the stream curve.
  // The stepped sheets were merged into pale vertical slabs from the default
  // camera, so only small foam bands are kept near the stream surface.
  for (const [fx, fz] of [[-10.8, -6.8], [11.2, -7.2]] as const) {
    for (let i = 0; i < 5; i++) {
      const rock = v58Rock.clone()
      rock.scale(1.3 + i * 0.12, 0.55, 0.9)
      v58Valley.add(rock, i % 2 ? '#b7a98d' : '#d3c1a0', fx, 1.1 + i * 0.62, fz + i * 0.3)
    }
    for (let i = 0; i < 3; i++) {
      const foam = new BoxGeometry(0.9 + i * 0.12, 0.06, 0.16)
      v58Valley.add(foam, '#b7e8f2', fx, 1.05 + i * 0.02, fz + 0.45 + i * 0.45)
    }
    for (let i = 0; i < 4; i++) {
      v58Valley.add(v58Blossom, '#eafbff', fx + (i - 1.5) * 0.4, 1.2, fz + 1.5 + i * 0.25)
    }
  }
  // Layered conifers and flower beds bridge the gaps between groves and
  // the river, so the valley reads dense rather than as isolated trees.
  for (const [cx, cz] of [[-18.6, 1.2], [-16.2, 3.8], [16.6, 1.8], [18.4, 4.2]] as const) {
    for (let i = 0; i < 4; i++) {
      v58Valley.add(v58Conifer, i % 2 ? '#4f8c65' : '#3f7759', cx + (i - 1.5) * 0.7, 1.6 + (i % 2) * 0.45, cz + (i % 2) * 0.45)
    }
  }
  for (const [bx, bz] of [[-8.4, 8.8], [-2.4, 10.8], [2.6, 10.8], [8.8, 8.8]] as const) {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2
      v58Valley.add(v58Flower, i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? '#ff8fa3' : '#f6f1ff', bx + Math.cos(a) * 0.6, 1.42, bz + Math.sin(a) * 0.5)
    }
  }
  v58Valley.flush(root, undefined, 'tree', false)

  // v71: bounded extra blossom/conifer/flower/rock bands fill the visible
  // gaps in the camera band. Counts stay small because this landscape is
  // cached once per spread and cloned for every scene mount.
  const v71Ecology = new BatchBuilder()
  for (const [cx, cz, seed] of [
    [-15.2, 0.4, 301], [-12.6, 8.4, 302], [-6.4, 10.2, 303],
    [5.6, 10.2, 304], [12.8, 8.2, 305], [15.2, 0.2, 306],
  ] as const) {
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2 + seed
      const tx = cx + Math.cos(angle) * 1.35
      const tz = cz + Math.sin(angle) * 1.05
      if (i % 2 === 0) batchTree(v71Ecology, tx, tz, 0.92, seed + i)
      else v71Ecology.add(v58Conifer, '#3f7759', tx, 1.5, tz)
      v71Ecology.add(v58Blossom, i % 2 ? '#f3a6c4' : '#ffd166', tx + 0.35, 1.9, tz)
      v71Ecology.add(v58Flower, '#ff8fa3', tx - 0.3, 1.16, tz + 0.25)
      v71Ecology.add(v58Rock, '#b5a78c', tx + 0.6, 1.05, tz - 0.3)
    }
  }
  v71Ecology.flush(root, undefined, 'tree', false)

  // The falling sheet joins the existing waterfall family so taps keep the
  // established non-pickable scenery behaviour.
  for (const [fx, fz] of [[-10.8, -6.8], [11.2, -7.2]] as const) {
    addFallingWater(root, fx, 4.4, 1.2, fz + 0.5)
  }
  addV63Waterfall(root)

  // Larger companion animal groups near the stream read clearly from the
  // default camera; all still use the stable 'animal' userData family.
  for (const [ax, az, scale] of [
    [-15.0, 9.2, 1.55], [-13.8, 10.2, 1.1], [-12.6, 9.4, 1.1],
    [11.8, 9.2, 1.5], [9.8, 10.2, 1.1], [8.6, 9.4, 1.1],
  ] as const) {
    addAnimal(root, 'deer', ax, az, scale)
    addAnimal(root, 'rabbit', ax + 1.1, az + 0.7, scale * 0.65)
  }

  const v34Trees = new BatchBuilder()
  for (const [x, z, scale] of [
    [-12.6, 4.2, 0.78], [12.4, 4.0, 0.76],
  ] as const) {
    batchTree(v34Trees, x, z, scale, Math.round((x + 20) * 2 + z))
  }

  // Flowering groves and shrubs cluster along both banks and the plaza edge.
  // They join the same tree/flower batches rather than adding draw calls.
  for (const [tx, tz, seed] of [
    [-13.0, 2.4, 70], [-8.8, 7.4, 71], [-6.0, 7.8, 72], [-3.4, 7.4, 73],
    [3.4, 7.4, 74], [6.0, 7.8, 75], [8.8, 7.4, 76], [13.0, 2.4, 77],
    [-5.2, -3.0, 78], [5.2, -3.0, 79],
  ] as const) {
    batchTree(v34Trees, tx, tz, 0.88, seed)
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + seed
      addShrub(v34Trees, tx + Math.cos(angle) * 0.78, tz + Math.sin(angle) * 0.6, 0.52, seed + i)
    }
  }
  v34Trees.flush(root, undefined, 'tree')

  const v34BankLife = new BatchBuilder()
  const v34Blossom = new SphereGeometry(0.14, 6, 5)
  for (const [cx, cz] of [[-8.8, 7.4], [-6.0, 7.8], [-3.4, 7.4], [3.4, 7.4], [6.0, 7.8], [8.8, 7.4]] as const) {
    for (let i = 0; i < 10; i++) {
      const angle = (i / 10) * Math.PI * 2
      const radius = 0.52 + (i % 3) * 0.14
      v34BankLife.add(
        v34Blossom,
        i % 3 === 0 ? '#ffd166' : i % 3 === 1 ? '#ff8fa3' : '#f6f1ff',
        cx + Math.cos(angle) * radius,
        1.16,
        cz + Math.sin(angle) * radius,
      )
    }
  }
  v34BankLife.flush(root, undefined, 'flower', false)

  // Foreground companions from the reference: rabbit, deer and fox.
  addMesh(root, new SphereGeometry(0.32, 8, 6), '#fff6e8', 'animal', -4.4, 0.4, 5.0)
  addMesh(root, new SphereGeometry(0.18, 8, 6), '#fff6e8', 'animal', -4.4, 0.66, 5.25)
  addMesh(root, new SphereGeometry(0.28, 8, 6), '#d88a5a', 'animal', 4.8, 0.36, 4.8)
  addMesh(root, new SphereGeometry(0.2, 8, 6), '#e8a06b', 'animal', -12.5, 0.34, 3.2)
  addMesh(root, new SphereGeometry(0.14, 8, 6), '#e8a06b', 'animal', -12.5, 0.56, 3.38)
  for (const [x, z, c] of [
    [-8.6, 4.0, '#fff6e8'],
    [8.8, 3.4, '#e8a06b'],
    [-1.4, 4.4, '#fff6e8'],
  ] as const) {
    addMesh(root, new SphereGeometry(0.22, 8, 6), c, 'animal', x, 0.38, z)
    addMesh(root, new SphereGeometry(0.14, 8, 6), c, 'animal', x + 0.12, 0.6, z)
  }
}
/**
 * A lumpy crown: an icosphere pushed out by a seeded hash so the silhouette
 * reads as foliage rather than a smooth plastic ball.
 */
function crownGeometry(radius: number, detail = 1): BufferGeometry {
  const geometry = new IcosahedronGeometry(radius, detail)
  const position = geometry.getAttribute('position')
  const v = new Vector3()
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i)
    const n = Math.sin(v.x * 9.1 + v.y * 7.3) * Math.cos(v.z * 8.7 - v.y * 5.1)
    v.multiplyScalar(1 + n * 0.14)
    v.y *= 0.88
    position.setXYZ(i, v.x, v.y, v.z)
  }
  geometry.computeVertexNormals()
  return geometry
}

const CROWN_CACHE = new Map<string, BufferGeometry>()
function crown(radius: number): BufferGeometry {
  const key = radius.toFixed(2)
  let geometry = CROWN_CACHE.get(key)
  if (!geometry) {
    geometry = crownGeometry(radius)
    CROWN_CACHE.set(key, geometry)
  }
  return geometry
}

/** Same silhouette as addTree, collected into a per-colour batch. */
function batchTree(batch: BatchBuilder, x: number, z: number, scale: number, seed: number): void {
  const trunkGeometry = new CylinderGeometry(0.09 * scale, 0.15 * scale, 0.85 * scale, 6)
  batch.add(trunkGeometry, '#7d5a3c', x, 0.4 * scale, z)
  const kind = seed % 5
  if (kind === 1 || (seed % 3 === 1 && z < -5)) {
    for (let layer = 0; layer < 3; layer++) {
      batch.add(
        new ConeGeometry((0.68 - layer * 0.13) * scale, 0.8 * scale, 9),
        layer === 2 ? '#5fa36a' : seed % 2 === 0 ? '#4f8c65' : '#3f7759',
        x,
        (0.85 + layer * 0.42) * scale,
        z,
      )
    }
    return
  }
  const palette =
    kind === 0
      ? ['#f3a6c4', '#f7bcd2', '#ea8fb4']
      : kind === 2
        ? ['#79b96d', '#8cc978', '#6aae62']
        : kind === 3
          ? ['#5f9f5c', '#74b06a', '#548f55']
          : ['#82b96f', '#96c77e', '#74ad66']
  const blobs: Array<[number, number, number, number]> = [
    [0, 1.18, 0, 0.56],
    [-0.3, 1.02, 0.12, 0.4],
    [0.3, 1.06, -0.1, 0.42],
    [0.04, 1.46, 0.06, 0.36],
    [-0.12, 1.24, -0.3, 0.34],
  ]
  blobs.forEach(([dx, dy, dz, r], i) => {
    batch.add(
      crownGeometry(r * scale),
      palette[i % palette.length],
      x + dx * scale,
      dy * scale,
      z + dz * scale,
    )
  })
}

function addTree(parent: Group, x: number, z: number, scale: number, seed: number): void {
  const trunk = addMesh(
    parent,
    new CylinderGeometry(0.09 * scale, 0.15 * scale, 0.85 * scale, 6),
    '#7d5a3c',
    'tree-trunk',
    x,
    0.4 * scale,
    z,
  )
  trunk.castShadow = true
  const kind = seed % 5
  if (kind === 1 || (seed % 3 === 1 && z < -5)) {
    // Layered conifers fill the rear slopes.
    for (let layer = 0; layer < 3; layer++) {
      const cone = addMesh(
        parent,
        new ConeGeometry((0.68 - layer * 0.13) * scale, 0.8 * scale, 9),
        layer === 2 ? '#5fa36a' : seed % 2 === 0 ? '#4f8c65' : '#3f7759',
        'tree',
        x,
        (0.85 + layer * 0.42) * scale,
        z,
      )
      cone.castShadow = true
    }
    return
  }
  const palette =
    kind === 0
      ? ['#f3a6c4', '#f7bcd2', '#ea8fb4']
      : kind === 2
        ? ['#79b96d', '#8cc978', '#6aae62']
        : kind === 3
          ? ['#5f9f5c', '#74b06a', '#548f55']
          : ['#82b96f', '#96c77e', '#74ad66']
  const blobs: Array<[number, number, number, number]> = [
    [0, 1.18, 0, 0.56],
    [-0.3, 1.02, 0.12, 0.4],
    [0.3, 1.06, -0.1, 0.42],
    [0.04, 1.46, 0.06, 0.36],
    [-0.12, 1.24, -0.3, 0.34],
  ]
  blobs.forEach(([dx, dy, dz, r], i) => {
    const leaf = addMesh(
      parent,
      crown(r * scale),
      palette[i % palette.length],
      'tree',
      x + dx * scale,
      dy * scale,
      z + dz * scale,
    )
    leaf.castShadow = true
    leaf.receiveShadow = true
    applyTreeWind(leaf)
  })
}

/**
 * A plaster-and-timber annex placed to the rear/side of a subject building.
 * These low wings create the courtyard/street density of the reference
 * without changing the tower's front entry or its stable plot anchor.
 */
function addCourtyardAnnex(group: Group, theme: string, subject: string, stage: number): void {
  if (stage < 3) return
  const count = stage >= 5 ? 3 : stage >= 4 ? 2 : 1
  const bays: Array<[number, number, number, number]> = [
    [-2.15, -0.75, 1.25, 0.8],
    [2.15, -0.75, 1.25, 0.8],
    [-1.5, -2.15, 1.0, 0.55],
  ]
  const stone = '#f0dcb5'
  const wood = '#a97b4c'
  for (let i = 0; i < count; i++) {
    const [x, z, w, h] = bays[i]
    const annex = new Group()
    annex.userData.type = 'subject-annex'
    annex.position.set(x, 0, z)
    addMesh(annex, new BoxGeometry(w, h, 0.9), stone, 'building', 0, 0.5 + h / 2, 0, subject)
    const roof = addMesh(annex, new ConeGeometry(w * 0.8, 0.48, 4), theme, 'roof', 0, 0.82 + h, 0)
    roof.rotation.y = Math.PI / 4
    addMesh(annex, new BoxGeometry(0.28, 0.42, 0.06), wood, 'door', 0, 0.72, 0.49, subject)
    for (const dx of [-w * 0.3, w * 0.3]) {
      addMesh(annex, new BoxGeometry(0.17, 0.24, 0.05), '#ffe6a0', 'window-light', dx, 0.9 + h * 0.25, 0.49)
    }
    // A low garden wall and a pair of corner posts visually connect the
    // annex to the main plot, producing a legible courtyard silhouette.
    addMesh(annex, new BoxGeometry(w + 0.5, 0.26, 0.16), '#c2ad84', 'garden-wall', 0, 0.62, 0.78)
    for (const dx of [-w * 0.5 - 0.17, w * 0.5 + 0.17]) {
      addMesh(annex, new CylinderGeometry(0.09, 0.11, 0.62, 8), '#c2ad84', 'garden-post', dx, 0.86, 0.78)
    }
    group.add(annex)
  }
}

/** One repeated leafy shrub, collected into the landscape colour batch. */
function addShrub(batch: BatchBuilder, x: number, z: number, scale: number, seed: number): void {
  batch.add(new CylinderGeometry(0.04 * scale, 0.07 * scale, 0.28 * scale, 5), '#7d5a3c', x, 0.16 * scale, z)
  const colors = seed % 3 === 0
    ? ['#5ea15a', '#6db267', '#4f8c53']
    : seed % 3 === 1
      ? ['#6aa85f', '#7cbb6d', '#589755']
      : ['#77b169', '#88c176', '#619d5d']
  const blobs: Array<[number, number, number, number]> = [
    [0, 0.48, 0, 0.32],
    [-0.22, 0.4, 0.08, 0.24],
    [0.2, 0.42, -0.05, 0.25],
  ]
  blobs.forEach(([dx, dy, dz, r], i) => {
    batch.add(crownGeometry(r * scale, 0), colors[i], x + dx * scale, dy * scale, z + dz * scale)
  })
}

function addThemeFacades(parent: Group, subject: string, theme: string, x: number, z: number, scale: number): void {
  const facade = new Group()
  facade.userData.type = 'theme-facade'
  facade.position.set(x, 0, z)
  const gold = '#f6d477'
  const cream = '#fff3d2'
  const dark = darkenColor(theme, 0.62)
  addMesh(facade, new BoxGeometry(1.2, 0.72, 0.1), dark, 'theme-facade-back', 0, 1.25 * scale, 0.48 * scale)
  addMesh(facade, new BoxGeometry(1.08, 0.6, 0.04), cream, 'theme-facade-face', 0, 1.25 * scale, 0.55 * scale)
  addMesh(facade, new BoxGeometry(1.2, 0.06, 0.06), gold, 'theme-facade-rail', 0, 1.58 * scale, 0.6 * scale)
  switch (subject) {
    case 'chinese': {
      addMesh(facade, new BoxGeometry(0.72, 0.38, 0.04), '#b94747', 'theme-facade', 0, 1.25 * scale, 0.6 * scale)
      for (const dx of [-0.42, 0.42]) addMesh(facade, new CylinderGeometry(0.035, 0.035, 0.46, 8), '#7d4d2a', 'theme-facade', dx, 1.25 * scale, 0.6 * scale)
      break
    }
    case 'mathematics':
    case 'math': {
      addMesh(facade, new TorusGeometry(0.18, 0.04, 8, 18, Math.PI), gold, 'theme-facade', 0, 1.3 * scale, 0.6 * scale)
      for (const dx of [-0.18, 0.18]) addMesh(facade, new BoxGeometry(0.055, 0.32, 0.05), gold, 'theme-facade', dx, 1.12 * scale, 0.6 * scale)
      break
    }
    case 'english': {
      for (const dx of [-0.24, 0, 0.24]) addMesh(facade, new BoxGeometry(0.13, 0.26, 0.04), gold, 'theme-facade', dx, 1.25 * scale, 0.6 * scale)
      break
    }
    case 'ethics_law':
    case 'politics': {
      addMesh(facade, new BoxGeometry(0.7, 0.04, 0.04), gold, 'theme-facade', 0, 1.4 * scale, 0.6 * scale)
      for (const dx of [-0.35, 0.35]) addMesh(facade, new CylinderGeometry(0.11, 0.11, 0.02, 14), gold, 'theme-facade', dx, 1.16 * scale, 0.6 * scale)
      break
    }
    case 'art': {
      addMesh(facade, new CylinderGeometry(0.23, 0.23, 0.03, 18), '#f6dfb8', 'theme-facade', 0, 1.25 * scale, 0.6 * scale).rotation.x = Math.PI / 2
      for (const [dx, dy, c] of [[-0.12, 0.05, '#f28787'], [0.03, 0.13, '#f2c94c'], [0.13, -0.06, '#74b9e8']] as const) addMesh(facade, new SphereGeometry(0.05, 8, 6), c, 'theme-facade', dx, 1.25 * scale + dy, 0.65 * scale)
      break
    }
    case 'pe_health':
    case 'physical_education': {
      addMesh(facade, new SphereGeometry(0.18, 12, 10), '#f4f0df', 'theme-facade', 0, 1.25 * scale, 0.6 * scale)
      break
    }
    case 'personal_social': {
      addMesh(facade, new SphereGeometry(0.18, 14, 10), '#74b9e8', 'theme-facade', 0, 1.25 * scale, 0.6 * scale)
      addMesh(facade, new TorusGeometry(0.24, 0.02, 8, 18), gold, 'theme-facade', 0, 1.25 * scale, 0.63 * scale).rotation.y = Math.PI / 5
      break
    }
    case 'information_technology':
    case 'computing': {
      addMesh(facade, new BoxGeometry(0.56, 0.28, 0.04), '#243d55', 'theme-facade', 0, 1.25 * scale, 0.6 * scale)
      addMesh(facade, new BoxGeometry(0.4, 0.16, 0.03), theme, 'theme-facade', 0, 1.25 * scale, 0.64 * scale)
      break
    }
    default:
      addMesh(facade, new OctahedronGeometry(0.18, 0), theme, 'theme-facade', 0, 1.25 * scale, 0.6 * scale)
  }
  parent.add(facade)
}

/**
 * v63: final skyline pass on the knowledge hall. Every part is real geometry,
 * batched by colour where repeated, and stays inside the keep footprint so
 * the subject plots in front of it remain unobstructed.
 */
function addV63HallDetail(group: Group): void {
  const gold = '#f6d37a'
  const ivory = '#fff8df'
  const blue = '#2c5fc4'
  const blueDeep = '#17418b'
  const hall = new BatchBuilder()

  // Layered front terraces and a broad staircase land the silhouette on the
  // plaza instead of leaving the hall floating above the mound.
  for (const [y, width, depth, z] of [
    [0.98, 11.6, 1.15, 3.35],
    [1.32, 10.2, 0.95, 3.05],
    [1.68, 8.8, 0.8, 2.72],
  ] as const) {
    hall.add(new BoxGeometry(width, 0.18, depth), '#e8d7ae', 0, y, z)
    hall.add(new BoxGeometry(width + 0.16, 0.06, depth + 0.12), gold, 0, y + 0.12, z)
  }
  for (let i = 0; i < 7; i++) {
    hall.add(new BoxGeometry(4.6 - i * 0.18, 0.14, 0.42), ivory, 0, 1.1 + i * 0.16, 4.25 - i * 0.36)
    const treadTrim = new BoxGeometry(4.3 - i * 0.18, 0.04, 0.08)
    hall.add(treadTrim, gold, 0, 1.19 + i * 0.16, 4.42 - i * 0.36)
  }
  for (const side of [-1, 1]) {
    const balustrade = new BoxGeometry(0.12, 0.12, 3.0)
    balustrade.rotateY(side * 0.08)
    hall.add(balustrade, gold, side * 2.65, 2.05, 3.1)
    for (const rz of [1.9, 2.7, 3.5, 4.1]) {
      hall.add(new CylinderGeometry(0.07, 0.09, 0.62, 8), ivory, side * 2.65, 1.72, rz)
      hall.add(new SphereGeometry(0.13, 8, 6), '#ffe6a0', side * 2.65, 2.08, rz)
    }
  }
  hall.flush(group, undefined, 'stairs', false)

  // Four unequal turrets vary the roofline; their arched windows repeat on
  // two storeys so they read as inhabited towers from the panorama camera.
  const towers = new BatchBuilder()
  const windows = new BatchBuilder()
  for (const [towerIndex, [x, z, radius, height, sides]] of [
    [-6.1, -1.6, 0.56, 5.2, 10],
    [6.05, -1.35, 0.48, 4.4, 8],
    [-4.4, -4.4, 0.42, 3.6, 6],
    [4.35, -4.1, 0.5, 4.0, 12],
  ].entries()) {
    const baseY = 2.2
    towers.add(new CylinderGeometry(radius * 1.16, radius * 1.3, 0.5, sides), ivory, x, baseY + 0.25, z)
    towers.add(new CylinderGeometry(radius, radius * 1.1, height, sides), ivory, x, baseY + height / 2 + 0.5, z)
    towers.add(new CylinderGeometry(radius * 1.18, radius * 1.18, 0.14, sides), gold, x, baseY + height * 0.56, z)
    const cap = new ConeGeometry(radius * 1.42, height * 0.42, sides)
    cap.rotateY(Math.PI / sides)
    towers.add(cap, sides === 6 ? gold : towerIndex % 2 === 0 ? blue : blueDeep, x, baseY + height + 0.72, z)
    towers.add(new SphereGeometry(0.11, 8, 6), '#dff4f7', x, baseY + height + 1.04, z)
    for (const wy of [baseY + height * 0.36, baseY + height * 0.72]) {
      windows.add(new BoxGeometry(radius * 0.55, 0.52, 0.06), '#ffe9ad', x, wy, z + radius * 1.03)
      const arch = new TorusGeometry(radius * 0.3, 0.045, 6, 14, Math.PI)
      windows.add(arch, gold, x, wy + 0.27, z + radius * 1.08)
    }
  }
  towers.flush(group, undefined, 'central-turret', false)
  windows.flush(group, undefined, 'central-window', false)

  // A large glowing blue crystal/book is the focal point above the hall.
  // Real emissive geometry keeps the glow tied to the WebGL scene.
  const focal = new BatchBuilder()
  const openPage = new BoxGeometry(1.75, 0.18, 1.1)
  openPage.rotateZ(-0.22)
  focal.add(openPage, ivory, -0.95, 15.4, 2.0)
  const otherPage = new BoxGeometry(1.75, 0.18, 1.1)
  otherPage.rotateZ(0.22)
  focal.add(otherPage, ivory, 0.95, 15.4, 2.0)
  focal.add(new BoxGeometry(0.2, 0.3, 1.3), gold, 0, 15.42, 2.04)
  const ring = new TorusGeometry(1.5, 0.09, 10, 32)
  focal.add(ring, gold, 0, 16.5, 2.08)
  const innerRing = new TorusGeometry(1.14, 0.06, 8, 28)
  focal.add(innerRing, blue, 0, 16.5, 2.12)
  for (const side of [-1, 1]) {
    const wing = new ConeGeometry(0.24, 0.84, 8)
    wing.rotateZ(side * -0.6)
    focal.add(wing, '#ffe9ad', side * 1.42, 16.3, 2.06)
  }
  focal.add(new TorusGeometry(0.9, 0.08, 8, 24), blue, 0, 16.5, 2.14)
  focal.flush(group, undefined, 'hero-book', false)
  const crystal = addMesh(group, new OctahedronGeometry(1.05, 0), '#7ed7f5', 'hero-crystal', 0, 16.5, 2.1)
  crystal.scale.set(1, 1.45, 0.65)
  crystal.castShadow = false
  const crystalTip = addMesh(group, new ConeGeometry(0.24, 0.7, 8), '#dff4f7', 'hero-crystal', 0, 17.95, 2.1)
  crystalTip.castShadow = false
  const crystalHalo = new BatchBuilder()
  crystalHalo.add(new TorusGeometry(1.32, 0.07, 8, 28), gold, 0, 16.5, 2.16)
  for (const [dx, dy] of [[-1.15, 0.75], [1.15, 0.75], [0, -1.2]] as const) {
    crystalHalo.add(new OctahedronGeometry(0.16, 0), '#8fe0ff', dx, 16.5 + dy, 2.18)
  }
  crystalHalo.flush(group, undefined, 'hero-crystal', false)
}

/** Large knowledge-hall silhouette that makes the central castle unmistakable. */
function addHeroKnowledgeHall(group: Group, stage: CastleStage): void {
  if (stage < 2) return
  const civic = new BatchBuilder()
  const stone = '#e9d8b5'
  const timber = '#9b7047'
  const glass = '#7bc9e8'
  const gold = '#d8ad63'
  if (stage === 2) {
    civic.add(new CylinderGeometry(0.08, 0.1, 2.1, 8), timber, 0, 4.9, 5.4)
    civic.add(new BoxGeometry(1.7, 0.52, 0.12), stone, 0, 5.7, 5.4)
  } else if (stage === 3) {
    for (const side of [-1, 1]) {
      civic.add(new CylinderGeometry(0.09, 0.11, 2.0, 8), timber, side * 0.7, 4.9, 5.4)
    }
    civic.add(new BoxGeometry(1.9, 0.18, 1.3), stone, 0, 5.95, 5.4)
    civic.add(new BoxGeometry(1.5, 0.45, 0.1), stone, 0, 6.25, 5.9)
  } else {
    for (const side of [-1, 1]) {
      civic.add(new CylinderGeometry(0.12, 0.15, 2.8, 10), stone, side * 0.95, 5.1, 5.4)
      civic.add(new SphereGeometry(0.22, 10, 8), glass, side * 0.95, 6.62, 5.4)
    }
    civic.add(new BoxGeometry(2.4, 0.24, 1.5), stone, 0, 6.55, 5.4)
    civic.add(new TorusGeometry(0.72, 0.075, 8, 20, Math.PI), gold, 0, 6.72, 5.85)
  }
  civic.flush(group, undefined, 'hero-crest', false)
}

/**
 * High-contrast roof crests for the eight featured/named plots. These reuse
 * the subject geometry vocabulary, sit within the existing plot footprint,
 * and are batched into the subject-tagged plot group.
 */
function addSubjectRoofCrest(group: Group, subject: string, theme: string, stage: number): void {
  if (!FEATURED_SUBJECTS.includes(subject) || stage < 3) return
  const crest = new BatchBuilder()
  const gold = '#f6d477'
  const cream = '#fff3d2'
  const dark = darkenColor(theme, 0.5)
  const y = 5.05
  const z = 0.9
  const add = (geometry: BufferGeometry, color: string, dx: number, dy: number, dz = 0): void => {
    crest.add(geometry, color, dx, y + dy, z + dz)
  }
  const pennant = new BoxGeometry(0.28, 0.2, 0.05)
  pennant.rotateY(0.2)

  switch (subject) {
    case 'chinese': {
      const eave = new BoxGeometry(1.4, 0.1, 0.36)
      eave.rotateZ(0.08)
      add(eave, '#b94747', 0, 0)
      add(new ConeGeometry(0.45, 0.7, 4), theme, 0, 0.46)
      add(new SphereGeometry(0.11, 8, 6), gold, 0, 0.92)
      break
    }
    case 'mathematics':
    case 'math': {
      const protractor = new TorusGeometry(0.46, 0.07, 6, 20, Math.PI)
      protractor.rotateZ(Math.PI)
      add(protractor, gold, 0, 0)
      add(new OctahedronGeometry(0.25, 0), '#74b9e8', 0, 0.35)
      break
    }
    case 'english': {
      const book = new BoxGeometry(1.1, 0.1, 0.36)
      book.rotateZ(0.12)
      add(book, cream, 0, 0)
      add(new ConeGeometry(0.28, 0.52, 8), theme, 0, 0.42)
      break
    }
    case 'ethics_law':
    case 'politics': {
      add(new BoxGeometry(1.2, 0.08, 0.12), gold, 0, 0.16)
      add(new ConeGeometry(0.42, 0.5, 3), theme, 0, 0.36)
      break
    }
    case 'art': {
      const palette = new CylinderGeometry(0.42, 0.42, 0.08, 16)
      palette.rotateX(Math.PI / 2)
      add(palette, cream, 0, 0.06)
      for (const [dx, color] of [[-0.2, '#ff7a90'], [0.15, '#6fb1d8']] as const) {
        add(new SphereGeometry(0.09, 8, 6), color, dx, 0.1, 0.08)
      }
      break
    }
    case 'pe_health':
    case 'physical_education': {
      const ball = new SphereGeometry(0.36, 12, 8)
      add(ball, cream, 0, 0.12)
      const orbit = new TorusGeometry(0.38, 0.05, 6, 18)
      orbit.rotateY(Math.PI / 3)
      add(orbit, theme, 0, 0.12)
      break
    }
    case 'personal_social': {
      add(new SphereGeometry(0.34, 14, 10), theme, 0, 0.12)
      const ring = new TorusGeometry(0.44, 0.05, 6, 18)
      ring.rotateY(Math.PI / 4)
      add(ring, gold, 0, 0.12)
      break
    }
    case 'information_technology':
    case 'computing': {
      add(new BoxGeometry(0.95, 0.56, 0.1), dark, 0, 0.2)
      add(new BoxGeometry(0.68, 0.32, 0.06), theme, 0, 0.22, 0.07)
      break
    }
  }
  for (const dx of [-0.86, 0.86]) {
    add(new CylinderGeometry(0.035, 0.045, 0.58, 6), '#7a5a43', dx, -0.02)
    add(pennant, theme, dx + Math.sign(dx) * 0.15, 0.24, 0.12)
  }
  crest.flush(group, subject, 'roof-crest', false)
}

/**
 * Large subject identity marker at the front/side of each plot. The symbol
 * is real 3D geometry in the subject colour and gold — large enough to read
 * from the panorama, but below the building roofline so the keep stays the
 * skyline landmark.
 */
function addSubjectTotem(group: Group, subject: string, theme: string, stage: number): void {
  if (!FEATURED_SUBJECTS.includes(subject) || stage < 2) return
  const gold = '#c6a45e'
  const cream = '#fff3d2'
  const dark = darkenColor(theme, 0.68)
  const x = 2.75
  const z = 3.05
  const y = 3.0
  const scale = 1.82
  const symbolScale = 1.22

  // A broad stepped plinth keeps each marker architectural, not a flat
  // badge. Pedestal and symbol scales are separate so the silhouette grows
  // without pushing the marker into the roofline or the entrance.
  const motif = new BatchBuilder()
  const add = (geometry: BufferGeometry, color: string, dx: number, dy: number, dz: number): void => {
    motif.add(geometry, color, x + dx * scale * symbolScale, y + dy * scale * symbolScale, z + dz * scale * symbolScale)
  }

  add(new CylinderGeometry(0.34, 0.46, 1.55, 12), '#7d5a3e', 0, -1.5, -0.22)
  for (const [radius, dy] of [[1.2, -0.73], [1.04, -0.63]] as const) {
    motif.add(new CylinderGeometry(radius * scale, radius * scale, 0.14 * scale, 24), dark, x, y + dy * scale, z)
  }
  const pedestalRing = new TorusGeometry(0.9 * scale, 0.045 * scale, 8, 28)
  pedestalRing.rotateX(Math.PI / 2)
  motif.add(pedestalRing, gold, x, y - 0.53 * scale, z)
  const pedestalStar = new BoxGeometry(1.5 * scale, 0.06 * scale, 0.08 * scale)
  pedestalStar.rotateY(Math.PI / 4)
  motif.add(pedestalStar, cream, x, y - 0.48 * scale, z)
  // Subject-coloured crown tokens echo the stained-glass keep crest while
  // keeping each totem recognisable from the panorama.
  for (const [dx, color] of [
    [-0.55, '#ff8fa3'], [0, '#ffd166'], [0.55, '#74b9e8'],
  ] as const) {
    const token = new OctahedronGeometry(0.19 * symbolScale, 0)
    token.scale(1, 1.45, 0.5)
    add(token, color, dx, 1.12, 0.33)
  }

  switch (subject) {
    case 'chinese': {
      // Hanging scroll and side banner: tall rods, silk panels, gold caps.
      add(new BoxGeometry(1.5, 1.5, 0.09), cream, 0, 0, 0.16)
      for (const dx of [-0.85, 0.85]) {
        add(new CylinderGeometry(0.09, 0.09, 1.72, 10), '#7d4d2a', dx, -0.02, 0.16)
        for (const dy of [-0.88, 0.88]) {
          add(new SphereGeometry(0.16, 8, 6), gold, dx, dy, 0.16)
        }
      }
      add(new BoxGeometry(1.66, 0.12, 0.16), gold, 0, 0.88, 0.16)
      for (const dy of [-0.42, -0.1, 0.22, 0.54]) {
        add(new BoxGeometry(1.02, 0.07, 0.05), theme, 0, dy, 0.23)
      }
      add(new SphereGeometry(0.16, 8, 6), '#e8799b', -0.43, 0.52, 0.26)
      break
    }
    case 'mathematics':
    case 'math': {
      // Oversized pi above an open compass and a ruler.
      const piArc = new TorusGeometry(0.52, 0.11, 8, 28, Math.PI)
      piArc.rotateZ(Math.PI)
      add(piArc, gold, 0, 0.4, 0.18)
      for (const dx of [-0.64, 0.5]) {
        add(new BoxGeometry(0.22, 1.15, 0.14), gold, dx, -0.18, 0.18)
      }
      const compassArc = new TorusGeometry(0.66, 0.08, 8, 28, Math.PI * 1.2)
      compassArc.rotateZ(Math.PI / 3)
      add(compassArc, theme, 0, -0.44, 0.18)
      for (const dx of [-0.55, 0.58]) {
        add(new ConeGeometry(0.12, 0.34, 3), gold, dx, -0.82, 0.18)
      }
      add(new BoxGeometry(1.65, 0.18, 0.12), cream, 0, -1.0, 0.18)
      break
    }
    case 'english': {
      // Shield, clock face and three oversized letter strokes.
      const shieldBody = new CylinderGeometry(1.0, 1.0, 0.16, 6)
      shieldBody.rotateX(Math.PI / 2)
      add(shieldBody, gold, 0, 0.16, 0.16)
      const shieldPoint = new ConeGeometry(0.92, 0.9, 6)
      shieldPoint.rotateX(Math.PI)
      add(shieldPoint, gold, 0, -0.72, 0.16)
      const shieldFace = new CylinderGeometry(0.82, 0.82, 0.12, 6)
      shieldFace.rotateX(Math.PI / 2)
      add(shieldFace, dark, 0, 0.16, 0.28)
      for (const [dx, dy, w, h] of [
        [-0.42, 0.4, 0.24, 0.46], [0, 0.14, 0.24, 0.76], [0.42, 0.4, 0.24, 0.46],
      ] as const) {
        add(new BoxGeometry(w, h, 0.08), cream, dx, dy, 0.38)
      }
      const clockRim = new TorusGeometry(0.36, 0.06, 8, 20)
      add(clockRim, gold, 0, -0.82, 0.34)
      add(new BoxGeometry(0.06, 0.3, 0.05), cream, 0, -0.7, 0.36)
      add(new BoxGeometry(0.2, 0.05, 0.05), cream, 0.08, -0.82, 0.36)
      break
    }
    case 'ethics_law':
    case 'politics': {
      // Tall balance scale with two broad suspended pans.
      add(new CylinderGeometry(0.11, 0.13, 1.9, 10), gold, 0, -0.08, 0.16)
      add(new BoxGeometry(2.6, 0.16, 0.16), gold, 0, 0.82, 0.16)
      for (const [dx, dy] of [[-1.22, -0.12], [1.22, 0.12]] as const) {
        add(new CylinderGeometry(0.028, 0.028, 0.74, 6), cream, dx, 0.42 + dy, 0.16)
        add(new CylinderGeometry(0.5, 0.4, 0.14, 18), cream, dx, -0.05 + dy, 0.16)
        const panRim = new TorusGeometry(0.46, 0.06, 8, 22)
        panRim.rotateX(Math.PI / 2)
        add(panRim, gold, dx, 0.02 + dy, 0.16)
      }
      add(new ConeGeometry(0.18, 0.36, 8), gold, 0, 1.12, 0.16)
      break
    }
    case 'art': {
      // Palette, four paint wells and a diagonal brush on an easel.
      for (const dx of [-0.76, 0.76]) {
        add(new CylinderGeometry(0.07, 0.09, 1.9, 8), '#7d4d2a', dx, -0.16, 0.12)
      }
      add(new BoxGeometry(1.9, 0.12, 0.12), '#7d4d2a', 0, -0.88, 0.12)
      const paletteDisc = new CylinderGeometry(1.08, 1.08, 0.14, 24)
      paletteDisc.rotateX(Math.PI / 2)
      add(paletteDisc, cream, 0, 0, 0.18)
      for (const [dx, dy, c] of [
        [-0.48, 0.28, '#f28787'], [0.1, 0.46, '#f2c94c'],
        [0.58, 0.02, '#74b9e8'], [0.2, -0.48, '#9b7ade'],
      ] as const) {
        add(new SphereGeometry(0.2, 8, 6), c, dx, dy, 0.3)
      }
      const brushHandle = new CylinderGeometry(0.06, 0.06, 1.9, 8)
      brushHandle.rotateZ(-0.65)
      add(brushHandle, gold, -0.38, -0.7, 0.3)
      const brushTip = new ConeGeometry(0.15, 0.38, 8)
      brushTip.rotateZ(-0.65)
      add(brushTip, theme, 0.27, -1.36, 0.3)
      break
    }
    case 'pe_health':
    case 'physical_education': {
      // Goal mouth, net lines and a large striped ball.
      for (const dx of [-1.08, 1.08]) {
        add(new CylinderGeometry(0.11, 0.13, 2.0, 10), cream, dx, -0.12, 0.16)
      }
      add(new BoxGeometry(2.3, 0.16, 0.16), gold, 0, 0.82, 0.16)
      add(new SphereGeometry(0.72, 16, 12), cream, 0, -0.28, 0.34)
      for (const a of [0, Math.PI / 2]) {
        const orbit = new TorusGeometry(0.73, 0.06, 8, 24)
        orbit.rotateY(a)
        add(orbit, theme, 0, -0.28, 0.34)
      }
      for (const dy of [-0.68, 0, 0.68]) {
        add(new BoxGeometry(2.1, 0.06, 0.06), theme, 0, -0.16 + dy, 0.18)
      }
      break
    }
    case 'personal_social': {
      // Globe, two tilted meridians, orbit path and a small companion dot.
      add(new CylinderGeometry(0.34, 0.46, 0.72, 12), gold, 0, -0.9, 0.16)
      add(new SphereGeometry(0.95, 18, 14), theme, 0, 0, 0.24)
      const globeRingA = new TorusGeometry(1.14, 0.08, 8, 28)
      globeRingA.rotateY(Math.PI / 5)
      add(globeRingA, gold, 0, 0, 0.24)
      const globeRingB = new TorusGeometry(1.1, 0.07, 8, 28)
      globeRingB.rotateX(Math.PI / 4)
      add(globeRingB, cream, 0, 0, 0.24)
      add(new SphereGeometry(0.2, 8, 6), gold, 1.2, 0.5, 0.24)
      break
    }
    case 'information_technology':
    case 'computing': {
      // Monitor, dome behind it, glowing screen and a circuit tray.
      add(new BoxGeometry(2.15, 1.45, 0.16), gold, 0, 0.18, 0.16)
      add(new BoxGeometry(1.84, 1.14, 0.1), '#243d55', 0, 0.18, 0.28)
      add(new BoxGeometry(1.42, 0.72, 0.06), theme, 0, 0.22, 0.36)
      const dome = new SphereGeometry(1.05, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2)
      add(dome, dark, 0, 0.9, 0.08)
      add(new CylinderGeometry(0.15, 0.22, 0.64, 10), gold, 0, -0.76, 0.16)
      add(new CylinderGeometry(0.64, 0.64, 0.1, 16), gold, 0, -1.1, 0.16)
      break
    }
    default:
      add(new OctahedronGeometry(0.76, 0), theme, 0, 0, 0.2)
  }
  motif.flush(group, undefined, 'subject-totem', false)
}

/** Themed entrance badge built from real geometry and batched per subject. */
function addSubjectEntranceBadge(group: Group, subject: string, theme: string): void {
  if (!FEATURED_SUBJECTS.includes(subject)) return
  const badge = new BatchBuilder()
  const gold = '#f6d477'
  const cream = '#fff3d2'
  const dark = darkenColor(theme, 0.68)
  const badgeX = -2.0
  const badgeY = 3.75
  const badgeZ = 2.2
  const add = (geometry: BufferGeometry, color: string, dx: number, dy: number, dz: number): void => {
    badge.add(geometry, color, badgeX + dx, badgeY + dy, badgeZ + dz)
  }

  add(new BoxGeometry(2.0, 1.7, 0.12), dark, 0, 0, 0)
  add(new BoxGeometry(1.82, 1.5, 0.06), cream, 0, 0, 0.09)
  add(new BoxGeometry(2.16, 0.12, 0.16), gold, 0, 0.86, 0.08)
  add(new BoxGeometry(2.16, 0.12, 0.16), gold, 0, -0.86, 0.08)

  switch (subject) {
    case 'chinese': {
      add(new BoxGeometry(0.9, 1.2, 0.06), theme, 0, 0, 0.14)
      for (const dx of [-0.5, 0.5]) {
        add(new CylinderGeometry(0.05, 0.05, 1.5, 8), '#7d4d2a', dx, 0, 0.14)
      }
      add(new BoxGeometry(1.1, 0.09, 0.08), gold, 0, 0.62, 0.15)
      for (const dy of [-0.34, -0.08, 0.18]) {
        add(new BoxGeometry(0.62, 0.05, 0.05), gold, 0, dy, 0.2)
      }
      break
    }
    case 'mathematics':
    case 'math': {
      const piArc = new TorusGeometry(0.42, 0.11, 8, 20, Math.PI)
      piArc.rotateZ(Math.PI)
      add(piArc, gold, 0, 0.28, 0.14)
      for (const dx of [-0.44, 0.34]) add(new BoxGeometry(0.16, 0.76, 0.1), gold, dx, -0.14, 0.14)
      const compass = new TorusGeometry(0.44, 0.07, 8, 20, Math.PI)
      compass.rotateZ(Math.PI / 4)
      add(compass, theme, 0, -0.38, 0.14)
      break
    }
    case 'english': {
      const shield = new CylinderGeometry(0.62, 0.62, 0.12, 6)
      shield.rotateX(Math.PI / 2)
      add(shield, gold, 0, 0.16, 0.14)
      const point = new ConeGeometry(0.56, 0.6, 6)
      point.rotateX(Math.PI)
      add(point, gold, 0, -0.48, 0.14)
      for (const [dx, dy, w, h] of [
        [-0.24, 0.26, 0.16, 0.3], [0, 0.1, 0.16, 0.48], [0.24, 0.26, 0.16, 0.3],
      ] as const) {
        add(new BoxGeometry(w, h, 0.07), cream, dx, dy, 0.24)
      }
      add(new TorusGeometry(0.24, 0.05, 8, 16), theme, 0, -0.5, 0.24)
      break
    }
    case 'ethics_law':
    case 'politics': {
      add(new CylinderGeometry(0.07, 0.08, 1.08, 8), gold, 0, -0.16, 0.14)
      add(new BoxGeometry(1.5, 0.1, 0.1), gold, 0, 0.36, 0.14)
      for (const dx of [-0.65, 0.65]) {
        add(new CylinderGeometry(0.025, 0.025, 0.44, 6), cream, dx, 0.12, 0.14)
        add(new CylinderGeometry(0.28, 0.23, 0.08, 14), cream, dx, -0.18, 0.14)
      }
      add(new ConeGeometry(0.12, 0.24, 8), gold, 0, 0.62, 0.14)
      break
    }
    case 'art': {
      for (const dx of [-0.48, 0.48]) add(new CylinderGeometry(0.05, 0.06, 1.14, 8), '#7d4d2a', dx, -0.1, 0.1)
      add(new BoxGeometry(1.1, 0.1, 0.1), '#7d4d2a', 0, -0.62, 0.1)
      const palette = new CylinderGeometry(0.62, 0.62, 0.1, 18)
      palette.rotateX(Math.PI / 2)
      add(palette, cream, 0, 0.1, 0.16)
      for (const [dx, dy, c] of [
        [-0.26, 0.18, '#f28787'], [0.06, 0.28, '#f2c94c'], [0.3, -0.08, '#74b9e8'],
      ] as const) {
        add(new SphereGeometry(0.12, 8, 6), c, dx, 0.1 + dy, 0.24)
      }
      const brush = new CylinderGeometry(0.04, 0.04, 1.1, 8)
      brush.rotateZ(-0.65)
      add(brush, gold, -0.22, -0.36, 0.24)
      break
    }
    case 'pe_health':
    case 'physical_education': {
      for (const dx of [-0.62, 0.62]) add(new CylinderGeometry(0.07, 0.08, 1.16, 8), cream, dx, -0.1, 0.14)
      add(new BoxGeometry(1.36, 0.1, 0.1), gold, 0, 0.46, 0.14)
      add(new SphereGeometry(0.42, 14, 10), cream, 0, -0.16, 0.24)
      const ballBand = new TorusGeometry(0.43, 0.05, 8, 20)
      ballBand.rotateY(Math.PI / 2)
      add(ballBand, theme, 0, -0.16, 0.24)
      break
    }
    case 'personal_social': {
      add(new SphereGeometry(0.56, 14, 10), theme, 0, 0, 0.2)
      const orbit = new TorusGeometry(0.68, 0.05, 8, 20)
      orbit.rotateY(Math.PI / 5)
      add(orbit, gold, 0, 0, 0.2)
      const orbitB = new TorusGeometry(0.64, 0.045, 8, 20)
      orbitB.rotateX(Math.PI / 4)
      add(orbitB, cream, 0, 0, 0.2)
      add(new SphereGeometry(0.11, 8, 6), gold, 0.68, 0.3, 0.2)
      break
    }
    case 'information_technology':
    case 'computing': {
      add(new BoxGeometry(1.3, 0.88, 0.1), gold, 0, 0.16, 0.14)
      add(new BoxGeometry(1.1, 0.68, 0.06), '#243d55', 0, 0.16, 0.22)
      add(new BoxGeometry(0.86, 0.44, 0.04), theme, 0, 0.2, 0.27)
      const dome = new SphereGeometry(0.66, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2)
      add(dome, dark, 0, 0.56, 0.08)
      break
    }
    default:
      add(new OctahedronGeometry(0.46, 0), theme, 0, 0, 0.18)
  }
  badge.flush(group, subject, 'subject-badge', false)
}

/** Small exterior facade kit shared by the eight featured subject plots. */
function addSubjectPlotFacadeDetail(group: Group, subject: string, theme: string): void {
  if (!FEATURED_SUBJECTS.includes(subject)) return
  const detail = new BatchBuilder()
  const stone = '#d9c49a'
  const cream = '#fff3d2'
  const dark = darkenColor(theme, 0.7)
  const gold = '#f6d477'
  for (const [wx, wz] of [[-2.55, 0.65], [2.55, 0.65]] as const) {
    const windowFrame = new BoxGeometry(0.58, 0.76, 0.12)
    const windowPane = new BoxGeometry(0.42, 0.58, 0.06)
    detail.add(windowFrame, stone, wx, 1.72, wz)
    detail.add(windowPane, dark, wx, 1.72, wz + 0.09)
    const arch = new TorusGeometry(0.31, 0.05, 6, 14, Math.PI)
    detail.add(arch, gold, wx, 2.1, wz + 0.1)
    const sill = new BoxGeometry(0.76, 0.1, 0.24)
    detail.add(sill, stone, wx, 1.3, wz + 0.06)
  }
  for (const side of [-1, 1]) {
    const cornice = new BoxGeometry(0.16, 0.12, 4.6)
    detail.add(cornice, stone, side * 2.6, 2.52, 0)
  }
  for (const bz of [-1.4, 1.4]) {
    const balcony = new BoxGeometry(1.7, 0.1, 0.42)
    detail.add(balcony, stone, 0, 2.16, bz)
    const rail = new BoxGeometry(1.7, 0.08, 0.08)
    detail.add(rail, gold, 0, 2.46, bz + 0.18)
    for (const bx of [-0.7, -0.35, 0, 0.35, 0.7]) {
      detail.add(new CylinderGeometry(0.035, 0.035, 0.28, 6), stone, bx, 2.31, bz + 0.18)
    }
  }
  for (let i = 0; i < 3; i++) {
    const step = new BoxGeometry(2.2 - i * 0.18, 0.09, 0.38)
    detail.add(step, i % 2 === 0 ? '#e6d5ae' : stone, 0, 0.62 + i * 0.06, 3.42 + i * 0.34)
  }
  for (const px of [-1.95, 1.95]) {
    const pole = new CylinderGeometry(0.035, 0.045, 0.78, 6)
    detail.add(pole, '#7a5a43', px, 3.02, -0.9)
    const pennant = new BoxGeometry(0.38, 0.2, 0.04)
    pennant.rotateY(0.2)
    detail.add(pennant, theme, px + 0.19, 3.28, -0.9)
  }

  // A compact roofline silhouette identifies each featured subject from the
  // panorama without adding a second building or covering the door/labels.
  const roofline: BufferGeometry | null = (() => {
    switch (subject) {
      case 'chinese': {
        const eave = new BoxGeometry(2.3, 0.1, 0.4)
        eave.rotateZ(0.05)
        return eave
      }
      case 'mathematics':
      case 'math': {
        const protractor = new TorusGeometry(0.55, 0.07, 6, 18, Math.PI)
        protractor.rotateZ(Math.PI)
        return protractor
      }
      case 'english': {
        const book = new BoxGeometry(1.35, 0.08, 0.45)
        book.rotateZ(0.12)
        return book
      }
      case 'ethics_law':
      case 'politics': {
        const beam = new BoxGeometry(1.65, 0.08, 0.12)
        beam.rotateZ(-0.06)
        return beam
      }
      case 'art': {
        const palette = new CylinderGeometry(0.6, 0.6, 0.08, 16)
        palette.rotateX(Math.PI / 2)
        return palette
      }
      case 'pe_health':
      case 'physical_education': {
        const ball = new SphereGeometry(0.42, 10, 8)
        ball.scale(1, 0.85, 0.85)
        return ball
      }
      case 'personal_social': {
        const ring = new TorusGeometry(0.52, 0.07, 6, 20)
        ring.rotateX(Math.PI / 3)
        return ring
      }
      case 'information_technology':
      case 'computing': {
        const screen = new BoxGeometry(1.25, 0.72, 0.08)
        screen.rotateZ(-0.04)
        return screen
      }
      default:
        return null
    }
  })()
  if (roofline) {
    detail.add(roofline, theme, 0, 3.55, -0.2)
    detail.add(new BoxGeometry(0.12, 0.55, 0.12), gold, 0, 3.18, -0.2)
  }

  // v58: silhouette-defining roof/façade cues for each featured subject.
  // These are shallow architectural accents on the existing plot, not a
  // second building, and all join the subject-tagged facade batch.
  switch (subject) {
    case 'chinese': {
      const lowerEave = new BoxGeometry(2.9, 0.12, 0.62)
      lowerEave.rotateZ(-0.08)
      const upperEave = new BoxGeometry(2.2, 0.12, 0.52)
      upperEave.rotateZ(0.08)
      detail.add(lowerEave, '#b94747', 0, 4.05, -0.2)
      detail.add(upperEave, theme, 0, 4.65, -0.2)
      const upturnedLeft = new BoxGeometry(0.5, 0.1, 0.4)
      upturnedLeft.rotateZ(0.35)
      const upturnedRight = new BoxGeometry(0.5, 0.1, 0.4)
      upturnedRight.rotateZ(-0.35)
      detail.add(upturnedLeft, '#b94747', -1.45, 4.2, -0.2)
      detail.add(upturnedRight, '#b94747', 1.45, 4.2, -0.2)
      detail.add(new SphereGeometry(0.12, 8, 6), gold, 0, 4.9, -0.2)
      break
    }
    case 'mathematics':
    case 'math': {
      const gableLeft = new BoxGeometry(0.12, 1.25, 0.12)
      const gableRight = new BoxGeometry(0.12, 1.25, 0.12)
      gableLeft.rotateZ(-0.55)
      gableRight.rotateZ(0.55)
      detail.add(gableLeft, theme, -0.5, 4.2, -0.2)
      detail.add(gableRight, theme, 0.5, 4.2, -0.2)
      const lattice = new OctahedronGeometry(0.52, 0)
      detail.add(lattice, '#74b9e8', 0, 4.65, -0.2)
      detail.add(new TorusGeometry(0.62, 0.05, 6, 16), gold, 0, 4.65, -0.14)
      break
    }
    case 'english': {
      detail.add(new CylinderGeometry(0.55, 0.7, 1.5, 10), '#e8dcff', 0, 4.25, -0.2)
      const spire = new ConeGeometry(0.78, 1.3, 10)
      detail.add(spire, theme, 0, 5.1, -0.2)
      detail.add(new BoxGeometry(1.35, 0.34, 0.1), cream, 0, 4.22, 0.55)
      for (const dx of [-0.38, 0, 0.38]) {
        detail.add(new BoxGeometry(0.16, 0.22, 0.06), dark, dx, 4.22, 0.62)
      }
      detail.add(new SphereGeometry(0.12, 8, 6), gold, 0, 5.85, -0.2)
      break
    }
    case 'ethics_law':
    case 'politics': {
      detail.add(new BoxGeometry(2.5, 0.16, 0.5), cream, 0, 4.15, 0.45)
      const pediment = new ConeGeometry(1.35, 0.7, 3)
      pediment.rotateY(Math.PI / 2)
      detail.add(pediment, theme, 0, 4.58, 0.45)
      for (const dx of [-0.85, 0, 0.85]) {
        detail.add(new CylinderGeometry(0.1, 0.12, 1.0, 8), '#f3e3c2', dx, 3.6, 0.62)
      }
      break
    }
    case 'art': {
      const palette = new CylinderGeometry(0.78, 0.78, 0.12, 20)
      palette.rotateX(Math.PI / 2)
      detail.add(palette, cream, 0, 4.35, 0.45)
      for (const [dx, dy, color] of [
        [-0.32, 0.2, '#ff7a90'], [0.18, 0.34, '#ffd166'], [0.34, -0.18, '#6fb1d8'],
      ] as const) {
        detail.add(new SphereGeometry(0.14, 8, 6), color, dx, 4.35 + dy, 0.56)
      }
      const brush = new CylinderGeometry(0.06, 0.06, 1.5, 8)
      brush.rotateZ(-0.62)
      detail.add(brush, gold, -0.25, 4.35, 0.62)
      break
    }
    case 'pe_health':
    case 'physical_education': {
      const bowl = new TorusGeometry(1.05, 0.14, 8, 24, Math.PI)
      bowl.rotateX(Math.PI / 2)
      detail.add(bowl, theme, 0, 4.0, -0.2)
      detail.add(new CylinderGeometry(1.22, 1.3, 0.12, 20), '#7db36a', 0, 3.85, -0.2)
      for (const dx of [-1.2, 1.2]) {
        detail.add(new CylinderGeometry(0.06, 0.08, 1.1, 8), cream, dx, 4.35, -0.2)
        detail.add(new BoxGeometry(0.42, 0.26, 0.06), theme, dx + Math.sign(dx) * 0.18, 4.85, -0.2)
      }
      break
    }
    case 'personal_social': {
      detail.add(new SphereGeometry(0.68, 16, 12), theme, 0, 4.42, -0.2)
      const ringA = new TorusGeometry(0.86, 0.06, 8, 24)
      ringA.rotateY(0.55)
      const ringB = new TorusGeometry(0.8, 0.05, 8, 24)
      ringB.rotateX(1.05)
      detail.add(ringA, gold, 0, 4.42, -0.2)
      detail.add(ringB, cream, 0, 4.42, -0.2)
      break
    }
    case 'information_technology':
    case 'computing': {
      const dome = new SphereGeometry(0.78, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2)
      detail.add(dome, dark, 0, 4.05, -0.2)
      detail.add(new BoxGeometry(1.45, 0.82, 0.12), '#243d55', 0, 4.5, 0.45)
      detail.add(new BoxGeometry(1.05, 0.5, 0.06), theme, 0, 4.5, 0.53)
      detail.add(new CylinderGeometry(0.06, 0.08, 0.7, 8), gold, 0, 5.25, -0.2)
      detail.add(new SphereGeometry(0.1, 8, 6), cream, 0, 5.65, -0.2)
      break
    }
    default:
      break
  }
  detail.flush(group, subject, 'facade-detail', false)
}

function buildPaths(town: Group, towers: Map<string, Group>): void {
  const paths = new Group()
  paths.userData.type = 'paths'
  // A wide ceremonial axis makes the entrance-to-keep route readable before
  // the smaller branch paths to individual subjects.
  const mainPath = addMesh(
    paths,
    new BoxGeometry(2.4, 0.08, 6.2),
    '#f1e3bf',
    'main-path',
    0,
    0.36,
    2.6,
  )
  mainPath.receiveShadow = true
  mainPath.rotation.y = -0.04
  const stoneBatch = new BatchBuilder()
  const stoneGeometry = new BoxGeometry(0.58, 0.08, 0.42)
  towers.forEach((group) => {
    const distance = Math.hypot(group.position.x, group.position.z) || 1
    const scale = Math.max(0.85, Math.min(1.6, distance / 10))
    const segments = 7
    for (let i = 1; i <= segments; i++) {
      const t = i / (segments + 1)
      const rotated = stoneGeometry.clone()
      rotated.scale(scale, 1, 1)
      rotated.rotateY(Math.atan2(group.position.x, group.position.z))
      stoneBatch.add(rotated, '#e8d8b5', group.position.x * t, 0.32 + (1 - t) * 0.05, group.position.z * t)
    }
  })
  stoneBatch.flush(paths, undefined, 'path')
  town.add(paths)
}

/** Central keep — a fixed landmark that is not tied to one subject. */
function buildCentralCastle(
  group: Group,
  streak: number,
  stage: CastleStage = 5,
): void {
  const stone = '#f4e6c8'
  const trim = '#d7ad64'
  // v177: deepen the slate/ivory contrast so the palace reads as painted
  // masonry and layered roofs instead of a washed pastel mass.
  const blue = '#2453af'
  const blueDeep = '#123674'
  const ivory = '#f0e6ca'
  const creamRoof = '#2859b5'
  const blueGlass = '#66c7ff'
  const palace = stage >= 3
  const gold = '#f6d37a'
  const partial = stage >= 2
  const mature = stage >= 3
  // The civic hall is a background landmark, never the main subject. Its
  // outer group is placed behind the plots; keep internal stage growth modest
  // so a high overall level cannot swallow the learning town.
  if (stage <= 1) {
    group.scale.multiplyScalar(0.8)
  } else if (stage === 2) {
    group.scale.multiplyScalar(0.88)
  } else if (stage === 3) {
    group.scale.multiplyScalar(0.96)
  } else if (stage === 4) {
    group.scale.multiplyScalar(1.04)
  } else {
    group.scale.multiplyScalar(1.12)
  }

  // Rough stone outcrops lift the keep above the surrounding plots.
  for (const [x, z, r] of [
    [-4.4, -2.4, 1.3], [-3.2, 2.2, 1.1], [3.4, -2.2, 1.2],
    [4.6, 1.8, 1.4], [0, -3.6, 1.5],
  ] as const) {
    const rock = addMesh(group, new DodecahedronGeometry(r, 0), '#9b9a84', 'central-rock', x, 0.95, z)
    rock.rotation.set(0.2, x, 0.1)
  }
  addMesh(group, new CylinderGeometry(4.4, 4.8, 0.8, 32), '#e7d7ae', 'plaza', 0, 0.8, 0)
  const palaceDetail = new BatchBuilder()
  const keepSteps = new BatchBuilder()
  // A wider, brighter approach stays visible between the plaza and the door.
  // v58: blue risers and side rails tie the stair to the knowledge hall
  // instead of reading as a generic gold-and-cream palace entrance.
  for (let i = 0; i < 5; i++) {
    keepSteps.add(new BoxGeometry(5.2 - i * 0.3, 0.16, 0.62), '#fff8df', 0, 0.93 + i * 0.16, 3.85 - i * 0.54)
    keepSteps.add(new BoxGeometry(4.8 - i * 0.3, 0.04, 0.14), blue, 0, 1.03 + i * 0.16, 4.05 - i * 0.54)
  }
  keepSteps.add(new BoxGeometry(1.2, 0.05, 4.8), '#fff3c4', 0, 1.03, 2.0)
  for (const side of [-1, 1]) {
    const rail = new BoxGeometry(0.1, 0.1, 3.1)
    rail.rotateY(side * 0.05)
    keepSteps.add(rail, blue, side * 2.55, 1.55, 3.0)
    for (const rz of [1.7, 2.7, 3.7]) {
      keepSteps.add(new CylinderGeometry(0.06, 0.08, 0.55, 8), ivory, side * 2.55, 1.32, rz)
    }
  }
  keepSteps.flush(group, undefined, 'stairs', false)

  // v42: paired step lanterns make the plaza-to-entrance axis unmistakable
  // without placing any geometry in the doorway itself.
  const guideLights = new BatchBuilder()
  for (const x of [-1.7, 1.7]) {
    for (const [z, y] of [[4.3, 1.16], [3.5, 1.26], [2.7, 1.36]] as const) {
      guideLights.add(new CylinderGeometry(0.045, 0.06, 0.3, 6), '#7d5a3e', x, y, z)
      guideLights.add(new SphereGeometry(0.12, 8, 6), '#fff2bc', x, y + 0.22, z)
      guideLights.add(new ConeGeometry(0.14, 0.12, 6), '#c9a875', x, y + 0.38, z)
    }
  }
  guideLights.flush(group, undefined, 'stairs', false)

  if (mature && palace) {
    // v138: outer keep towers create the reference's multi-tower silhouette
    // without widening the entrance or covering the facade windows. They stay
    // behind the front plane and use the existing palace palette.
    const outerTowers = new BatchBuilder()
    for (const [x, z, height] of [
      [-6.0, -2.0, 9.0], [6.0, -2.0, 9.0],
      [-4.5, -4.0, 7.2], [4.5, -4.0, 7.2],
    ] as const) {
      // v155: keep the towers cream stone and slim them down so they frame
      // the hall instead of dominating the whole panorama.
      outerTowers.add(new CylinderGeometry(0.68, 0.82, height, 12), ivory, x, 0.95 + height / 2, z)
      outerTowers.add(new BoxGeometry(1.52, 0.16, 1.52), gold, x, 0.95 + height, z)
      const cap = new ConeGeometry(0.78, 2.0, 12)
      cap.rotateY(Math.PI / 12)
      outerTowers.add(cap, blue, x, 0.95 + height + 1.0, z)
      outerTowers.add(new SphereGeometry(0.14, 10, 8), gold, x, 0.95 + height + 2.1, z)
      for (const wy of [2.45, 4.35, 6.15, 7.5]) {
        if (wy > height + 0.6) continue
        outerTowers.add(new BoxGeometry(0.46, 0.66, 0.1), blueDeep, x, wy, z + 0.8)
        outerTowers.add(new BoxGeometry(0.32, 0.52, 0.05), blueGlass, x, wy + 0.02, z + 0.88)
        outerTowers.add(new BoxGeometry(0.05, 0.5, 0.03), '#fff3c4', x, wy + 0.02, z + 0.92)
        outerTowers.add(new BoxGeometry(0.56, 0.08, 0.14), gold, x, wy - 0.38, z + 0.88)
        const arch = new TorusGeometry(0.23, 0.04, 8, 16, Math.PI)
        outerTowers.add(arch, gold, x, wy + 0.31, z + 0.94)
      }
      for (const by of [3.3, 6.0]) {
        if (by > height - 0.8) continue
        outerTowers.add(new BoxGeometry(1.54, 0.08, 0.18), gold, x, by, z + 0.74)
        for (let i = -2; i <= 2; i++) {
          outerTowers.add(new CylinderGeometry(0.03, 0.035, 0.2, 6), '#fff3c4', x + i * 0.3, by + 0.14, z + 0.79)
        }
      }
    }
    outerTowers.flush(group, undefined, 'central-turret', false)

    // Repeating pilasters, cornices and balusters are merged by colour so the
    // facade gains depth without one draw call per ornament.
    const pilaster = new BoxGeometry(0.22, 2.9, 0.16)
    for (const x of [-3.0, -1.8, 1.8, 3.0]) {
      palaceDetail.add(pilaster, gold, x, 2.9, 1.53)
      palaceDetail.add(new BoxGeometry(0.34, 0.16, 0.24), '#fff0c8', x, 4.4, 1.54)
    }
    for (const y of [1.55, 4.45]) {
      palaceDetail.add(new BoxGeometry(6.85, 0.18, 4.65), gold, 0, y, -0.6)
    }
    for (const y of [6.0, 8.9]) {
      palaceDetail.add(new BoxGeometry(3.75, 0.14, 3.75), gold, 0, y, -1.5)
    }
    // Layered balcony/terrace at the main hall roofline.
    palaceDetail.add(new BoxGeometry(5.8, 0.16, 0.36), gold, 0, 5.34, 1.62)
    for (let i = -8; i <= 8; i++) {
      palaceDetail.add(new CylinderGeometry(0.035, 0.045, 0.34, 6), '#fff3d2', i * 0.34, 5.56, 1.64)
    }
    palaceDetail.add(new BoxGeometry(5.8, 0.12, 0.34), gold, 0, 5.78, 1.64)
    // A deeper cornice under the main roof reads as a separate storey.
    palaceDetail.add(new BoxGeometry(7.1, 0.16, 4.9), '#fff0c8', 0, 5.06, -0.6)
  }

  // A tall central hall with a real roof, arcade and balconies — not a
  // featureless cone stack. Small architectural parts are merged per colour
  // by addMesh's material cache, so detail does not mean one draw call each.
  if (mature && partial) {
    addMesh(group, new BoxGeometry(6.4, 4.2, 4.2), stone, 'central-hall', 0, 3.0, -0.6)
    addMesh(group, new BoxGeometry(3.4, 6.4, 3.4), ivory, 'keep', 0, 6.0, -1.5)
    addMesh(group, new BoxGeometry(6.8, 0.32, 4.6), trim, 'central-cap', 0, 5.2, -0.6)
    addMesh(group, new BoxGeometry(4.0, 0.28, 4.0), trim, 'central-cap', 0, 9.25, -1.5)
    // Sloped main roof and a smaller roof over the central keep.
    const hallRoof = addMesh(group, new ConeGeometry(4.3, 2.2, 4), creamRoof, 'central-spire', 0, 6.35, -0.6)
    hallRoof.rotation.y = Math.PI / 4
    // v178: the main hipped roof gets real shingle courses and front dormers.
    // Each course is a shallow 4-sided frustum matching the existing cone, so
    // the silhouette stays unchanged while the roof reads as layered slate.
    const roofCourses = new BatchBuilder()
    const courseCount = 5
    const courseHeight = 2.2 / courseCount
    for (let i = 0; i < courseCount; i++) {
      const t0 = i / courseCount
      const t1 = (i + 1) / courseCount
      const lower = new CylinderGeometry(
        4.3 * (1 - t1) + 0.03,
        4.3 * (1 - t0) + 0.04,
        courseHeight + 0.03,
        4,
      )
      lower.rotateY(Math.PI / 4)
      roofCourses.add(lower, i % 2 === 0 ? blueDeep : creamRoof,
        0, 5.25 + courseHeight * (i + 0.5), -0.6)
      const seam = new CylinderGeometry(
        4.3 * (1 - t1) + 0.08,
        4.3 * (1 - t1) + 0.08,
        0.05,
        4,
      )
      seam.rotateY(Math.PI / 4)
      roofCourses.add(seam, gold, 0, 5.25 + courseHeight * (i + 1), -0.6)
    }
    for (const dx of [-2.15, 0, 2.15]) {
      roofCourses.add(new BoxGeometry(0.92, 0.7, 0.34), '#f3e4c3', dx, 6.15, 1.55, 0.92)
      roofCourses.add(new BoxGeometry(0.6, 0.46, 0.06), blueDeep, dx, 6.18, 1.75, 0.18)
      roofCourses.add(new BoxGeometry(0.38, 0.32, 0.04), blueGlass, dx, 6.2, 1.8, 0.14)
      const dormerRoof = new ConeGeometry(0.72, 0.62, 4)
      dormerRoof.rotateY(Math.PI / 4)
      roofCourses.add(dormerRoof, blue, dx, 6.8, 1.55)
      roofCourses.add(new SphereGeometry(0.09, 8, 6), gold, dx, 7.18, 1.55)
    }
    roofCourses.flush(group, undefined, 'central-roof-detail', false)
  }
  if (palace) {
    // A pale hipped roof carries a blue-gold glass crown instead of another
    // blue cone. The ridge, finials and gem are all real geometry.
    const palaceRoof = new BatchBuilder()
    const roofSlope = new ConeGeometry(2.9, 0.9, 4)
    roofSlope.rotateY(Math.PI / 4)
    palaceRoof.add(roofSlope, blueDeep, 0, 7.1, -0.6)
    const ridge = new BoxGeometry(4.8, 0.16, 0.28)
    ridge.rotateY(Math.PI / 4)
    palaceRoof.add(ridge, gold, 0, 7.58, -0.6)
    for (const x of [-2.5, 0, 2.5]) {
      palaceRoof.add(new CylinderGeometry(0.08, 0.1, 0.38, 8), gold, x, 7.7, -0.6)
      palaceRoof.add(new ConeGeometry(0.16, 0.42, 10), blueDeep, x, 7.96, -0.6)
    }
    // Blue-gold stained-glass crest: a faceted gem in a gold quatrefoil frame.
    const glassGem = new OctahedronGeometry(0.72, 0)
    glassGem.scale(1, 1.35, 0.32)
    palaceRoof.add(glassGem, blueGlass, 0, 7.1, 1.9)
    const glassHalo = new TorusGeometry(0.78, 0.09, 8, 28)
    palaceRoof.add(glassHalo, gold, 0, 7.1, 1.96)
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2
      palaceRoof.add(
        new SphereGeometry(0.1, 8, 6),
        i % 2 === 0 ? gold : blueGlass,
        Math.cos(angle) * 0.78,
        7.1 + Math.sin(angle) * 0.78,
        1.98,
      )
    }
    palaceRoof.flush(group, undefined, 'central-roof', false)
    // A narrow gold finial above the glass keeps the central axis vertical.
    const crestFinial = new BatchBuilder()
    crestFinial.add(new CylinderGeometry(0.12, 0.16, 0.6, 10), gold, 0, 8.0, 1.9)
    crestFinial.add(new ConeGeometry(0.2, 0.55, 10), blueGlass, 0, 8.55, 1.9)
    crestFinial.add(new SphereGeometry(0.1, 8, 6), '#fff4cf', 0, 8.9, 1.9)
    crestFinial.flush(group, undefined, 'central-spire', false)
  }
  if (palace) {
    // v58: the upper keep is a tall blue-and-white drum with a small slate
    // blue crown. Gold is trim only; the old golden onion dome is gone.
    const domeBaseY = 11.2
    addMesh(group, new CylinderGeometry(1.75, 2.0, 4.5, 16), '#f7f9f5', 'central-keep', 0, 9.3, -1.5)
    addMesh(group, new CylinderGeometry(1.62, 1.78, 3.5, 16), blue, 'central-keep', 0, 9.9, -1.5)
    const hallSkin = new BatchBuilder()
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2
      const fin = new BoxGeometry(0.14, 3.6, 0.22)
      fin.rotateY(angle)
      hallSkin.add(fin, ivory, Math.cos(angle) * 1.78, 9.9, -1.5 + Math.sin(angle) * 1.78)
      if (i % 2 === 0) {
        const lancet = new BoxGeometry(0.22, 1.3, 0.08)
        lancet.rotateY(angle)
        hallSkin.add(lancet, blueGlass, Math.cos(angle) * 1.82, 9.75, -1.5 + Math.sin(angle) * 1.82)
      }
    }
    for (const y of [8.0, 9.4, 10.9]) {
      const band = new CylinderGeometry(1.86, 1.86, 0.14, 16)
      hallSkin.add(band, ivory, 0, y, -1.5)
    }
    hallSkin.flush(group, undefined, 'central-trim', false)
    addMesh(group, new CylinderGeometry(2.0, 2.0, 0.16, 16), ivory, 'central-cap', 0, domeBaseY, -1.5)
    const dome = addMesh(group, new SphereGeometry(1.42, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), blue, 'central-dome', 0, domeBaseY + 0.1, -1.5)
    dome.scale.set(1, 0.7, 1)
    const domeRibs = new BatchBuilder()
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2
      const rib = new TorusGeometry(1.43, 0.045, 6, 12, Math.PI / 2)
      rib.rotateY(angle)
      domeRibs.add(rib, gold, 0, domeBaseY + 0.1, -1.5)
    }
    domeRibs.flush(group, undefined, 'dome-rib', false)
    const crown = addMesh(group, new ConeGeometry(0.46, 0.72, 12), blueGlass, 'central-spire', 0, 12.1, -1.5)
    crown.rotation.y = Math.PI / 12
    addMesh(group, new SphereGeometry(0.13, 8, 6), '#dff4f7', 'central-orb', 0, 12.52, -1.5)
    // Three slender blue/gold needles around the dome; offset heights and
    // radii keep the silhouette mature instead of a symmetric crown.
    const spireCluster = new BatchBuilder()
    const clusterSpire = new CylinderGeometry(0.15, 0.23, 2.5, 10)
    clusterSpire.scale(1, 1.12, 1)
    const clusterNeedle = new ConeGeometry(0.36, 1.4, 12)
    for (const [x, z, scale, baseY] of [
      [-2.5, -2.3, 1.12, 9.3],
      [2.45, -2.45, 0.92, 9.1],
      [0.75, -3.35, 1.0, 9.45],
    ] as const) {
      const pedestal = new CylinderGeometry(0.42 * scale, 0.52 * scale, 0.6, 12)
      spireCluster.add(pedestal, '#f0ddba', x, baseY, z)
      spireCluster.add(clusterSpire.clone().scale(scale, scale, scale), '#f8e7c4', x, baseY + 1.8 * scale, z)
      spireCluster.add(new CylinderGeometry(0.25 * scale, 0.28 * scale, 0.12, 12), gold, x, baseY + 3.05 * scale, z)
      spireCluster.add(clusterNeedle.clone().scale(scale, scale, scale), blue, x, baseY + 3.72 * scale, z)
      spireCluster.add(new SphereGeometry(0.13 * scale, 10, 8), '#fff2bc', x, baseY + 4.34 * scale, z)
      spireCluster.add(new ConeGeometry(0.07 * scale, 0.32 * scale, 8), blueDeep, x, baseY + 4.6 * scale, z)
    }
    spireCluster.flush(group, undefined, 'central-spire', false)
    // v42: a slim crystal-and-gold crest keeps the keep axis as the hero.
    const crestSpire = new BatchBuilder()
    const crystal = new OctahedronGeometry(0.2, 0)
    crystal.scale(1, 1.45, 1)
    crestSpire.add(crystal, '#7ed7f5', 0, 13.12, -1.5)
    crestSpire.add(new ConeGeometry(0.1, 0.28, 8), '#f6d37a', 0, 13.44, -1.5)
    crestSpire.add(new SphereGeometry(0.07, 8, 6), '#fff6d8', 0, 13.62, -1.5)
    crestSpire.flush(group, undefined, 'central-spire', false)
  }
  if (palace) {
    // Two small asymmetric roof spires break up the dome silhouette: a blue
    // cockerel spire on the west roof and a shorter gold finial to the east.
    const roofSpire = new BatchBuilder()
    roofSpire.add(new CylinderGeometry(0.3, 0.36, 0.6, 10), '#f8e7c4', -2.35, 7.42, -0.6)
    roofSpire.add(new ConeGeometry(0.46, 1.15, 10), blue, -2.35, 8.3, -0.6)
    roofSpire.add(new SphereGeometry(0.1, 8, 6), gold, -2.35, 8.95, -0.6)
    roofSpire.add(new CylinderGeometry(0.24, 0.3, 0.46, 10), '#f8e7c4', 2.1, 7.3, -0.6)
    roofSpire.add(new ConeGeometry(0.36, 0.82, 10), gold, 2.1, 7.95, -0.6)
    roofSpire.add(new SphereGeometry(0.09, 8, 6), '#ffefb8', 2.1, 8.42, -0.6)
    roofSpire.flush(group, undefined, 'central-spire', false)

    // Side wings and towers create a staggered palace silhouette.
    for (const side of [-1, 1]) {
      const wing = new BatchBuilder()
      wing.add(new BoxGeometry(2.2, 3.0, 3.0), stone, side * 4.2, 2.3, -1.2, 0.94)
      for (const y of [2.65, 3.86]) {
        wing.add(new BoxGeometry(2.34, 0.14, 3.16), gold, side * 4.2, y, -1.2)
        wing.add(new BoxGeometry(2.46, 0.06, 3.26), '#fff0c8', side * 4.2, y + 0.12, -1.2)
      }
      for (let i = -1; i <= 1; i++) {
        const wx = side * 4.2 + i * 0.68
        wing.add(new BoxGeometry(0.54, 0.8, 0.14), blueDeep, wx, 2.78, 0.3, 0.18)
        wing.add(new BoxGeometry(0.36, 0.62, 0.06), blueGlass, wx, 2.82, 0.4, 0.16)
        wing.add(new BoxGeometry(0.06, 0.6, 0.04), '#fff3c4', wx, 2.82, 0.46)
        const arch = new TorusGeometry(0.3, 0.055, 8, 18, Math.PI)
        wing.add(arch, gold, wx, 3.2, 0.48)
        wing.add(new BoxGeometry(0.62, 0.12, 0.18), '#fff0c8', wx, 2.38, 0.44)
      }
      for (const bx of [-0.94, 0.94]) {
        wing.add(new BoxGeometry(0.16, 2.7, 0.2), '#f2e2bf', side * 4.2 + bx, 2.3, 0.36)
        wing.add(new ConeGeometry(0.13, 0.24, 8), gold, side * 4.2 + bx, 3.76, 0.36)
      }
      wing.flush(group, undefined, 'central-wing', false)
      const wingRoof = addMesh(group, new ConeGeometry(2.0, 1.45, 4), creamRoof, 'central-spire', side * 4.2, 4.5, -1.2)
      wingRoof.rotation.y = Math.PI / 4
      // Two roof dormers make each wing a inhabited storey rather than a plain
      // box under a cone. They sit on the front roof slope, clear of the main
      // hall crest and the subject plots.
      const dormers = new BatchBuilder()
      for (const dx of [-0.62, 0.62]) {
        const wx = side * 4.2 + dx
        dormers.add(new BoxGeometry(0.58, 0.52, 0.36), '#f3e4c3', wx, 4.12, 0.5, 0.92)
        dormers.add(new BoxGeometry(0.36, 0.34, 0.06), blueDeep, wx, 4.14, 0.72, 0.16)
        dormers.add(new BoxGeometry(0.24, 0.26, 0.04), blueGlass, wx, 4.16, 0.77, 0.14)
        const dormerRoof = new ConeGeometry(0.46, 0.5, 4)
        dormerRoof.rotateY(Math.PI / 4)
        dormers.add(dormerRoof, creamRoof, wx, 4.58, 0.5)
        dormers.add(new SphereGeometry(0.07, 8, 6), gold, wx, 4.88, 0.5)
      }
      // A taller central gable gives each wing a second roof tier and a
      // readable storybook peak without touching the main hall crest.
      const gable = new BatchBuilder()
      const gx = side * 4.2
      gable.add(new BoxGeometry(1.0, 0.72, 0.42), '#f3e4c3', gx, 4.36, 0.62, 0.94)
      gable.add(new BoxGeometry(0.64, 0.52, 0.06), blueDeep, gx, 4.4, 0.86, 0.16)
      gable.add(new BoxGeometry(0.44, 0.4, 0.04), blueGlass, gx, 4.42, 0.91, 0.14)
      const gableRoof = new ConeGeometry(0.78, 0.86, 4)
      gableRoof.rotateY(Math.PI / 4)
      gable.add(gableRoof, creamRoof, gx, 5.12, 0.62)
      gable.add(new CylinderGeometry(0.06, 0.08, 0.34, 8), gold, gx, 5.68, 0.62)
      gable.add(new SphereGeometry(0.1, 8, 6), blueGlass, gx, 5.9, 0.62)
      gable.flush(group, undefined, 'central-gable', false)
      dormers.flush(group, undefined, 'central-dormer', false)
      palaceDetail.add(new BoxGeometry(2.4, 0.14, 3.2), gold, side * 4.2, 3.85, -1.2)
      addMesh(group, new CylinderGeometry(0.82, 0.95, 6.2, 12), stone, 'central-turret', side * 5.0, 4.0, 1.1)
      const turretRoof = addMesh(group, new ConeGeometry(1.2, 2.6, 12), creamRoof, 'central-spire', side * 5.0, 8.35, 1.1)
      turretRoof.rotation.y = Math.PI / 12
      addMesh(group, new SphereGeometry(0.16, 8, 6), '#ffd166', 'central-orb', side * 5.0, 9.8, 1.1)
      for (const y of [3.45, 6.3]) {
        palaceDetail.add(new BoxGeometry(3.2, 0.12, 0.3), gold, side * 4.2, y, 0.4)
        for (let i = -2; i <= 2; i++) {
          palaceDetail.add(new CylinderGeometry(0.06, 0.07, 0.38, 6), '#fff2cd', side * 4.2 + i * 0.67, y + 0.25, 0.4)
        }
      }
      addMesh(group, new ConeGeometry(0.78, 1.7, 10), gold, 'central-spire', side * 2.7, 7.4, -2.9)
      addMesh(group, new SphereGeometry(0.12, 8, 6), '#ffd166', 'central-orb', side * 2.7, 8.35, -2.9)
    }
  }

  if (palace) {
    // Shallow arcade columns frame the entrance from outside the doorway.
    for (const x of [-3.1, -2.4, 2.4, 3.1]) {
      const column = new CylinderGeometry(0.12, 0.15, 2.55, 10)
      palaceDetail.add(column, stone, x, 2.65, 1.95)
      palaceDetail.add(new BoxGeometry(0.36, 0.16, 0.36), gold, x, 3.96, 1.95)
    }
    // Staggered corner turrets link the wings to the central massing.
    for (const side of [-1, 1]) {
      const rear = addMesh(group, new CylinderGeometry(0.55, 0.68, 4.6, 10), stone, 'central-turret', side * 3.55, 3.1, -2.55)
      rear.castShadow = true
      const rearRoof = addMesh(group, new ConeGeometry(0.82, 1.45, 8), creamRoof, 'central-spire', side * 3.55, 6.1, -2.55)
      rearRoof.rotation.y = Math.PI / 8
      addMesh(group, new SphereGeometry(0.11, 8, 6), '#ffd166', 'central-orb', side * 3.55, 6.9, -2.55)
    }
  }

  if (!mature) {
    const lowHall = new BatchBuilder()
    lowHall.add(new BoxGeometry(3.8, 2.0, 3.0), '#f1e0bb', 0, 1.6, -0.4)
    const lowRoof = new ConeGeometry(2.75, 1.1, 4)
    lowRoof.rotateY(Math.PI / 4)
    lowHall.add(lowRoof, '#4d7f9b', 0, 3.15, -0.4)
    lowHall.add(new BoxGeometry(0.9, 1.4, 0.08), '#ffe6a0', 0, 1.5, 1.15)
    lowHall.flush(group, undefined, 'civic-hall', false)
  }
  // The public landmark follows town maturity. Low stages get a modest civic
  // pavilion; only mature towns carry the tall tower cluster and portal.
  if (stage >= 3) {
    // Two more arched upper-keep windows brighten the storey behind the dome.
    const upperWindows = new BatchBuilder()
    upperWindows.add(new TorusGeometry(0.32, 0.07, 8, 16, Math.PI), '#fff0c4', -0.95, 8.2, 0.74)
    upperWindows.add(new TorusGeometry(0.32, 0.07, 8, 16, Math.PI), '#fff0c4', 0.95, 8.2, 0.74)
    upperWindows.add(new BoxGeometry(0.52, 0.62, 0.05), '#ffe9ad', -0.95, 7.9, 0.72)
    upperWindows.add(new BoxGeometry(0.52, 0.62, 0.05), '#ffe9ad', 0.95, 7.9, 0.72)
    upperWindows.flush(group, undefined, 'central-window', false)

    // v43: a taller warm portal surround keeps the doorway clear while the
    // glowing crystal above the arch reads as the keep's second focal point.
    const portalGlow = new BatchBuilder()
    const portalArch = new TorusGeometry(1.72, 0.16, 10, 28, Math.PI)
    portalGlow.add(portalArch, '#f6d37a', 0, 3.9, 1.86)
    const innerArch = new TorusGeometry(1.52, 0.06, 8, 24, Math.PI)
    portalGlow.add(innerArch, '#fff3c4', 0, 3.9, 1.94)
    for (const side of [-1, 1]) {
      const portalColumn = new CylinderGeometry(0.24, 0.3, 3.2, 12)
      portalGlow.add(portalColumn, '#fff2cd', side * 1.72, 2.25, 1.86)
      portalGlow.add(new CylinderGeometry(0.34, 0.34, 0.16, 12), gold, side * 1.72, 3.95, 1.86)
      portalGlow.add(new CylinderGeometry(0.4, 0.4, 0.18, 12), gold, side * 1.72, 0.62, 1.86)
    }
    portalGlow.flush(group, undefined, 'central-door', false)
    const portalLight = new Mesh(
      new PlaneGeometry(2.8, 3.4),
      new MeshBasicMaterial({
        color: '#ffe6ae',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        toneMapped: false,
      }),
    )
    portalLight.position.set(0, 2.05, 1.75)
    portalLight.scale.set(1.16, 1, 1)
    portalLight.userData.type = 'central-door-light'
    group.add(portalLight)
    const portalCrystal = new BatchBuilder()
    const facadeGem = new OctahedronGeometry(0.5, 0)
    facadeGem.scale(1, 1.55, 1)
    portalCrystal.add(facadeGem, '#8fe0ff', 0, 8.15, 2.06)
    const gemHalo = new TorusGeometry(0.68, 0.055, 8, 24)
    portalCrystal.add(gemHalo, gold, 0, 8.15, 2.05)
    for (const side of [-1, 1]) {
      portalCrystal.add(new ConeGeometry(0.1, 0.36, 8), '#fff2bc', side * 0.68, 8.15, 2.06)
    }
    portalCrystal.flush(group, undefined, 'central-crystal', false)
    // Warm entrance recess, kept unobstructed by facade ornaments.
    addMesh(group, new BoxGeometry(3.0, 3.7, 0.16), '#7d5a3e', 'central-cap', 0, 2.1, 1.52).receiveShadow = true
    addMesh(group, new BoxGeometry(2.5, 3.15, 0.1), '#ffe3a0', 'central-door', 0, 2.0, 1.62).receiveShadow = true
    // A brighter golden inset makes the portal read from the panorama camera.
    const portalInset = new BatchBuilder()
    portalInset.add(new BoxGeometry(1.65, 2.55, 0.04), '#ffd98a', 0, 1.85, 1.69)
    portalInset.add(new BoxGeometry(1.35, 2.3, 0.04), '#fff9e2', 0, 1.85, 1.72)
    portalInset.add(new TorusGeometry(1.45, 0.045, 6, 24, Math.PI), '#fff1c2', 0, 3.7, 1.94)
    portalInset.flush(group, undefined, 'central-door', false)

    // A small glowing open book floats just above the entrance, clear of the
    // door opening. All pages and the halo are batched by colour.
    const upperAxis = new BatchBuilder()
    upperAxis.add(new CylinderGeometry(0.72, 0.92, 2.2, 12), '#f7e6c8', 0, 10.05, -1.5)
    upperAxis.add(new CylinderGeometry(0.58, 0.72, 2.1, 12), gold, 0, 11.7, -1.5)
    upperAxis.add(new ConeGeometry(0.82, 2.6, 12), creamRoof, 0, 13.6, -1.5)
    upperAxis.add(new CylinderGeometry(0.16, 0.2, 0.16, 12), gold, 0, 14.96, -1.5)
    upperAxis.add(new ConeGeometry(0.22, 0.5, 8), gold, 0, 15.25, -1.5)
    upperAxis.add(new SphereGeometry(0.1, 8, 6), '#fff3c4', 0, 15.56, -1.5)
    for (const [gx, gy] of [[-2.55, 4.55], [2.55, 4.55]] as const) {
      upperAxis.add(new CylinderGeometry(0.09, 0.11, 1.2, 8), '#fff2cd', gx, gy - 0.6, 1.78)
      upperAxis.add(new TorusGeometry(0.62, 0.09, 8, 20, Math.PI), '#fff3c4', gx, gy + 0.14, 1.8)
      upperAxis.add(new BoxGeometry(0.9, 0.9, 0.06), '#ffe9ad', gx, gy - 0.18, 1.78)
      upperAxis.add(new BoxGeometry(1.35, 0.11, 0.18), gold, gx, gy + 0.82, 1.8)
      upperAxis.add(new SphereGeometry(0.11, 8, 6), gold, gx, gy + 1.0, 1.8)
    }
    upperAxis.flush(group, undefined, 'central-trim', false)

    const bookGlow = new BatchBuilder()
    const bookArc = new TorusGeometry(1.2, 0.06, 8, 24, Math.PI)
    bookGlow.add(bookArc, '#ffe6a0', 0, 5.34, 2.06)
    const leftPage = new BoxGeometry(0.72, 0.06, 0.28)
    leftPage.rotateZ(-0.18)
    bookGlow.add(leftPage, '#fff8e2', -0.42, 5.28, 2.06)
    const rightPage = new BoxGeometry(0.72, 0.06, 0.28)
    rightPage.rotateZ(0.18)
    bookGlow.add(rightPage, '#fff8e2', 0.42, 5.28, 2.06)
    bookGlow.add(new SphereGeometry(0.1, 8, 6), '#ffd166', 0, 5.55, 2.08)
    bookGlow.flush(group, undefined, 'book-glow', false)
    addMesh(group, new SphereGeometry(0.3, 10, 8), '#fff4cf', 'central-orb', 0, 5.44, 2.06).castShadow = false

    // Large open-book knowledge crest above the doorway.
    const crestBacking = addMesh(group, new CylinderGeometry(1.05, 1.05, 0.12, 24), '#6a4b32', 'central-seal', 0, 4.55, 1.72)
    crestBacking.rotation.x = Math.PI / 2
    const crestRim = addMesh(group, new TorusGeometry(1.04, 0.1, 8, 28), gold, 'central-cap', 0, 4.55, 1.83)
    crestRim.castShadow = false
    addMesh(group, new OctahedronGeometry(0.28, 0), '#b58cd8', 'central-cap', 0, 4.55, 1.9)
    for (const side of [-1, 1]) {
      const page = addMesh(group, new BoxGeometry(0.82, 0.5, 0.07), '#fff7df', 'central-book', side * 0.44, 4.55, 1.9)
      page.rotation.z = side * 0.18
      palaceDetail.add(new BoxGeometry(0.55, 0.025, 0.03), '#d6bd8b', side * 0.42, 4.52 - (side + 1) * 0.06, 1.96)
    }
    // A slim stone arch surrounds the door without cutting into its glow.
    const archGeometry = new TorusGeometry(1.6, 0.12, 10, 28, Math.PI)
    const entranceDetail = new BatchBuilder()
    entranceDetail.add(archGeometry, '#f6d37a', 0, 3.7, 1.89)
    entranceDetail.add(new CylinderGeometry(0.11, 0.11, 2.8, 10), '#fff6dc', 0, 1.95, 1.74)
    for (const side of [-1, 1]) {
      const doorPanel = new BoxGeometry(1.02, 2.7, 0.06)
      doorPanel.rotateY(side * -0.16)
      entranceDetail.add(doorPanel, '#ffe9b5', side * 0.58, 1.95, 1.72)
      entranceDetail.add(new CylinderGeometry(0.22, 0.26, 3.4, 12), '#f3dfb5', side * 2.0, 2.15, 1.82)
      entranceDetail.add(new BoxGeometry(0.58, 0.2, 0.5), '#ffe6a0', side * 2.0, 3.88, 1.82)
      entranceDetail.add(new BoxGeometry(0.58, 0.16, 0.5), '#fff0c8', side * 2.0, 0.62, 1.82)
      entranceDetail.add(new CylinderGeometry(0.07, 0.09, 1.15, 8), '#c9a875', side * 2.75, 2.95, 2.0)
      entranceDetail.add(new BoxGeometry(0.34, 0.12, 0.34), gold, side * 2.75, 3.57, 2.0)
      entranceDetail.add(new BoxGeometry(0.24, 0.34, 0.24), '#fff2cd', side * 2.75, 2.25, 2.0)
      addMesh(group, new SphereGeometry(0.19, 10, 8), '#ffd98a', 'central-door', side * 2.75, 2.15, 2.0).castShadow = false
    }
    entranceDetail.flush(group, undefined, 'entrance-detail', false)

    // Small arcaded side galleries add facade depth from the panorama camera
    // while leaving the glowing portal and subject emblems unobstructed.
    const galleryDetail = new BatchBuilder()
    for (const side of [-1, 1]) {
      for (const dx of [1.15, 2.1]) {
        const gx = side * (2.1 + dx)
        galleryDetail.add(new CylinderGeometry(0.07, 0.09, 1.0, 8), '#fff2cd', gx, 2.35, 1.7)
        galleryDetail.add(new TorusGeometry(0.19, 0.04, 6, 14, Math.PI), gold, gx, 2.87, 1.74)
        galleryDetail.add(new BoxGeometry(0.28, 0.4, 0.04), '#ffe9ad', gx, 2.58, 1.72)
      }
      galleryDetail.add(new BoxGeometry(2.15, 0.12, 0.2), '#fff0c8', side * 3.2, 2.9, 1.74)
    }
    galleryDetail.flush(group, undefined, 'central-trim', false)

    if (stage >= 4) {
      // A large open book crowns the facade; it replaces the smaller plaque
      // seal when the town reaches stage 3.
      for (const side of [-1, 1]) {
        const cover = addMesh(group, new BoxGeometry(1.55, 0.12, 0.86), gold, 'central-book', side * 0.82, 11.1, 1.5)
        cover.rotation.z = side * 0.16
        const page = addMesh(group, new BoxGeometry(1.42, 0.1, 0.78), '#fff7df', 'central-book', side * 0.82, 11.19, 1.58)
        page.rotation.z = side * 0.16
        for (let i = 0; i < 3; i++) {
          palaceDetail.add(new BoxGeometry(0.7, 0.025, 0.03), '#d6bd8b', side * (0.52 + i * 0.05), 11.27 - i * 0.08, 1.66)
        }
      }
      addMesh(group, new OctahedronGeometry(0.34, 0), '#b58cd8', 'central-orb', 0, 11.55, 1.7)
    }

    palaceDetail.flush(group, undefined, 'central-trim', false)
    if (palace) {
      // v143: arched window banks, cornice bands and corner buttresses give the
      // keep and its front hall real facade depth at panorama scale. All parts
      // are merged through the existing palaceDetail batch by colour.
      const facadeWindows = new BatchBuilder()
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const y = 1.55 + i * 0.92
          const wx = side * (0.55 + i * 0.06)
          facadeWindows.add(new BoxGeometry(0.66, 0.8, 0.12), '#2d6fa3', wx, y, 1.76, 0.2)
          facadeWindows.add(new BoxGeometry(0.44, 0.62, 0.05), '#8fe0ff', wx, y + 0.02, 1.84, 0.2)
          facadeWindows.add(new BoxGeometry(0.08, 0.62, 0.04), '#fff3c4', wx, y + 0.02, 1.89)
          const arch = new TorusGeometry(0.32, 0.07, 8, 18, Math.PI)
          arch.rotateZ(side * 0.03)
          facadeWindows.add(arch, '#fff0c8', wx, y + 0.37, 1.9)
          facadeWindows.add(new BoxGeometry(0.76, 0.12, 0.16), gold, wx, y - 0.44, 1.86)
        }
        const buttressX = side * 2.85
        facadeWindows.add(new BoxGeometry(0.28, 3.2, 0.26), '#f2e2bf', buttressX, 2.65, 1.72)
        facadeWindows.add(new ConeGeometry(0.2, 0.34, 8), gold, buttressX, 4.42, 1.72)
        // Dormer-like upper windows on the keep shoulder, clear of the crest.
        for (let i = 0; i < 2; i++) {
          const y = 6.35 + i * 0.82
          facadeWindows.add(new BoxGeometry(0.38, 0.5, 0.05), '#66c7ff', side * (1.1 + i * 0.18), y, 1.56, 0.22)
          facadeWindows.add(new TorusGeometry(0.22, 0.04, 8, 16, Math.PI), gold, side * (1.1 + i * 0.18), y + 0.25, 1.6)
        }
      }
      for (const y of [2.12, 3.04, 3.96, 4.88]) {
        facadeWindows.add(new BoxGeometry(6.7, 0.07, 0.11), gold, 0, y, 1.83)
      }
      facadeWindows.flush(group, undefined, 'central-facade', false)
    }




    // v46: the keep advances its upper storey and roof rows with arched
    // niches and slim columns, so the central facade reads as real masonry.
    const keepFacadeDetail = new BatchBuilder()
    for (const [x, z, y] of [[-2.2, 2.05, 3.0], [2.2, 2.05, 3.0], [-1.1, 3.0, 2.4], [1.1, 3.0, 2.4]] as const) {
      keepFacadeDetail.add(new BoxGeometry(0.34, 0.46, 0.05), '#e6c99a', x, y, z)
      keepFacadeDetail.add(new TorusGeometry(0.18, 0.04, 6, 14, Math.PI), gold, x, y + 0.22, z + 0.04)
      keepFacadeDetail.add(new CylinderGeometry(0.05, 0.06, 0.6, 8), '#fff2cd', x, y - 0.35, z + 0.04)
    }
    for (const [y, width, depth] of [[4.3, 6.7, 4.5], [8.85, 4.0, 4.0]] as const) {
      keepFacadeDetail.add(new BoxGeometry(width, 0.1, depth), '#f6e3bb', 0, y, -0.6)
      keepFacadeDetail.add(new BoxGeometry(width + 0.14, 0.05, depth + 0.14), gold, 0, y + 0.1, -0.6)
    }
    keepFacadeDetail.flush(group, undefined, 'central-trim', false)

    // v45: seven purposefully unequal towers. Two broad front towers frame the
    // entrance, a narrow central spire rises behind them, and three shorter
    // rear turrets recede into the hillside. Radii vary almost 2x, roof profiles
    // differ by tower, and every part remains inside the keep footprint and
    // below local y=16.
    const keepTowers = new BatchBuilder()
    const keepWindows = new BatchBuilder()
    const keepFiligree = new BatchBuilder()
    const keepFlags = new BatchBuilder()
    const keepCluster: Array<{
      x: number
      z: number
      radius: number
      baseY: number
      height: number
      roofHeight: number
      roofSides: number
      roofColor: string
      crown: 'spire' | 'dome' | 'crenel' | 'pyramid'
    }> = [
      { x: -4.95, z: 2.05, radius: 0.92, baseY: 2.0, height: 5.9, roofHeight: 2.1, roofSides: 10, roofColor: creamRoof, crown: 'spire' },
      { x: 4.95, z: 2.05, radius: 0.78, baseY: 2.0, height: 5.2, roofHeight: 1.6, roofSides: 8, roofColor: gold, crown: 'spire' },
      { x: 0, z: -3.3, radius: 0.56, baseY: 6.4, height: 4.6, roofHeight: 2.5, roofSides: 12, roofColor: creamRoof, crown: 'spire' },
      { x: -5.2, z: -2.8, radius: 0.58, baseY: 3.1, height: 3.2, roofHeight: 1.0, roofSides: 10, roofColor: creamRoof, crown: 'dome' },
      { x: 5.2, z: -2.8, radius: 0.52, baseY: 3.1, height: 2.9, roofHeight: 1.15, roofSides: 6, roofColor: gold, crown: 'crenel' },
      { x: -2.8, z: -4.6, radius: 0.64, baseY: 2.8, height: 3.4, roofHeight: 1.3, roofSides: 4, roofColor: creamRoof, crown: 'pyramid' },
      { x: 2.9, z: -4.5, radius: 0.5, baseY: 2.8, height: 3.0, roofHeight: 1.2, roofSides: 4, roofColor: gold, crown: 'pyramid' },
    ]
    keepCluster.forEach((tower, i) => {
      const { x, z, radius, baseY, height, roofHeight, roofSides, roofColor: towerRoof, crown } = tower
      const topY = baseY + height
      // The shaft is a stepped stack: a wider footing, a main drum and a thin
      // upper collar. The collar reads as a separate storey at panorama scale.
      keepTowers.add(new CylinderGeometry(radius * 1.08, radius * 1.28, 0.55, 12), stone, x, baseY + 0.28, z)
      keepTowers.add(new CylinderGeometry(radius, radius * 1.12, height, 12), stone, x, baseY + height / 2, z)
      for (const [ringY, ringRadius] of [
        [baseY + height * 0.26, radius * 1.2],
        [baseY + height * 0.5, radius * 1.26],
        [topY - 0.22, radius * 1.16],
      ] as const) {
        keepTowers.add(new CylinderGeometry(ringRadius, ringRadius * 1.04, 0.16, 12), gold, x, ringY, z)
      }
      // Buttresses give the cylinders depth and make the wider towers look
      // structural rather than like plain pegs.
      for (const side of [-1, 1]) {
        keepTowers.add(new BoxGeometry(0.2, height * 0.72, 0.28), trim, x + side * radius * 0.94, baseY + height * 0.4, z + radius * 0.38)
        const filigreeArc = new TorusGeometry(radius * 0.28, 0.035, 6, 14, Math.PI)
        keepFiligree.add(filigreeArc, gold, x + side * radius * 0.44, baseY + height * 0.6, z + radius * 0.78)
        keepFiligree.add(
          new BoxGeometry(0.06, height * 0.5, 0.06),
          gold,
          x + side * radius * 0.72,
          baseY + height * 0.48,
          z + radius * 0.86,
        )
      }
      const roofBase = topY + 0.12
      if (crown === 'dome') {
        const dome = new SphereGeometry(radius * 1.28, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2)
        dome.scale(1, 0.72, 1)
        keepTowers.add(dome, towerRoof, x, roofBase, z)
      } else if (crown === 'crenel') {
        keepTowers.add(new CylinderGeometry(radius * 1.2, radius * 1.2, 0.42, 10), towerRoof, x, roofBase + 0.2, z)
        for (let j = 0; j < 6; j++) {
          const a = (j / 6) * Math.PI * 2
          keepTowers.add(
            new BoxGeometry(0.2, 0.34, 0.2),
            towerRoof,
            x + Math.cos(a) * radius * 1.1,
            roofBase + 0.55,
            z + Math.sin(a) * radius * 1.1,
          )
        }
      } else {
        const roof = new ConeGeometry(radius * (crown === 'pyramid' ? 1.5 : 1.34), roofHeight, roofSides)
        roof.rotateY(Math.PI / roofSides)
        keepTowers.add(roof, towerRoof, x, roofBase + roofHeight / 2, z)
      }
      const finialBase = crown === 'dome' ? roofBase + radius * 0.9
        : crown === 'crenel' ? roofBase + 0.62
        : roofBase + roofHeight
      keepTowers.add(new SphereGeometry(0.13, 8, 6), '#ffd166', x, finialBase + 0.05, z)
      keepTowers.add(new ConeGeometry(0.08, 0.34, 8), gold, x, finialBase + 0.3, z)

      // Arched gold-and-cream windows on the front and side faces. The two
      // front towers get larger paired windows; rear turrets get one each.
      const windowZ = z + radius * 0.98
      const windowY = baseY + height * 0.58
      keepWindows.add(new BoxGeometry(radius * 0.62, 0.62, 0.06), '#ffe9ad', x, windowY, windowZ)
      for (const wy of i < 2 ? [baseY + height * 0.3, windowY] : [windowY]) {
        keepWindows.add(new TorusGeometry(radius * 0.34, 0.045, 6, 14, Math.PI), gold, x, wy + 0.3, windowZ + 0.04)
        keepWindows.add(new BoxGeometry(radius * 0.52, 0.5, 0.05), '#ffe9ad', x, wy, windowZ + 0.02)
      }
      if (i < 2) {
        for (const side of [-1, 1]) {
          keepWindows.add(new TorusGeometry(0.14, 0.035, 6, 12, Math.PI), gold, x + side * radius * 0.72, windowY + 0.2, z + radius * 0.74)
          keepWindows.add(new BoxGeometry(0.2, 0.34, 0.04), '#ffe9ad', x + side * radius * 0.72, windowY, z + radius * 0.76)
        }
      }
      // Pennants are largest on the front pair and smallest on the rear three.
      const flagY = finialBase + 0.62
      keepFlags.add(new CylinderGeometry(0.024, 0.024, 0.68, 6), '#7a5a43', x, flagY, z)
      const pennant = new BoxGeometry(i < 3 ? 0.46 : 0.3, i < 3 ? 0.28 : 0.2, 0.04)
      pennant.rotateY(i % 2 === 0 ? 0.28 : -0.28)
      keepFlags.add(pennant, i % 3 === 0 ? gold : '#d97591', x + 0.2, flagY + 0.24, z)
    })
    keepTowers.flush(group, undefined, 'central-turret', false)
    keepWindows.flush(group, undefined, 'central-window', false)
    keepFiligree.flush(group, undefined, 'central-trim', false)
    keepFlags.flush(group, undefined, 'central-flag', false)
  } else {
    const council = new BatchBuilder()
    const timber = '#a87b50'
    const stone = '#efe0bf'
    const roof = '#4d7f9b'
    const gold = '#d8ad63'
    council.add(new CylinderGeometry(3.0, 3.2, 0.28, 24), stone, 0, 0.85, 0)
    for (const side of [-1, 1]) {
      council.add(new CylinderGeometry(0.11, 0.14, 2.0, 8), timber, side * 1.15, 1.95, 0.7)
      council.add(new CylinderGeometry(0.11, 0.14, 2.0, 8), timber, side * 1.15, 1.95, -0.7)
    }
    council.add(new BoxGeometry(3.0, 0.2, 2.1), stone, 0, 3.05, 0)
    const councilRoof = new ConeGeometry(2.05, 0.9, 4)
    councilRoof.rotateY(Math.PI / 4)
    council.add(councilRoof, roof, 0, 3.6, 0)
    council.add(new BoxGeometry(2.4, 0.08, 0.08), gold, 0, 4.12, 0)
    council.add(new OctahedronGeometry(0.16, 0), '#8fe0ff', 0, 4.28, 0)
    council.flush(group, undefined, 'civic-pavilion', false)
  }

  if (mature && streak >= 3) {
    addFlag(group, '#e8b94a', 12.1, -3.6)
    addFlag(group, '#d97591', 12.1, -4.4)
  }
}
/** A readable 3D crest mounted on the facade of a modelled subject building. */
function addModelBuildingCrest(group: Group, subject: string, theme: string, stage: number): void {
  if (stage < 3) return
  const crest = new Group()
  crest.userData = { type: 'model-crest' }
  const y = stage >= 5 ? 3.3 : 2.85
  const z = 2.0
  const gold = '#f6d477'
  const cream = '#fff3d2'
  addMesh(crest, new CylinderGeometry(0.62, 0.62, 0.1, 24), darkenColor(theme, 0.65), 'model-crest-back', 0, y, z).rotation.x = Math.PI / 2
  addMesh(crest, new TorusGeometry(0.54, 0.06, 8, 24), gold, 'model-crest-rim', 0, y, z + 0.08)
  switch (subject) {
    case 'chinese': {
      addMesh(crest, new BoxGeometry(0.72, 0.5, 0.05), cream, 'model-crest', 0, y, z + 0.12)
      for (const dx of [-0.42, 0.42]) addMesh(crest, new CylinderGeometry(0.045, 0.045, 0.62, 8), '#9a6d3c', 'model-crest', dx, y, z + 0.12)
      break
    }
    case 'mathematics':
    case 'math': {
      addMesh(crest, new TorusGeometry(0.28, 0.06, 8, 20, Math.PI), gold, 'model-crest', 0, y + 0.06, z + 0.14)
      for (const dx of [-0.28, 0.28]) addMesh(crest, new BoxGeometry(0.08, 0.52, 0.07), gold, 'model-crest', dx, y - 0.25, z + 0.14)
      break
    }
    case 'english': {
      addMesh(crest, new CylinderGeometry(0.42, 0.42, 0.08, 6), gold, 'model-crest', 0, y, z + 0.14).rotation.x = Math.PI / 2
      for (const dx of [-0.19, 0, 0.19]) addMesh(crest, new BoxGeometry(0.13, 0.26, 0.05), cream, 'model-crest', dx, y, z + 0.2)
      break
    }
    case 'ethics_law':
    case 'politics': {
      addMesh(crest, new CylinderGeometry(0.04, 0.04, 0.7, 8), gold, 'model-crest', 0, y, z + 0.14)
      addMesh(crest, new BoxGeometry(0.85, 0.06, 0.06), gold, 'model-crest', 0, y + 0.3, z + 0.14)
      for (const dx of [-0.42, 0.42]) addMesh(crest, new CylinderGeometry(0.14, 0.14, 0.03, 14), cream, 'model-crest', dx, y - 0.08, z + 0.14)
      break
    }
    case 'art': {
      addMesh(crest, new CylinderGeometry(0.36, 0.36, 0.05, 18), cream, 'model-crest', 0, y, z + 0.14).rotation.x = Math.PI / 2
      for (const [dx, dy, c] of [[-0.16, 0.09, '#f28787'], [0.05, 0.18, '#f2c94c'], [0.17, -0.11, '#74b9e8']] as const) addMesh(crest, new SphereGeometry(0.065, 8, 6), c, 'model-crest', dx, y + dy, z + 0.19)
      break
    }
    case 'pe_health':
    case 'physical_education': {
      addMesh(crest, new SphereGeometry(0.32, 12, 10), cream, 'model-crest', 0, y, z + 0.16)
      for (const dx of [-0.42, 0.42]) addMesh(crest, new CylinderGeometry(0.03, 0.03, 0.72, 8), cream, 'model-crest', dx, y, z + 0.18)
      break
    }
    case 'personal_social': {
      addMesh(crest, new SphereGeometry(0.32, 14, 10), '#74b9e8', 'model-crest', 0, y, z + 0.15)
      addMesh(crest, new TorusGeometry(0.42, 0.03, 8, 20), gold, 'model-crest', 0, y, z + 0.17).rotation.y = Math.PI / 5
      break
    }
    case 'information_technology':
    case 'computing': {
      addMesh(crest, new CylinderGeometry(0.14, 0.2, 0.68, 12), theme, 'model-crest', 0, y, z + 0.16).rotation.x = Math.PI / 2
      addMesh(crest, new TorusGeometry(0.15, 0.03, 8, 16), gold, 'model-crest', 0, y + 0.28, z + 0.26)
      break
    }
    default:
      addMesh(crest, new OctahedronGeometry(0.3, 0), theme, 'model-crest', 0, y, z + 0.15)
  }
  group.add(crest)
}

/**
 * v103: give every unmodelled subject a readable landmark silhouette instead
 * of a generic cottage. These remain real plot geometry, keep the original
 * compact scale for unmodelled subjects, and never touch progress data.
 */
function addCompactSubjectLandmark(group: Group, subject: string, theme: string, stage: number): void {
  const known = new Set([
    'science', 'physics', 'chemistry', 'biology', 'music', 'geography', 'history',
    'computing', 'information_technology', 'politics', 'ethics_law',
  ])
  if (!known.has(subject)) return
  const batch = new BatchBuilder()
  const stone = '#f2dfb8'
  const gold = '#f2cb63'
  const pale = '#e8f8fb'
  const dark = darkenColor(theme, 0.68)
  const rise = stage >= 4 ? 0.24 : 0

  const addRing = (radius: number, tube: number, x: number, y: number, z: number, color: string, rotateX = 0, rotateY = 0): void => {
    const ring = new TorusGeometry(radius, tube, 8, 28)
    if (rotateX) ring.rotateX(rotateX)
    if (rotateY) ring.rotateY(rotateY)
    batch.add(ring, color, x, y, z)
  }

  switch (subject) {
    case 'science':
    case 'physics':
    case 'chemistry': {
      batch.add(new CylinderGeometry(0.95, 1.12, 0.42, 20), stone, 0, 1.95 + rise, -0.55)
      const dome = new SphereGeometry(0.94, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2)
      batch.add(dome, pale, 0, 2.16 + rise, -0.55)
      addRing(0.94, 0.055, 0, 2.16 + rise, -0.55, gold, Math.PI / 2)
      addRing(0.66, 0.045, 0, 2.16 + rise, -0.55, theme, 0, 0.7)
      for (const side of [-1, 1]) {
        batch.add(new CylinderGeometry(0.14, 0.18, 0.95, 10), '#d8f4ff', side * 0.6, 2.22 + rise, -0.05)
        batch.add(new SphereGeometry(0.17, 10, 8), theme, side * 0.6, 2.72 + rise, -0.05)
      }
      break
    }
    case 'biology': {
      batch.add(new CylinderGeometry(1.05, 1.2, 0.4, 18), stone, 0, 1.95 + rise, -0.55)
      const greenhouse = new SphereGeometry(1.0, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2)
      batch.add(greenhouse, '#cbe8b6', 0, 2.15 + rise, -0.55)
      addRing(1.0, 0.06, 0, 2.15 + rise, -0.55, gold, Math.PI / 2)
      for (const x of [-0.55, 0.55]) {
        batch.add(new CylinderGeometry(0.05, 0.07, 0.8, 8), '#5d8f47', x, 2.35 + rise, 0.02)
        const leaf = new SphereGeometry(0.34, 10, 7)
        leaf.scale(1.5, 0.55, 0.8)
        batch.add(leaf, '#79bd62', x + 0.18, 2.7 + rise, 0.02)
      }
      break
    }
    case 'music': {
      batch.add(new BoxGeometry(2.2, 0.28, 1.25), dark, 0, 2.05 + rise, -0.45)
      const lid = new BoxGeometry(1.95, 0.1, 1.05)
      lid.rotateZ(-0.3)
      batch.add(lid, theme, 0.18, 2.42 + rise, -0.45)
      for (const x of [-0.75, 0.75]) batch.add(new CylinderGeometry(0.08, 0.1, 0.5, 8), stone, x, 1.82 + rise, -0.45)
      batch.add(new CylinderGeometry(0.06, 0.07, 0.75, 8), gold, -0.82, 2.62 + rise, 0.35)
      batch.add(new SphereGeometry(0.2, 10, 8), gold, -1.02, 2.25 + rise, 0.35)
      break
    }
    case 'geography': {
      batch.add(new CylinderGeometry(0.22, 0.3, 0.7, 12), stone, 0, 1.85 + rise, -0.55)
      batch.add(new SphereGeometry(0.85, 18, 12), '#76c5df', 0, 2.78 + rise, -0.55)
      addRing(0.88, 0.06, 0, 2.78 + rise, -0.55, gold, 0, 0.5)
      addRing(0.85, 0.05, 0, 2.78 + rise, -0.55, theme, Math.PI / 2)
      batch.add(new ConeGeometry(0.22, 0.42, 8), '#f6e2ab', 0, 3.72 + rise, -0.55)
      break
    }
    case 'history': {
      for (const x of [-1.02, -0.52, 0.52, 1.02]) {
        batch.add(new CylinderGeometry(0.12, 0.15, 1.35, 12), stone, x, 2.3 + rise, -0.45)
      }
      batch.add(new BoxGeometry(2.5, 0.18, 0.45), stone, 0, 3.05 + rise, -0.45)
      const pediment = new ConeGeometry(1.42, 0.55, 3)
      pediment.rotateY(Math.PI)
      batch.add(pediment, theme, 0, 3.35 + rise, -0.45)
      const scroll = new BoxGeometry(1.0, 0.52, 0.08)
      scroll.rotateZ(0.08)
      batch.add(scroll, '#fff6dc', 0, 2.42 + rise, -0.18)
      break
    }
    case 'computing':
    case 'information_technology': {
      batch.add(new BoxGeometry(1.8, 1.2, 0.22), '#243d55', 0, 2.45 + rise, -0.42)
      batch.add(new BoxGeometry(1.5, 0.9, 0.06), theme, 0, 2.45 + rise, -0.28)
      for (let i = 0; i < 3; i++) {
        batch.add(new BoxGeometry(0.9 - i * 0.15, 0.07, 0.05), '#e8f8fb', -0.18, 2.7 + rise - i * 0.22, -0.23)
      }
      batch.add(new BoxGeometry(0.28, 0.5, 0.28), stone, 0, 1.62 + rise, -0.42)
      break
    }
    case 'politics':
    case 'ethics_law': {
      for (const x of [-0.95, 0.95]) batch.add(new CylinderGeometry(0.13, 0.17, 1.5, 12), stone, x, 2.2 + rise, -0.5)
      batch.add(new BoxGeometry(2.3, 0.16, 0.35), stone, 0, 3.0 + rise, -0.5)
      batch.add(new CylinderGeometry(0.05, 0.06, 1.25, 8), gold, 0, 2.9 + rise, -0.05)
      batch.add(new BoxGeometry(1.65, 0.09, 0.1), gold, 0, 3.42 + rise, -0.05)
      for (const side of [-1, 1]) {
        batch.add(new CylinderGeometry(0.03, 0.03, 0.42, 6), gold, side * 0.8, 3.18 + rise, -0.05)
        batch.add(new CylinderGeometry(0.25, 0.25, 0.08, 14), theme, side * 0.8, 2.96 + rise, -0.05)
      }
      break
    }
    default: {
      batch.add(new CylinderGeometry(0.9, 1.05, 0.4, 18), stone, 0, 2.0 + rise, -0.5)
      batch.add(new ConeGeometry(1.0, 0.85, 8), theme, 0, 2.62 + rise, -0.5)
      addRing(0.58, 0.06, 0, 2.08 + rise, 0.14, gold)
      for (const side of [-1, 1]) {
        batch.add(new BoxGeometry(0.14, 0.6, 0.14), pale, side * 0.52, 2.6 + rise, -0.5)
      }
      break
    }
  }
  batch.flush(group, subject, 'compact-landmark', false)
}

/** A single subject plot: either a hut, cottage, tower or grand castle. */
export function buildTower(
  tower: CastleTower,
  xOffset: number,
  zOffset = 0,
  options: {
    ornamentalLandmarks?: boolean
    artBuilding?: boolean
    compact?: boolean
    stageOverride?: number
  } = {},
): Group {
  const group = new Group()
  const stage = (options.stageOverride ?? buildingStage(tower)) as CastleStage
  const theme = roofColor(tower.subject)
  group.userData.subject = tower.subject
  group.userData.stage = stage
  group.userData.progress = masteryRatio(tower)
  group.position.set(xOffset, 0, zOffset)

  const plotRadius = stage >= 5 ? 3.4 : stage >= 4 ? 3.2 : stage >= 3 ? 3.0 : 2.8
  // A faint scalloped dark band grounds the plot before the stone rim is
  // laid on top; it stays within the plot radius, never a large shadow plane.
  const contact = new BatchBuilder()
  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 2
    contact.add(
      new CylinderGeometry(0.38, 0.44, 0.035, 10),
      i % 2 === 0 ? '#35593e' : '#446a4a',
      Math.cos(angle) * plotRadius * 0.55,
      0.53,
      Math.sin(angle) * plotRadius * 0.55,
    )
  }
  contact.flush(group, tower.subject, 'contact-shadow', false)
  // A low grass terrace with a stone rim ties each plot to the lawn.
  const rim = addMesh(
    group,
    new CylinderGeometry(plotRadius + 0.12, plotRadius + 0.3, 0.26, 36),
    '#b8a679',
    'plot',
    0,
    0.3,
    0,
  )
  // Low stone kerbs and a narrow approach give every plot a deliberate
  // boundary instead of an abrupt circle cut into the lawn.
  const kerb = new BatchBuilder()
  for (let i = 0; i < 16; i++) {
    const angle = (i / 16) * Math.PI * 2
    if (Math.abs(angle - Math.PI / 2) < 0.28) continue
    const geo = new BoxGeometry(0.34, 0.16, 0.16)
    geo.rotateY(-angle)
    kerb.add(geo, '#dfcba2', Math.cos(angle) * (plotRadius - 0.02), 0.58, Math.sin(angle) * (plotRadius - 0.02))
  }
  kerb.flush(group, tower.subject, 'plot-kerb', false)
  rim.receiveShadow = true
  const lawn = addMesh(
    group,
    new CylinderGeometry(plotRadius, plotRadius + 0.1, 0.1, 36),
    '#8cc672',
    'plot',
    0,
    0.47,
    0,
  )
  lawn.receiveShadow = true
  if (!options.artBuilding) {
    addMesh(
      group,
      new BoxGeometry(1.7, 0.18, 0.7),
      theme,
      'plot-gate',
      0,
      0.58,
      plotRadius + 0.08,
      tower.subject,
    )
  }

  const buildingScale = stage >= 5 ? 2 : stage >= 4 ? 1.7 : stage >= 3 ? 1.35 : 1.1
  // A smooth growth cue inside each of the four structural tiers keeps the
  // five-stage HUD legible without changing the real mastery computation.
  const growth = 0.88 + 0.12 * masteryRatio(tower)
  const buildings = new Group()
  buildings.userData.type = 'buildings'
  buildings.scale.setScalar(buildingScale * growth)
  group.add(buildings)

  if (options.compact) {
    // Low terrace outpost: visible as a lived-in part of the town without
    // competing with the storybook subject landmarks.
    addMesh(group, new BoxGeometry(1.7, 0.9, 1.3), '#efd7ac', 'building', 0, 0.95, 0.5, tower.subject)
    const roof = addMesh(group, new ConeGeometry(1.35, 0.75, 4), theme, 'roof', 0, 1.78, 0.5)
    roof.rotation.y = Math.PI / 4
    addMesh(group, new BoxGeometry(0.44, 0.52, 0.08), darkenColor(theme, 0.6), 'door', 0, 0.9, 1.16, tower.subject)
    for (const x of [-0.52, 0.52]) {
      addMesh(group, new BoxGeometry(0.2, 0.26, 0.06), '#ffe6a0', 'window-light', x, 1.12, 1.16)
    }
    addMesh(group, new BoxGeometry(0.3, 0.36, 0.3), '#a85d45', 'chimney', 0.44, 2.0, -0.24)
    addCompactSubjectLandmark(group, tower.subject, theme, stage)
  } else if (options.artBuilding) {
    // The Blender building owns the whole plot: plinth, door, steps and
    // garden are part of the model, so nothing procedural is added here.
  } else {
    if (stage <= 1) buildHut(buildings, theme, tower.subject)
    else if (stage === 2) buildCottage(buildings, theme, tower.subject)
    else if (stage === 3) buildWatchtower(buildings, theme, tower.subject)
    else buildGrandCastle(buildings, theme, tower.subject)
    addSubjectThemeProp(buildings, tower.subject, theme)
    if (FEATURED_SUBJECTS.includes(tower.subject) && options.ornamentalLandmarks !== false) {
      addSubjectSignatureBuilding(buildings, tower.subject, theme)
      addStorybookLandmark(buildings, tower.subject, theme)
    }
  }

  // The v3 GLB owns the architecture, courtyard and subject silhouette.
  // The old procedural facade/emblem stack was added when only generic huts
  // existed; keeping it on top buried the modelled roofs and overwhelmed the
  // panorama. It remains only for non-GLB fallback plots.
  if (!options.artBuilding) {
    addCourtyardAnnex(group, theme, tower.subject, stage)
    addStorybookFacadeDetail(group, theme, tower.subject, 0.78, 2.68, 1.25, 1.05, 0.78)
    addSubjectLandmark(group, tower.subject, theme)
    addV63SubjectIdentity(group, tower.subject, theme)
    addBuildingFacadeBadge(group, tower.subject, theme, stage)
    addSubjectTotem(group, tower.subject, theme, stage)
    addSubjectEntranceBadge(group, tower.subject, theme)
    addSubjectPlotFacadeDetail(group, tower.subject, theme)
    addSubjectRoofCrest(group, tower.subject, theme, stage)
    if (stage >= 4) {
      addThemeFacades(group, tower.subject, theme, -2.15, -0.75, 1)
      addThemeFacades(group, tower.subject, theme, 2.15, -0.75, 1)
    }
  }

  // All of a subject's progress bricks merge into one mesh — one draw call
  // per subject instead of one per domain.
  const brickBatch = new BatchBuilder()
  const brickGeometry = new BoxGeometry(BRICK_SIZE.x, BRICK_SIZE.y, BRICK_SIZE.z)
  tower.floors.forEach((floor, index) => {
    const brickCount = Math.min(calcBrickCount(floor), MAX_BRICKS_PER_FLOOR)
    const rowGap = Math.min(0.34, 3.4 / Math.max(1, tower.floors.length))
    const rowZ = FACADE_Z + 1.3 + index * rowGap
    const rowY = 0.5 + index * 0.006
    const perRow = brickCount
    for (let i = 0; i < brickCount; i++) {
      const col = i % perRow
      const x = (col - (perRow - 1) / 2) * 0.3
      brickBatch.add(brickGeometry, '#f6d37c', x, rowY, rowZ)
    }
  })
  const brickRoot = new Group()
  brickRoot.userData = { type: 'bricks', subject: tower.subject }
  brickBatch.flush(brickRoot, tower.subject, 'brick')
  group.add(brickRoot)

  // Every visible mesh in a subject plot must resolve back to that subject
  // so taps on roofs, trees and the plot itself still select the tower.
  group.traverse((obj) => {
    if ((obj as Mesh).isMesh) {
      ;(obj.userData as { subject?: string }).subject = tower.subject
    }
  })

  return group
}

function buildHut(group: Group, theme: string, subject: string): void {
  addMesh(group, new BoxGeometry(2, 1.15, 1.8), '#e8c99d', 'building', 0, 1, 0, subject)
  const roof = addMesh(group, new ConeGeometry(1.65, 1.1, 4), theme, 'roof', 0, 2.12, 0)
  roof.rotation.y = Math.PI / 4
  addMesh(group, new BoxGeometry(0.6, 0.16, 0.5), '#b88a5a', 'door-step', 0, 0.4, 1.08)
  addMesh(
    group,
    new BoxGeometry(0.55, 0.7, 0.08),
    darkenColor(theme, 0.6),
    'door',
    0,
    0.72,
    0.92,
    subject,
  )
  for (const x of [-0.76, 0.76]) {
    addMesh(group, new BoxGeometry(0.28, 0.38, 0.06), '#ffe6a0', 'window-light', x, 1.02, 0.93)
  }
  addSubjectSignature(group, subject, 1.78, theme)
  addStorybookFacadeDetail(group, theme, subject, 1.0, 0.9, 1.0, 1.15, 0.9)
}

function buildCottage(group: Group, theme: string, subject: string): void {
  addMesh(group, new BoxGeometry(2.3, 1.55, 2), '#f0d8ab', 'building', 0, 1.15, 0, subject)
  const roof = addMesh(group, new ConeGeometry(1.85, 1.35, 4), theme, 'roof', 0, 2.6, 0)
  roof.rotation.y = Math.PI / 4
  addMesh(group, new BoxGeometry(0.85, 0.18, 0.62), '#b88a5a', 'door-step', 0, 0.42, 1.18)
  addMesh(
    group,
    new BoxGeometry(0.6, 0.85, 0.08),
    darkenColor(theme, 0.6),
    'door',
    0,
    0.78,
    1.04,
    subject,
  )
  for (const x of [-0.83, 0.83]) {
    addMesh(group, new BoxGeometry(0.3, 0.48, 0.06), '#ffe6a0', 'window-light', x, 1.18, 1.04)
  }
  addMesh(group, new BoxGeometry(0.38, 0.45, 0.42), '#a85d45', 'chimney', 0.62, 2.75, -0.5)
  addSubjectSignature(group, subject, 2.26, theme)
  addStorybookFacadeDetail(group, theme, subject, 1.15, 1.0, 1.15, 1.55, 1.0)
}

function buildWatchtower(group: Group, theme: string, subject: string): void {
  addMesh(group, new BoxGeometry(2.1, 2.6, 2.1), '#e4c79b', 'building', 0, 1.68, 0, subject)
  addMesh(group, new BoxGeometry(2.6, 0.28, 2.6), darkenColor(theme, 0.82), 'tower-cap', 0, 3.12, 0)
  for (const [x, z] of [
    [-1.05, -1.05],
    [1.05, -1.05],
    [-1.05, 1.05],
    [1.05, 1.05],
  ]) {
    addMesh(group, new BoxGeometry(0.36, 0.45, 0.36), theme, 'battlement', x, 3.45, z)
  }
  addMesh(group, new ConeGeometry(0.85, 1.25, 8), theme, 'spire', 0, 4, 0)
  addMesh(
    group,
    new BoxGeometry(0.6, 0.9, 0.08),
    darkenColor(theme, 0.55),
    'door',
    0,
    0.8,
    1.08,
    subject,
  )
  for (const x of [-0.75, 0.75]) {
    addMesh(group, new BoxGeometry(0.3, 0.62, 0.08), '#ffe6a0', 'window-light', x, 2.05, 1.08)
    addMesh(
      group,
      new TorusGeometry(0.17, 0.05, 6, 12, Math.PI),
      '#c9a875',
      'window-arch',
      x,
      2.4,
      1.15,
    )
  }
  addFlag(group, theme, 3.35)
  addSubjectSignature(group, subject, 2.7, theme)
  addSubjectCrown(group, subject, theme, 4.8)
  addStorybookFacadeDetail(group, theme, subject, 1.05, 1.05, 1.68, 2.6, 1.05)
}

function buildGrandCastle(group: Group, theme: string, subject: string): void {
  const stone = '#ead6b4'
  addMesh(group, new BoxGeometry(3.6, 2.5, 2.5), stone, 'building', 0, 1.55, 0, subject)
  addMesh(group, new BoxGeometry(1.3, 3.4, 1.3), '#f4e3c4', 'keep', 0, 2.5, -0.3, subject)
  for (const x of [-1.85, 1.85]) {
    addMesh(
      group,
      new CylinderGeometry(0.7, 0.78, 3.7, 10),
      stone,
      'turret',
      x,
      2.15,
      0.12,
      subject,
    )
    addMesh(group, new ConeGeometry(1, 1.75, 10), theme, 'spire', x, 4.9, 0.12)
    addMesh(group, new SphereGeometry(0.11, 8, 6), '#ffd166', 'orb', x, 5.86, 0.12)
  }
  addMesh(group, new ConeGeometry(0.95, 1.85, 10), theme, 'spire', 0, 5.25, -0.3)
  for (const x of [-1.05, 1.05]) {
    const turret = addMesh(group, new ConeGeometry(0.42, 1.1, 8), theme, 'spire', x, 4.85, -0.85)
    turret.castShadow = false
  }
  addMesh(
    group,
    new BoxGeometry(0.85, 1.35, 0.1),
    darkenColor(theme, 0.5),
    'door',
    0,
    1.0,
    1.3,
    subject,
  )
  addMesh(group, new TorusGeometry(0.48, 0.09, 8, 16, Math.PI), '#f4e3c4', 'arch', 0, 1.62, 1.38)
  for (const x of [-1.2, 1.2]) {
    addMesh(group, new BoxGeometry(0.32, 0.65, 0.12), '#ffe6a0', 'window-light', x, 1.95, 1.28)
    addMesh(
      group,
      new TorusGeometry(0.18, 0.05, 6, 12, Math.PI),
      '#c9a875',
      'window-arch',
      x,
      2.32,
      1.36,
    )
  }
  for (const y of [0.72, 2.72]) {
    addMesh(group, new BoxGeometry(3.7, 0.12, 2.6), '#c9a875', 'stone-band', 0, y, 0)
  }
  addFlag(group, theme, 6.4)
  addSubjectSignature(group, subject, 4.0, theme)
  addSubjectFacadeIcon(group, subject, theme)
  addSubjectCrown(group, subject, theme, 6.75)
  addStorybookFacadeDetail(group, theme, subject, 1.8, 1.25, 1.55, 2.5, 1.8)
}
/** A small floating crown marks each featured subject tower. */
function addSubjectCrown(group: Group, subject: string, theme: string, y: number): void {
  const colored = new Set([
    'chinese',
    'mathematics',
    'english',
    'ethics_law',
    'art',
    'pe_health',
    'personal_social',
    'information_technology',
  ])
  if (!colored.has(subject)) return
  addMesh(group, new TorusGeometry(0.62, 0.08, 6, 12, Math.PI), '#ffd166', 'subject-crown', 0, y, 0)
  for (const x of [-0.54, 0, 0.54]) {
    addMesh(group, new ConeGeometry(0.12, 0.34, 6), theme, 'subject-crown', x, y + 0.18, 0)
  }
  addMesh(group, new SphereGeometry(0.13, 6, 5), '#ffd166', 'subject-crown', 0, y + 0.45, 0)
}

function addFlag(group: Group, color: string, y: number, x = 0): void {
  addMesh(group, new CylinderGeometry(0.04, 0.04, 0.9, 6), '#7a5a43', 'flagpole', x, y, 0)
  addMesh(group, new BoxGeometry(0.62, 0.38, 0.06), color, 'flag', x + 0.32, y + 0.28, 0)
}

function buildPlotDecor(group: Group, subject: string, seed: number, streak: number): void {
  const decor = new Group()
  decor.userData.subject = subject

  for (const x of [-1.95, 1.95]) {
    addTree(decor, x, 1.25, 0.85, seed)
  }
  const batch = new BatchBuilder()
  for (const x of [-1.95, 1.95]) {
    batchTree(batch, x, 1.25, 0.85, seed)
  }
  const postGeometry = new CylinderGeometry(0.055, 0.07, 0.48, 6)
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2
    const radius = 2.5
    batch.add(postGeometry, '#b88a5a', Math.cos(angle) * radius, 0.55, Math.sin(angle) * radius)
  }
  const flowerGeometry = new SphereGeometry(0.14, 6, 5)
  for (let i = 0; i < 12; i++) {
    const angle = seed * 0.7 + i * 0.524
    const radius = 2.05 + (i % 3) * 0.18
    batch.add(
      flowerGeometry,
      i % 3 === 0 ? '#ff8fa3' : i % 3 === 1 ? '#ffd166' : '#b9a5e8',
      Math.cos(angle) * radius,
      0.52,
      Math.sin(angle) * radius,
    )
  }

  const bodyGeometry = new SphereGeometry(0.22, 8, 6)
  const headGeometry = new SphereGeometry(0.14, 8, 6)
  batch.add(bodyGeometry, '#fff6e8', 1.35, 0.52, 2.05)
  batch.add(headGeometry, '#fff6e8', 1.35, 0.7, 2.28)
  for (const x of [1.28, 1.42]) {
    batch.add(new BoxGeometry(0.07, 0.25, 0.05), '#fff6e8', x, 0.9, 2.3)
  }
  batch.flush(decor, subject, 'plot-decor')

  if (streak >= 3) {
    addMesh(decor, new SphereGeometry(0.14, 6, 5), '#ff6b6b', 'streak-lantern', -1.3, 1.9, 1.7)
  }
  group.add(decor)
}

/**
 * Large subject emblem placed on the plot in front of the building. This is
 * scene art (not a DOM label): each subject gets a recognisable 3D object so
 * it reads like the reference's themed knowledge town.
 */
function addSubjectLandmark(group: Group, subject: string, theme: string): void {
  const gold = '#f2c667'
  const cream = '#fff3d2'
  const dark = darkenColor(theme, 0.72)
  const emblem = new Group()
  emblem.userData = { type: 'subject-landmark' }
  addMesh(emblem, new CylinderGeometry(0.5, 0.56, 0.08, 20), '#d9c59a', 'emblem-plinth', 0, 0.54, 2.5)
  emblem.scale.setScalar(0.74)
  switch (subject) {
    case 'chinese': {
      addMesh(emblem, new BoxGeometry(0.95, 0.06, 0.52), '#9a6d3c', 'scroll-desk', 0, 0.9, 2.5)
      addMesh(emblem, new BoxGeometry(0.84, 0.04, 0.46), cream, 'scroll-paper', 0, 0.95, 2.5)
      for (const dx of [-0.5, 0.5]) addMesh(emblem, new CylinderGeometry(0.05, 0.05, 0.62, 10), '#7d4d2a', 'scroll-rod', dx, 0.95, 2.5).rotation.z = Math.PI / 2
      break
    }
    case 'mathematics':
    case 'math': {
      addMesh(emblem, new BoxGeometry(0.88, 0.68, 0.08), dark, 'math-slate', 0, 1.0, 2.5)
      addMesh(emblem, new BoxGeometry(0.76, 0.58, 0.03), cream, 'math-slate-face', 0, 1.0, 2.56)
      addMesh(emblem, new TorusGeometry(0.18, 0.04, 8, 18, Math.PI), gold, 'pi-arc', 0, 1.12, 2.59)
      for (const dx of [-0.18, 0.18]) addMesh(emblem, new BoxGeometry(0.055, 0.37, 0.05), gold, 'pi-leg', dx, 0.92, 2.59)
      break
    }
    case 'english': {
      addMesh(emblem, new BoxGeometry(1.0, 0.08, 0.52), cream, 'abc-book', 0, 0.9, 2.5)
      addMesh(emblem, new CylinderGeometry(0.4, 0.4, 0.07, 6), gold, 'abc-shield', 0, 1.45, 2.5)
      for (const dx of [-0.17, 0, 0.17]) addMesh(emblem, new BoxGeometry(0.1, 0.21, 0.04), cream, 'abc-letter', dx, 1.45, 2.55)
      break
    }
    case 'ethics_law':
    case 'politics': {
      addMesh(emblem, new CylinderGeometry(0.21, 0.26, 0.32, 12), '#d9c59a', 'scale-base', 0, 0.75, 2.5)
      addMesh(emblem, new CylinderGeometry(0.04, 0.05, 0.92, 8), gold, 'scale-post', 0, 1.35, 2.5)
      addMesh(emblem, new BoxGeometry(1.1, 0.05, 0.05), gold, 'scale-beam', 0, 1.8, 2.5)
      for (const dx of [-0.55, 0.55]) {
        addMesh(emblem, new CylinderGeometry(0.012, 0.012, 0.32, 6), gold, 'scale-rope', dx, 1.64, 2.5)
        addMesh(emblem, new CylinderGeometry(0.18, 0.18, 0.03, 16), cream, 'scale-pan', dx, 1.48, 2.5)
      }
      break
    }
    case 'art': {
      for (const dx of [-0.26, 0.26]) addMesh(emblem, new CylinderGeometry(0.03, 0.04, 0.92, 8), '#7d5a3e', 'easel-leg', dx, 0.82, 2.5).rotation.z = -dx * 0.5
      const palette = addMesh(emblem, new CylinderGeometry(0.4, 0.4, 0.04, 22), cream, 'art-palette', 0, 1.3, 2.55)
      palette.rotation.x = Math.PI / 2
      for (const [dx, dy, c] of [[-0.2, 0.1, '#f28787'], [0, 0.21, '#f2c94c'], [0.2, 0.08, '#74b9e8'], [0.1, -0.18, '#9b7ade']] as const) {
        addMesh(emblem, new SphereGeometry(0.05, 8, 6), c, 'paint-dot', dx, 1.3 + dy, 2.6)
      }
      break
    }
    case 'pe_health':
    case 'physical_education': {
      for (const dx of [-0.59, 0.59]) addMesh(emblem, new CylinderGeometry(0.03, 0.03, 0.9, 8), cream, 'goal-post', dx, 0.9, 2.5)
      addMesh(emblem, new BoxGeometry(1.22, 0.06, 0.06), cream, 'goal-bar', 0, 1.35, 2.5)
      addMesh(emblem, new SphereGeometry(0.27, 14, 10), cream, 'football', 0, 0.82, 2.5)
      break
    }
    case 'personal_social': {
      addMesh(emblem, new CylinderGeometry(0.14, 0.19, 0.36, 12), '#7d5a3e', 'globe-stand', 0, 0.72, 2.5)
      addMesh(emblem, new SphereGeometry(0.35, 18, 12), '#74b9e8', 'globe', 0, 1.18, 2.5)
      const ring = addMesh(emblem, new TorusGeometry(0.44, 0.03, 8, 24), gold, 'globe-ring', 0, 1.18, 2.5)
      ring.rotation.y = Math.PI / 5
      break
    }
    case 'information_technology':
    case 'computing': {
      addMesh(emblem, new CylinderGeometry(0.13, 0.18, 0.74, 14), dark, 'scope', 0, 1.25, 2.5).rotation.x = Math.PI / 3
      addMesh(emblem, new TorusGeometry(0.16, 0.03, 8, 18), gold, 'scope-rim', 0, 1.55, 2.7)
      break
    }
    default: {
      addMesh(emblem, new OctahedronGeometry(0.27, 0), theme, 'knowledge-crystal', 0, 1.1, 2.5)
      addMesh(emblem, new CylinderGeometry(0.27, 0.33, 0.1, 16), '#d9c59a', 'crystal-base', 0, 0.72, 2.5)
    }
  }
  group.add(emblem)
  group.traverse((obj) => {
    if ((obj as Mesh).isMesh) (obj.userData as { subject?: string }).subject = subject
  })
}

function addV63SubjectIdentity(group: Group, subject: string, theme: string): void {
  const identity = new BatchBuilder()
  const gold = '#f6d477'
  const cream = '#fff3d2'
  const y = 5.2
  const x = 1.75
  const z = 0.3
  // A subject-colour plinth lifts the symbol above the roofline without
  // touching the plot anchor, entrance or progress bricks.
  identity.add(new CylinderGeometry(0.62, 0.72, 0.16, 16), darkenColor(theme, 0.65), x, y - 0.6, z)
  switch (subject) {
    case 'chinese': {
      for (let tier = 0; tier < 4; tier++) {
        const roof = new ConeGeometry(0.78 - tier * 0.14, 0.44, 4)
        roof.rotateY(Math.PI / 4)
        identity.add(roof, '#c94f4f', x, y + tier * 0.55, z)
        const eave = new BoxGeometry(1.32 - tier * 0.22, 0.07, 0.45)
        eave.rotateY(Math.PI / 4)
        identity.add(eave, theme, x, y + tier * 0.55 - 0.16, z)
      }
      identity.add(new SphereGeometry(0.12, 8, 6), gold, x, y + 2.25, z)
      break
    }
    case 'mathematics':
    case 'math': {
      const circle = new CylinderGeometry(0.88, 0.88, 0.12, 20)
      circle.rotateX(Math.PI / 2)
      identity.add(circle, cream, x, y + 0.7, z + 0.75)
      const piArc = new TorusGeometry(0.42, 0.06, 8, 20, Math.PI)
      piArc.rotateZ(Math.PI / 2)
      identity.add(piArc, gold, x, y + 0.7, z + 0.84)
      for (const dx of [-0.46, 0.46]) {
        identity.add(new BoxGeometry(0.08, 0.85, 0.08), gold, x + dx, y + 0.7, z + 0.84)
      }
      identity.add(new OctahedronGeometry(0.22, 0), theme, x, y + 0.22, z + 0.6)
      break
    }
    case 'english': {
      const shield = new BoxGeometry(1.35, 1.4, 0.16)
      shield.rotateZ(0.04)
      identity.add(shield, '#274f9f', x, y + 0.45, z + 0.62)
      identity.add(new BoxGeometry(1.18, 0.2, 0.1), cream, x, y + 0.58, z + 0.74)
      for (const [dx, dy] of [[-0.34, 0.2], [0, 0.2], [0.34, 0.2], [0, -0.2]] as const) {
        identity.add(new BoxGeometry(0.14, 0.28, 0.06), gold, x + dx, y + 0.45 + dy, z + 0.78)
      }
      identity.add(new ConeGeometry(0.22, 0.46, 4), theme, x, y + 1.45, z + 0.65)
      break
    }
    case 'ethics_law':
    case 'politics': {
      for (const dx of [-0.48, 0.48]) identity.add(new CylinderGeometry(0.09, 0.11, 1.25, 8), cream, x + dx, y + 0.1, z)
      const civicRoof = new ConeGeometry(0.82, 0.6, 4)
      civicRoof.rotateY(Math.PI / 4)
      identity.add(civicRoof, theme, x, y + 0.92, z)
      identity.add(new CylinderGeometry(0.04, 0.04, 1.0, 8), gold, x, y + 0.25, z + 0.6)
      identity.add(new BoxGeometry(1.3, 0.06, 0.06), gold, x, y + 0.62, z + 0.6)
      break
    }
    case 'art': {
      const palette = new CylinderGeometry(0.55, 0.55, 0.1, 18)
      palette.rotateX(Math.PI / 2)
      identity.add(palette, cream, x, y + 0.25, z)
      for (const [dx, dy, color] of [
        [-0.26, 0.16, '#ff7a90'], [0.2, 0.2, '#ffd166'], [0.1, -0.22, '#6fb1d8'],
      ] as const) identity.add(new SphereGeometry(0.11, 8, 6), color, x + dx, y + 0.25 + dy, z + 0.08)
      const brushHandle = new CylinderGeometry(0.035, 0.035, 1.15, 6)
      brushHandle.rotateZ(0.28)
      identity.add(brushHandle, '#7d5a3e', x + 0.7, y + 0.05, z - 0.1)
      break
    }
    case 'pe_health':
    case 'physical_education': {
      const track = new TorusGeometry(0.62, 0.1, 8, 20)
      track.rotateX(Math.PI / 2)
      identity.add(track, theme, x, y + 0.05, z)
      identity.add(new SphereGeometry(0.34, 12, 8), cream, x, y + 0.32, z)
      for (const dx of [-0.72, 0.72]) identity.add(new CylinderGeometry(0.04, 0.04, 1.0, 6), gold, x + dx, y + 0.18, z)
      break
    }
    case 'personal_social': {
      identity.add(new SphereGeometry(0.52, 16, 12), '#74b9e8', x, y + 0.22, z)
      const orbit = new TorusGeometry(0.66, 0.05, 8, 24)
      orbit.rotateY(0.6)
      identity.add(orbit, gold, x, y + 0.22, z)
      break
    }
    case 'information_technology':
    case 'computing': {
      identity.add(new BoxGeometry(1.25, 0.76, 0.14), '#243d55', x, y + 0.28, z)
      identity.add(new BoxGeometry(0.98, 0.5, 0.06), theme, x, y + 0.28, z + 0.1)
      identity.add(new CylinderGeometry(0.06, 0.08, 0.62, 6), gold, x, y - 0.22, z)
      break
    }
    case 'geography': {
      identity.add(new SphereGeometry(0.5, 16, 12), '#4aa6b8', x, y + 0.25, z)
      const meridian = new TorusGeometry(0.58, 0.05, 8, 24)
      meridian.rotateY(Math.PI / 3)
      identity.add(meridian, gold, x, y + 0.25, z)
      for (const dx of [-0.22, 0.2]) identity.add(new SphereGeometry(0.14, 8, 6), '#74b96a', x + dx, y + 0.32 + dx, z + 0.42)
      break
    }
    case 'history': {
      identity.add(new CylinderGeometry(0.16, 0.22, 1.5, 10), cream, x, y + 0.2, z)
      identity.add(new ConeGeometry(0.44, 0.42, 10), theme, x, y + 1.12, z)
      const scroll = new BoxGeometry(1.1, 0.22, 0.08)
      scroll.rotateZ(0.2)
      identity.add(scroll, '#fff7df', x, y - 0.12, z + 0.3)
      break
    }
    case 'science': {
      const orbitA = new TorusGeometry(0.58, 0.05, 8, 24)
      orbitA.rotateY(Math.PI / 3)
      const orbitB = new TorusGeometry(0.58, 0.05, 8, 24)
      orbitB.rotateX(Math.PI / 4)
      identity.add(orbitA, theme, x, y + 0.25, z)
      identity.add(orbitB, gold, x, y + 0.25, z)
      identity.add(new SphereGeometry(0.2, 10, 8), '#8fe0ff', x, y + 0.25, z)
      break
    }
    case 'biology': {
      for (let i = 0; i < 5; i++) {
        const side = i % 2 === 0 ? -0.28 : 0.28
        identity.add(new SphereGeometry(0.13, 8, 6), i % 2 ? '#74b96a' : '#63b79b', x + side, y - 0.25 + i * 0.28, z)
        const rung = new BoxGeometry(0.62, 0.06, 0.06)
        rung.rotateZ(i % 2 ? 0.24 : -0.24)
        identity.add(rung, gold, x, y - 0.25 + i * 0.28, z)
      }
      break
    }
    default: {
      const crystal = new OctahedronGeometry(0.42, 0)
      crystal.scale(1, 1.35, 0.65)
      identity.add(crystal, theme, x, y + 0.25, z)
      identity.add(new TorusGeometry(0.58, 0.05, 8, 24), gold, x, y + 0.25, z)
    }
  }
  identity.flush(group, subject, 'subject-identity', false)
}

/**
 * A large gold-rimmed subject badge mounted directly on the building's
 * front gable. Unlike ground props it cannot block entrances or paths, and
 * it reads as part of the architecture from the panorama camera.
 */
function addBuildingFacadeBadge(group: Group, subject: string, theme: string, stage: number): void {
  if (stage < 3) return
  const badge = new Group()
  badge.userData = { type: 'facade-badge' }
  const y = stage >= 5 ? 3.45 : stage >= 4 ? 3.0 : 2.65
  const z = 1.72
  const gold = '#f6d477'
  const cream = '#fff3d2'
  addMesh(badge, new BoxGeometry(1.5, 0.66, 0.12), darkenColor(theme, 0.72), 'facade-badge-back', 0, y, z)
  addMesh(badge, new BoxGeometry(1.36, 0.52, 0.04), cream, 'facade-badge-face', 0, y, z + 0.09)
  addMesh(badge, new BoxGeometry(1.5, 0.07, 0.08), gold, 'facade-badge-rule', 0, y + 0.3, z + 0.12)
  switch (subject) {
    case 'chinese': {
      addMesh(badge, new BoxGeometry(0.84, 0.4, 0.05), '#b94747', 'facade-badge', 0, y, z + 0.14)
      for (const dx of [-0.47, 0.47]) addMesh(badge, new CylinderGeometry(0.04, 0.04, 0.52, 8), '#7d4d2a', 'facade-badge', dx, y, z + 0.14)
      for (let i = -1; i <= 1; i++) addMesh(badge, new BoxGeometry(0.55, 0.02, 0.02), '#8b5a22', 'facade-badge', 0, y + i * 0.1, z + 0.19)
      break
    }
    case 'mathematics':
    case 'math': {
      addMesh(badge, new TorusGeometry(0.22, 0.05, 8, 20, Math.PI), gold, 'facade-badge', 0, y + 0.06, z + 0.14)
      for (const dx of [-0.22, 0.22]) addMesh(badge, new BoxGeometry(0.07, 0.38, 0.06), gold, 'facade-badge', dx, y - 0.24, z + 0.14)
      addMesh(badge, new OctahedronGeometry(0.12, 0), '#74a9e8', 'facade-badge', 0.48, y, z + 0.14)
      addMesh(badge, new ConeGeometry(0.11, 0.22, 3), gold, 'facade-badge', -0.48, y, z + 0.14)
      break
    }
    case 'english': {
      for (const [dx, w, h] of [[-0.32, 0.18, 0.32], [0, 0.18, 0.38], [0.32, 0.18, 0.3]] as const) {
        addMesh(badge, new BoxGeometry(w, h, 0.05), gold, 'facade-badge', dx, y, z + 0.14)
      }
      break
    }
    case 'ethics_law':
    case 'politics': {
      addMesh(badge, new CylinderGeometry(0.035, 0.035, 0.48, 8), gold, 'facade-badge', 0, y, z + 0.14)
      addMesh(badge, new BoxGeometry(0.78, 0.05, 0.05), gold, 'facade-badge', 0, y + 0.2, z + 0.14)
      for (const dx of [-0.39, 0.39]) addMesh(badge, new CylinderGeometry(0.13, 0.13, 0.03, 14), gold, 'facade-badge', dx, y - 0.12, z + 0.14)
      break
    }
    case 'art': {
      addMesh(badge, new CylinderGeometry(0.28, 0.28, 0.04, 18), '#f6dfb8', 'facade-badge', 0, y, z + 0.14).rotation.x = Math.PI / 2
      for (const [dx, dy, c] of [[-0.15, 0.07, '#f28787'], [0.03, 0.16, '#f2c94c'], [0.16, -0.08, '#74b9e8']] as const) addMesh(badge, new SphereGeometry(0.06, 8, 6), c, 'facade-badge', dx, y + dy, z + 0.19)
      break
    }
    case 'pe_health':
    case 'physical_education': {
      addMesh(badge, new SphereGeometry(0.23, 12, 10), '#f4f0df', 'facade-badge', 0, y, z + 0.15)
      for (const dx of [-0.35, 0.35]) addMesh(badge, new CylinderGeometry(0.025, 0.025, 0.42, 8), cream, 'facade-badge', dx, y, z + 0.16)
      break
    }
    case 'personal_social': {
      addMesh(badge, new SphereGeometry(0.23, 14, 10), '#74b9e8', 'facade-badge', 0, y, z + 0.15)
      addMesh(badge, new TorusGeometry(0.3, 0.025, 8, 20), gold, 'facade-badge', 0, y, z + 0.16).rotation.y = Math.PI / 5
      break
    }
    case 'information_technology':
    case 'computing': {
      addMesh(badge, new BoxGeometry(0.72, 0.34, 0.05), '#243d55', 'facade-badge', 0, y, z + 0.14)
      addMesh(badge, new BoxGeometry(0.52, 0.2, 0.04), theme, 'facade-badge', 0, y, z + 0.19)
      break
    }
    default:
      addMesh(badge, new OctahedronGeometry(0.22, 0), theme, 'facade-badge', 0, y, z + 0.15)
  }
  group.add(badge)
}

function addSubjectFacadeIcon(group: Group, subject: string, theme: string): void {
  const dark = darkenColor(theme, 0.7)
  const plaque = addMesh(
    group,
    new BoxGeometry(1.5, 0.62, 0.14),
    dark,
    'facade-icon',
    0,
    3.15,
    1.43,
  )
  plaque.castShadow = false
  if (subject === 'mathematics' || subject === 'math') {
    const tri = addMesh(
      group,
      new ConeGeometry(0.42, 0.72, 3),
      '#fff1c9',
      'facade-icon',
      0,
      3.18,
      1.54,
    )
    tri.rotation.z = Math.PI
  } else if (subject === 'english') {
    addMesh(group, new BoxGeometry(0.9, 0.24, 0.08), '#fff1c9', 'facade-icon', 0, 3.18, 1.54)
  } else if (subject === 'chinese') {
    addMesh(group, new BoxGeometry(0.66, 0.66, 0.08), '#fff1c9', 'facade-icon', 0, 3.18, 1.54)
  } else if (subject === 'ethics_law' || subject === 'politics') {
    addMesh(
      group,
      new CylinderGeometry(0.05, 0.05, 0.7, 6),
      '#fff1c9',
      'facade-icon',
      0,
      3.18,
      1.54,
    )
    addMesh(group, new BoxGeometry(0.8, 0.1, 0.08), '#fff1c9', 'facade-icon', 0, 3.35, 1.54)
  } else if (subject === 'art') {
    addMesh(
      group,
      new CylinderGeometry(0.28, 0.28, 0.08, 12),
      '#fff1c9',
      'facade-icon',
      0,
      3.18,
      1.54,
    )
  } else if (subject === 'pe_health' || subject === 'physical_education') {
    addMesh(group, new SphereGeometry(0.26, 10, 8), '#fff1c9', 'facade-icon', 0, 3.18, 1.54)
  } else if (subject === 'personal_social') {
    addMesh(group, new SphereGeometry(0.16, 8, 6), '#fff1c9', 'facade-icon', -0.22, 3.18, 1.54)
    addMesh(group, new SphereGeometry(0.16, 8, 6), '#fff1c9', 'facade-icon', 0.22, 3.18, 1.54)
  } else if (subject === 'information_technology') {
    addMesh(group, new BoxGeometry(0.85, 0.4, 0.08), '#fff1c9', 'facade-icon', 0, 3.18, 1.54)
  }
}

/** Small illustrated landmark for the eight scored subjects. */
function addStorybookLandmark(group: Group, subject: string, theme: string): void {
  if (subject === 'chinese') {
    addMesh(group, new SphereGeometry(0.38, 8, 6), '#f3a3bf', 'theme-blossom', -1.8, 1.2, 1.7)
    addMesh(group, new BoxGeometry(1.1, 0.32, 0.08), theme, 'theme-sign', 0, 3.3, 1.35)
  } else if (subject === 'mathematics' || subject === 'math') {
    const tri = addMesh(group, new ConeGeometry(0.65, 1.15, 3), theme, 'theme-symbol', 0, 4.2, 0.1)
    tri.rotation.z = Math.PI
  } else if (subject === 'english') {
    addMesh(group, new BoxGeometry(1.4, 0.38, 0.08), '#f5e9ff', 'theme-symbol', 0, 4, 1.3)
  } else if (subject === 'ethics_law' || subject === 'politics') {
    addMesh(
      group,
      new CylinderGeometry(0.06, 0.06, 1.1, 6),
      '#7d5a3e',
      'theme-pole',
      -0.9,
      3.5,
      1.1,
    )
    addMesh(group, new BoxGeometry(1.2, 0.2, 0.08), theme, 'theme-symbol', 0, 4.2, 1.1)
  } else if (subject === 'art') {
    addMesh(
      group,
      new CylinderGeometry(0.6, 0.6, 0.08, 12),
      '#f6dfb8',
      'theme-palette',
      0.2,
      4,
      1.2,
    )
  } else if (subject === 'pe_health' || subject === 'physical_education') {
    addMesh(group, new SphereGeometry(0.5, 12, 8), '#f4f0df', 'theme-ball', 1, 4.1, 0.8)
  } else if (subject === 'personal_social') {
    addMesh(group, new SphereGeometry(0.2, 8, 6), '#ffe1b0', 'theme-figure', -0.5, 4.1, 0.9)
    addMesh(group, new SphereGeometry(0.2, 8, 6), '#ffe1b0', 'theme-figure', 0.5, 4.1, 0.9)
  } else if (subject === 'information_technology') {
    addMesh(group, new BoxGeometry(1.25, 0.8, 0.08), '#243d55', 'theme-screen', 0, 4, 1.1)
    addMesh(group, new BoxGeometry(0.9, 0.5, 0.04), theme, 'theme-screen-glow', 0, 4, 1.16)
  }

  // Front-facing landmarks make each subject castle identifiable from the
  // panorama camera even when the small roof symbols are foreshortened.
  if (subject === 'chinese') {
    for (const x of [-1.15, 1.15]) {
      addMesh(group, new ConeGeometry(0.42, 0.9, 8), '#d97591', 'landmark', x, 4.25, 0.55)
    }
  } else if (subject === 'mathematics' || subject === 'math') {
    addMesh(group, new BoxGeometry(1.65, 1.1, 0.08), '#4f78c4', 'landmark', 0, 4.15, 1.18)
    addMesh(group, new ConeGeometry(0.62, 1.05, 3), '#fff1c9', 'landmark', 0, 4.2, 1.26)
  } else if (subject === 'english') {
    addMesh(group, new CylinderGeometry(0.62, 0.62, 1.15, 12), '#8b74c4', 'landmark', 0, 4.2, 0.45)
    addMesh(group, new BoxGeometry(1.1, 0.3, 0.1), '#fff1c9', 'landmark', 0, 4.2, 1.12)
  } else if (subject === 'ethics_law' || subject === 'politics') {
    addMesh(group, new CylinderGeometry(0.72, 0.72, 0.5, 10), '#d3a15c', 'landmark', 0, 4.05, 0.45)
    addMesh(group, new BoxGeometry(1.35, 0.22, 0.1), '#fff1c9', 'landmark', 0, 4.1, 1.2)
  } else if (subject === 'art') {
    addMesh(group, new CylinderGeometry(0.72, 0.72, 0.14, 14), '#f6dfb8', 'landmark', 0, 4.25, 1.08)
    for (const [x, color] of [[-0.32, '#ff7a90'], [0, '#ffd166'], [0.32, '#6fb1d8']] as const) {
      addMesh(group, new SphereGeometry(0.11, 6, 5), color, 'landmark', x, 4.32, 1.18)
    }
  } else if (subject === 'pe_health' || subject === 'physical_education') {
    addMesh(group, new SphereGeometry(0.62, 12, 8), '#f4f0df', 'landmark', 0, 4.15, 0.9)
    addMesh(group, new TorusGeometry(0.62, 0.07, 6, 12), '#63b79b', 'landmark', 0, 4.15, 0.9)
  } else if (subject === 'personal_social') {
    addMesh(group, new BoxGeometry(1.5, 0.9, 0.12), '#d6a45c', 'landmark', 0, 4.2, 1.1)
    addMesh(group, new SphereGeometry(0.2, 8, 6), '#ffe1b0', 'landmark', -0.35, 4.2, 1.2)
    addMesh(group, new SphereGeometry(0.2, 8, 6), '#ffe1b0', 'landmark', 0.35, 4.2, 1.2)
  } else if (subject === 'information_technology') {
    addMesh(group, new BoxGeometry(1.5, 0.95, 0.12), '#243d55', 'landmark', 0, 4.2, 1.12)
    addMesh(group, new BoxGeometry(1.1, 0.55, 0.06), theme, 'landmark', 0, 4.2, 1.22)
  }
}

/**
 * One knowledge domain ("floor") drawn as a row of progress bricks.
 *
 * Bricks are the mastery data, so they stay visible on every building. They
 * are laid as a low course along the plot's front edge — on the ground, in
 * front of the doorway — instead of floating at a fixed facade height that
 * no longer matches the Blender-built models.
 */
export function buildFloor(
  floor: CastleFloor,
  index: number,
  subject?: string,
  rowCount = 1,
): Group {
  const group = new Group()
  const brickCount = Math.min(calcBrickCount(floor), MAX_BRICKS_PER_FLOOR)
  const spacing = 0.3
  const perRow = brickCount
  // Rows fan out in front of the plot and stay inside its radius, however
  // many domains a subject has (mathematics has 24).
  const rowGap = Math.min(0.34, 3.4 / Math.max(1, rowCount))
  const rowZ = FACADE_Z + 1.3 + index * rowGap
  const rowY = 0.5 + index * 0.006

  // All bricks of one floor merge into a single mesh — mastered topics used
  // to cost one draw call each (mathematics alone had 24 rows).
  if (brickCount > 0) {
    const parts: BufferGeometry[] = []
    for (let i = 0; i < brickCount; i++) {
      const col = i % perRow
      const x = (col - (perRow - 1) / 2) * spacing
      const brickGeometry = new BoxGeometry(BRICK_SIZE.x, BRICK_SIZE.y, BRICK_SIZE.z)
      brickGeometry.translate(x, rowY, rowZ)
      parts.push(brickGeometry)
    }
    const merged = mergeGeometries(parts, false)
    parts.forEach((g) => g.dispose())
    if (merged) {
      const mesh = new Mesh(merged, material('#f6d37c', 0.7))
      mesh.castShadow = true
      mesh.userData = subject
        ? { subject, type: 'brick', floorIndex: index }
        : { type: 'brick', floorIndex: index }
      group.add(mesh)
    }
  }
  group.userData = { floorIndex: index, floor }
  return group
}

export function buildBrick(x: number, z: number, y = 0): Mesh {
  const mesh = new Mesh(
    new BoxGeometry(BRICK_SIZE.x, BRICK_SIZE.y, BRICK_SIZE.z),
    material('#f6d37c', 0.7),
  )
  mesh.position.set(x, y, z)
  mesh.userData = { type: 'brick' }
  return mesh
}

export function buildWindows(
  windowList: CastleWindow[],
  subjectOrGroup: string | Group,
  stage: CastleStage,
): Mesh[] {
  const subject =
    typeof subjectOrGroup === 'string'
      ? subjectOrGroup
      : String(subjectOrGroup.userData.subject ?? '')
  const host = typeof subjectOrGroup === 'string' ? null : subjectOrGroup
  return windowList.map((win, index) => {
    const mesh = new Mesh(
      new SphereGeometry(0.17, 12, 12),
      new MeshStandardMaterial({
        color: 0xffd700,
        emissive: 0xffd700,
        emissiveIntensity: 0.85,
        metalness: 0.35,
        roughness: 0.26,
      }),
    )
    const base = stage >= 5 ? 2.05 : stage >= 4 ? 1.65 : 1.25
    mesh.position.set(index % 2 === 0 ? -0.95 : 0.95, base + (index % 3) * 0.45, FACADE_Z + 0.1)
    mesh.userData = { subject, type: 'window', window: win }
    host?.add(mesh)
    return mesh
  })
}

export function calcBrickCount(floor: CastleFloor): number {
  if (floor.total_count === 0) return 0
  const ratio = (floor.mastered_count + floor.learning_count) / floor.total_count
  return ratio === 0 ? 0 : Math.max(1, Math.round(ratio * MAX_BRICKS_PER_FLOOR))
}

export function getTowerCenter(towerGroup: Group): Vector3 {
  return new Vector3(towerGroup.position.x, 0, towerGroup.position.z)
}

/**
 * Bounds of the *architecture the child is growing*, not the whole island.
 * The waterfall/mountains/water are scenery and should never force the
 * default camera to frame empty sky or distant landscape.
 */
export function getSubjectBounds(scene: CastleScene): {
  center: Vector3
  size: Vector3
} {
  const box = new Box3()
  scene.towers.forEach((group) => box.expandByObject(group))
  const keep = scene.root.children.find(
    (child) => child.userData?.type === 'central-castle',
  )
  if (keep) box.expandByObject(keep)
  // Include the plaza so the town centre stays in the composition.
  scene.root.traverse((obj) => {
    if ((obj.userData as { type?: string } | undefined)?.type === 'plaza') {
      box.expandByObject(obj)
    }
  })
  if (box.isEmpty()) return getCastleBounds(scene)
  return { center: box.getCenter(new Vector3()), size: box.getSize(new Vector3()) }
}

export function getCastleBounds(scene: CastleScene): {
  center: Vector3
  size: Vector3
} {
  const box = new Box3().setFromObject(scene.root)
  const center = box.getCenter(new Vector3())
  const size = box.getSize(new Vector3())
  if (!Number.isFinite(size.x) || size.length() === 0) {
    return { center: new Vector3(0, 2, 0), size: new Vector3(16, 5, 16) }
  }
  return { center, size }
}

export function disposeScene(scene: CastleScene): void {
  // Tree crowns share cached geometry, so each geometry/material is released
  // exactly once no matter how many meshes reference it.
  const geometries = new Set<BufferGeometry>()
  const materials = new Set<Material>()
  scene.root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    // Cloned landscape meshes share cached geometry/materials across scenes.
    if (obj.userData?.sharedLandscape) return
    geometries.add(obj.geometry)
    if (Array.isArray(obj.material)) obj.material.forEach((m: Material) => materials.add(m))
    else materials.add(obj.material)
  })
  geometries.forEach((geometry) => geometry.dispose())
  materials.forEach((material) => material.dispose())
  // Cloned GLB meshes share cached source geometry/materials. The cache owner
  // disposes the sources once the whole scene is unmounted.
  scene.models?.dispose()
}