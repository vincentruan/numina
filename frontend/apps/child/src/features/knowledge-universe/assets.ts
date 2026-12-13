import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'

export const ASSET_ROOT = `${import.meta.env.BASE_URL.replace(/\/?$/, '/')}assets/3d/numina-universe-v4/`
export const SKY = `${ASSET_ROOT}textures/storybook-sky.webp`
export const CLOUD = `${ASSET_ROOT}textures/cloud-soft.png`
export const GLOW = `${ASSET_ROOT}textures/spark-glow.png`
export interface Instance { root:THREE.Group; clips:THREE.AnimationClip[] }
export function release(root:THREE.Object3D) {
  const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>()
  root.traverse(o=>{
    const m=o as THREE.Mesh
    if(!m.isMesh)return
    geometries.add(m.geometry)
    for(const mat of Array.isArray(m.material)?m.material:[m.material])materials.add(mat)
  })
  for(const mat of materials){
    for(const v of Object.values(mat))if(v && (v as THREE.Texture).isTexture)textures.add(v as THREE.Texture)
    mat.dispose()
  }
  geometries.forEach(g=>g.dispose());textures.forEach(t=>t.dispose())
}
export class Assets {
  private loader=new GLTFLoader()
  private cache=new Map<string,Promise<GLTF>>()
  private resolved=new Set<GLTF>()
  private closed=false
  async get(name:string):Promise<Instance|undefined>{
    if(this.closed)return
    let task=this.cache.get(name)
    if(!task){
      task=this.loader.loadAsync(`${ASSET_ROOT}models/${name}.glb`).then(g=>{
        if(this.closed){release(g.scene);throw new Error('Asset owner disposed')}
        this.resolved.add(g);return g
      }).catch(e=>{this.cache.delete(name);throw e})
      this.cache.set(name,task)
    }
    try{
      const g=await task
      if(this.closed)return
      return {root:g.scene.clone(true),clips:g.animations}
    }catch(e){if(!this.closed)console.warn('[Universe V4] asset fallback',name,e);return}
  }
  dispose(){
    this.closed=true
    this.resolved.forEach(g=>release(g.scene))
    this.resolved.clear();this.cache.clear()
  }
}
/** Owned by an individual scene revision, not the shared GLB cache. */
export function fallbackModel(kind:'island'|'world'|'landmark'):Instance{
  const root=new THREE.Group()
  const make=(g:THREE.BufferGeometry,color:string)=>new THREE.Mesh(g,new THREE.MeshStandardMaterial({color,roughness:.85}))
  if(kind!=='landmark'){
    const turf=make(new THREE.SphereGeometry(1,24,16),'#A8CD8C');turf.scale.set(kind==='world'?2.1:1.35,.18,kind==='world'?1.75:1.1)
    const stone=make(new THREE.SphereGeometry(1,24,16),'#B29AAC');stone.scale.set(kind==='world'?2:1.26,.65,kind==='world'?1.65:1.0);stone.position.y=-.39
    root.add(stone,turf)
  }
  if(kind!=='world'){
    const gem=make(new THREE.IcosahedronGeometry(kind==='landmark'?.32:.27,1),'#F6C877')
    gem.position.y=.36;root.add(gem)
  }
  return {root,clips:[]}
}
