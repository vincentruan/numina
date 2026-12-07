/** Lazy GLB asset loading and disposal for knowledge-universe art kits. */
import { Vector3, type Group, type Mesh, type MeshStandardMaterial, type Object3D, type Texture } from 'three'
import { applyCastleMaterialFinish } from '../castle3d/CastleModelAssets'

export interface UniverseAssetSet {
  glbs: Map<string, Group>
  dispose(): void
}

const ASSET_FILES = [
  'planet-decor.glb',
  'island-landmarks.glb',
  'stage-stations.glb',
] as const

function assetUrl(file: string): string {
  const base = import.meta.env.BASE_URL || '/'
  return `${base.replace(/\/$/, '')}/models/knowledge-universe/${file}`
}

/** Load all art kits; failures are non-fatal so procedural geometry still renders. */
export async function loadUniverseAssets(): Promise<UniverseAssetSet> {
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
  const loader = new GLTFLoader()
  const glbs = new Map<string, Group>()
  await Promise.all(ASSET_FILES.map((file) => new Promise<void>((resolve) => {
    loader.load(assetUrl(file), (gltf) => {
      gltf.scene.traverse((obj: Object3D) => {
        const mesh = obj as Mesh
        if (!mesh.isMesh) return
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        materials.forEach((material) => {
          if (material) applyCastleMaterialFinish(material as MeshStandardMaterial)
        })
        mesh.geometry?.computeBoundingBox()
        const size = mesh.geometry?.boundingBox?.getSize(new Vector3()) ?? new Vector3()
        mesh.castShadow = size.x > 0.5 || size.y > 0.5
        mesh.receiveShadow = true
        mesh.userData.universeArt = true
      })
      glbs.set(file.replace('.glb', ''), gltf.scene)
      resolve()
    }, undefined, () => resolve())
  })))
  return {
    glbs,
    dispose: () => {
      glbs.forEach((root) => {
        root.traverse((obj: Object3D) => {
          const mesh = obj as Mesh
          if (!mesh.isMesh) return
          mesh.geometry?.dispose()
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          materials.forEach((material) => {
            if (!material) return
            Object.values(material).forEach((value) => {
              if (value && typeof value === 'object' && 'isTexture' in value) {
                (value as Texture).dispose()
              }
            })
            material.dispose()
          })
        })
      })
      glbs.clear()
    },
  }
}
