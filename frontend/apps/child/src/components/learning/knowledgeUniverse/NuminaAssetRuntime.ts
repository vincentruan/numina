/**
 * Numina 3D Asset Runtime — Three.js r187 compatible.
 * The animator is updated by the host scene's existing render loop; it never creates one.
 */
import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'

export type NuminaMotion = 'float' | 'orbit' | 'pulse' | 'sway' | 'none'
export type NuminaAssetKey =
  | 'island'
  | 'tree'
  | 'cottage'
  | 'book'
  | 'fractionPie'
  | 'planet'
  | 'portal'
  | 'observatory'
  | 'balanceScale'

export interface NuminaAssetOptions {
  motion?: NuminaMotion
  scale?: number
  position?: THREE.Vector3
  castShadow?: boolean
  receiveShadow?: boolean
}

interface AnimatorEntry {
  object: THREE.Object3D
  motion: NuminaMotion
  phase: number
  baseY: number
  baseRotation: number
  baseScale: THREE.Vector3
}

const INSTANCE_MATERIAL_FLAG = 'numinaInstanceMaterial'

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

export class NuminaAssetAnimator {
  private elapsed = 0
  private entries: AnimatorEntry[] = []
  private reducedMotion: boolean

  constructor(reducedMotion = prefersReducedMotion()) {
    this.reducedMotion = reducedMotion
  }

  setReducedMotion(reducedMotion: boolean): void {
    this.reducedMotion = reducedMotion
  }

  register(
    root: THREE.Object3D,
    motion: NuminaMotion = 'float',
    phase = this.entries.length * 0.73,
  ) {
    this.entries.push({
      object: root,
      motion,
      phase,
      baseY: root.position.y,
      baseRotation: root.rotation.y,
      baseScale: root.scale.clone(),
    })
    return root
  }

  update(deltaSeconds: number) {
    if (this.reducedMotion) return
    this.elapsed += Math.min(Math.max(deltaSeconds, 0), 0.05)
    for (const entry of this.entries) {
      const t = this.elapsed * 0.8 + entry.phase
      if (entry.motion === 'float') {
        entry.object.position.y = entry.baseY + Math.sin(t) * 0.12
        entry.object.rotation.y = entry.baseRotation + Math.sin(t * 0.45) * 0.045
      } else if (entry.motion === 'orbit') {
        entry.object.rotation.y = entry.baseRotation + t * 0.18
      } else if (entry.motion === 'pulse') {
        const scale = 1 + Math.sin(t * 1.8) * 0.035
        entry.object.scale.copy(entry.baseScale).multiplyScalar(scale)
      } else if (entry.motion === 'sway') {
        entry.object.rotation.z = Math.sin(t) * 0.055
      }
    }
  }

  unregister(root: THREE.Object3D): void {
    this.entries = this.entries.filter((entry) => entry.object !== root)
  }

  dispose() { this.entries.length = 0 }
}

function markInstanceMaterial(material: THREE.Material): THREE.Material {
  material.userData[INSTANCE_MATERIAL_FLAG] = true
  return material
}

function disposeInstanceMaterials(root: THREE.Object3D): void {
  const materials = new Set<THREE.Material>()
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of meshMaterials) {
      if (material?.userData[INSTANCE_MATERIAL_FLAG] === true) materials.add(material)
    }
  })
  materials.forEach((material) => material.dispose())
}

function disposeTemplate(gltf: GLTF): void {
  const geometries = new Set<THREE.BufferGeometry>()
  const materials = new Set<THREE.Material>()
  const textures = new Set<THREE.Texture>()
  gltf.scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh
    if (!mesh.isMesh) return
    if (mesh.geometry) geometries.add(mesh.geometry)
    const meshMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of meshMaterials) {
      if (!material) continue
      materials.add(material)
      for (const value of Object.values(material)) {
        if (value && typeof value === 'object' && (value as THREE.Texture).isTexture) {
          textures.add(value as THREE.Texture)
        }
      }
    }
  })
  textures.forEach((texture) => texture.dispose())
  materials.forEach((material) => material.dispose())
  geometries.forEach((geometry) => geometry.dispose())
}

export class NuminaAssetLibrary {
  private readonly loader = new GLTFLoader()
  private readonly cache = new Map<string, Promise<GLTF>>()

  async load(url: string, options: NuminaAssetOptions = {}): Promise<THREE.Group> {
    let task = this.cache.get(url)
    if (!task) {
      task = this.loader.loadAsync(url)
      this.cache.set(url, task)
      void task.catch(() => {
        if (this.cache.get(url) === task) this.cache.delete(url)
      })
    }
    const gltf = await task
    const instance = gltf.scene.clone(true) as THREE.Group
    if (options.scale !== undefined) instance.scale.setScalar(options.scale)
    if (options.position) instance.position.copy(options.position)
    const castShadow = options.castShadow ?? true
    const receiveShadow = options.receiveShadow ?? true
    instance.traverse((obj) => {
      const mesh = obj as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.castShadow = castShadow
      mesh.receiveShadow = receiveShadow
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((material) => markInstanceMaterial(material.clone()))
      } else {
        mesh.material = markInstanceMaterial(mesh.material.clone())
      }
    })
    return instance
  }

  clear() { this.cache.clear() }

  async dispose(): Promise<void> {
    const tasks = [...this.cache.values()]
    this.cache.clear()
    const results = await Promise.allSettled(tasks)
    for (const result of results) {
      if (result.status === 'fulfilled') disposeTemplate(result.value)
    }
  }
}

export function numinaAssetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/'
  const cleanBase = base.replace(/\/$/, '')
  const cleanPath = path.replace(/^\//, '')
  return `${cleanBase}/assets/3d/numina/${cleanPath}`
}

const ASSET_PATHS = {
  island: 'models/floating-island.glb',
  tree: 'models/storybook-tree.glb',
  cottage: 'models/storybook-cottage.glb',
  book: 'models/learning-book.glb',
  fractionPie: 'models/fraction-pie.glb',
  planet: 'models/ringed-planet.glb',
  portal: 'models/challenge-portal.glb',
  observatory: 'models/mini-observatory.glb',
  balanceScale: 'models/balance-scale.glb',
} as const satisfies Record<NuminaAssetKey, string>

export const NUMINA_3D_BASE = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/assets/3d/numina/`

export const NUMINA_3D_ASSETS: Record<NuminaAssetKey, string> = {
  island: numinaAssetUrl(ASSET_PATHS.island),
  tree: numinaAssetUrl(ASSET_PATHS.tree),
  cottage: numinaAssetUrl(ASSET_PATHS.cottage),
  book: numinaAssetUrl(ASSET_PATHS.book),
  fractionPie: numinaAssetUrl(ASSET_PATHS.fractionPie),
  planet: numinaAssetUrl(ASSET_PATHS.planet),
  portal: numinaAssetUrl(ASSET_PATHS.portal),
  observatory: numinaAssetUrl(ASSET_PATHS.observatory),
  balanceScale: numinaAssetUrl(ASSET_PATHS.balanceScale),
}

export interface NuminaAssetSet {
  groups: ReadonlyMap<NuminaAssetKey, THREE.Group>
  animator: NuminaAssetAnimator
  get(key: NuminaAssetKey): THREE.Group | null
  dispose(): void
}

export interface PrepareNuminaAssetsOptions {
  library?: NuminaAssetLibrary
  animator?: NuminaAssetAnimator
  castShadow?: boolean
  receiveShadow?: boolean
}

function tagInstance(instance: THREE.Group, key: NuminaAssetKey): void {
  instance.userData.numinaAsset = key
  instance.traverse((obj) => {
    obj.userData.numinaInstance = true
    obj.userData.numinaAsset = key
  })
}

export async function prepareNuminaAssets(
  keys: readonly NuminaAssetKey[],
  options: PrepareNuminaAssetsOptions = {},
): Promise<NuminaAssetSet> {
  const library = options.library ?? new NuminaAssetLibrary()
  const animator = options.animator ?? new NuminaAssetAnimator()
  const groups = new Map<NuminaAssetKey, THREE.Group>()
  const uniqueKeys = [...new Set(keys)]

  await Promise.all(uniqueKeys.map(async (key) => {
    try {
      const instance = await library.load(NUMINA_3D_ASSETS[key], {
        castShadow: options.castShadow ?? true,
        receiveShadow: options.receiveShadow ?? true,
      })
      tagInstance(instance, key)
      groups.set(key, instance)
    } catch (error) {
      console.warn(`[Numina3D] Failed to load ${key}; keeping procedural fallback.`, error)
    }
  }))

  return {
    groups,
    animator,
    get: (key) => groups.get(key) ?? null,
    dispose: () => {
      animator.dispose()
      groups.forEach((instance) => disposeInstanceMaterials(instance))
      groups.clear()
    },
  }
}
