/**
 * Blender-built subject buildings for the castle panorama.
 *
 * `assets/castle-models/build_growth_kit.py` exports one GLB per subject and
 * growth stage to `public/models/castle/growth/<subject>-lv<1..5>.glb`. Every
 * model shares the same ground anchor (plot centre, floor at y=0, front = +Z
 * after the loader's facing rotation), so a plot never moves when it grows.
 *
 * The models are art only. Mastery bricks, windows, labels, picking and all
 * learning data remain owned by the native Three.js scene.
 */
import { Vector3, type Group, type Mesh, type MeshStandardMaterial, type Object3D } from 'three'
import type { CastleIndex } from '@/api/learning'

export interface CastleModelSet {
  /** Key: `<subject>-lv<stage>` (stage 1–5). */
  glbs: Map<string, Group>
  dispose: () => void
}

export const GROWTH_STAGES = 5

const finishedMaterials = new WeakSet<MeshStandardMaterial>()

/**
 * Add object-space material variation to a PBR material without needing UVs.
 * The Blender GLBs have no texture coordinates, so a small procedural shader
 * patch is the only way to break up their flat base-colour fills. It keeps
 * three.js lighting/shadows/fog intact and costs no texture downloads.
 */
export function applyCastleMaterialFinish(mat: MeshStandardMaterial): void {
  if (finishedMaterials.has(mat)) return
  finishedMaterials.add(mat)

  const name = mat.name.toLowerCase()
  const themedRoof = [
    'chinese', 'mathematics', 'english', 'ethics_law', 'art',
    'pe_health', 'personal_social', 'information_technology',
  ]
  const kind = /thatch/.test(name)
    ? 'thatch'
    : /roof|shingle/.test(name) || themedRoof.some((prefix) => name.startsWith(prefix))
      ? 'roof'
      : /wood/.test(name)
        ? 'wood'
        : /stone|plaster|paper|cream/.test(name)
          ? 'stone'
          : 'plain'
  mat.roughness = kind === 'roof' ? 0.68 : kind === 'thatch' ? 0.92 : kind === 'wood' ? 0.8 : kind === 'stone' ? 0.78 : 0.82
  mat.metalness = /gold/.test(name) ? 0.55 : 0
  if (/glass/.test(name)) {
    mat.metalness = 0.18
    mat.roughness = 0.32
  }
  mat.customProgramCacheKey = () => `castle-finish-v3-${kind}`
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vCastlePos;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n vCastlePos = position;')
    const variation = {
      roof: 'shade *= 0.94 + 0.08 * sin(vCastlePos.y * 34.0) * sin(vCastlePos.x * 11.0);',
      thatch: 'shade *= 0.90 + 0.12 * sin(vCastlePos.y * 46.0 + sin(vCastlePos.x * 13.0) * 2.0);',
      wood: 'shade *= 0.95 + 0.06 * sin(vCastlePos.y * 19.0);',
      stone: 'shade *= 0.97 + 0.04 * sin(vCastlePos.y * 9.0) * sin(vCastlePos.x * 7.0);',
      plain: '',
    }[kind]
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying vec3 vCastlePos;\nvoid main() {')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float shade = 1.0;
         ${variation}
         diffuseColor.rgb *= clamp(shade, 0.85, 1.08);`,
      )
  }
  mat.needsUpdate = true
}

const MODEL_SUBJECTS = [
  'chinese',
  'mathematics',
  'english',
  'ethics_law',
  'art',
  'pe_health',
  'personal_social',
  'information_technology',
] as const

const ALIASES: Record<string, string> = {
  math: 'mathematics',
  politics: 'ethics_law',
  physical_education: 'pe_health',
}

/** Resolve a taxonomy subject to the modelled subject key, or null. */
export function modelSubject(subject: string): string | null {
  const key = ALIASES[subject] ?? subject
  return (MODEL_SUBJECTS as readonly string[]).includes(key) ? key : null
}

function assetUrl(file: string): string {
  const base = import.meta.env.BASE_URL || '/'
  // Vite serves `public/` from the app root; with base `/child/` the files
  // are already at `/child/models/...`, so do not add a second `/child/`.
  return `${base.replace(/\/$/, '')}/models/castle/growth/${file}`
}

function cloneModel(source: Group): Group {
  const clone = source.clone(true)
  clone.traverse((obj: Object3D) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    // Only parts big enough to matter cast shadows: bodies, roofs, towers.
    // Windows, trims and ornaments skip the shadow pass, roughly halving
    // the draw calls the imported landmarks cost.
    mesh.geometry.computeBoundingBox()
    const size = mesh.geometry.boundingBox?.getSize(new Vector3()) ?? new Vector3()
    const large = size.x > 0.5 || size.y > 0.5
    mesh.castShadow = large
    mesh.receiveShadow = true
    // Keep imported node transforms: zeroing a mesh's local rotation would
    // detach tilted roof panels and arches from their walls.
    mesh.userData.castleArt = true
  })
  return clone
}

export async function loadCastleModels(castle: CastleIndex): Promise<CastleModelSet> {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  const loader = new GLTFLoader()
  const wanted = new Set(castle.towers.map((tower) => modelSubject(tower.subject)))
  const files: string[] = []
  for (const subject of MODEL_SUBJECTS) {
    if (!wanted.has(subject)) continue
    for (let stage = 1; stage <= GROWTH_STAGES; stage += 1) {
      files.push(`${subject}-lv${stage}.glb`)
    }
  }

  const loaded = new Map<string, Group>()
  // Keep the immutable sources alive for the lifetime of the scene; clones
  // share their geometry and materials and are disposed by the scene owner.
  await Promise.all(
    files.map(
      (file) =>
        new Promise<void>((resolve) => {
          loader.load(
            assetUrl(file),
            (gltf) => {
              gltf.scene.traverse((obj: Object3D) => {
                const mesh = obj as Mesh
                if (!mesh.isMesh) return
                const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
                materials.forEach((material) => {
                  if (material) applyCastleMaterialFinish(material as MeshStandardMaterial)
                })
              })
              loaded.set(file.replace('.glb', ''), gltf.scene)
              resolve()
            },
            undefined,
            () => resolve(),
          )
        }),
    ),
  )

  return {
    glbs: loaded,
    dispose: () => {
      loaded.forEach((root) => {
        root.traverse((obj: Object3D) => {
          const mesh = obj as Mesh
          if (!mesh.isMesh) return
          mesh.geometry?.dispose()
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          materials.forEach((material) => {
            if (!material) return
            Object.values(material).forEach((value) => {
              if (value && typeof value === 'object' && 'isTexture' in value) {
                ;(value as { dispose: () => void }).dispose()
              }
            })
            material.dispose()
          })
        })
      })
      loaded.clear()
    },
  }
}

/** The Blender-built building for one subject at one growth stage (1–5). */
export function subjectModel(models: CastleModelSet, subject: string, stage: number): Group | null {
  const key = modelSubject(subject)
  if (!key) return null
  const clamped = Math.max(1, Math.min(GROWTH_STAGES, Math.round(stage)))
  const source = models.glbs.get(`${key}-lv${clamped}`)
  return source ? cloneModel(source) : null
}
