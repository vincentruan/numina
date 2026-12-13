import * as THREE from 'three'
import type { WebGPURenderer } from 'three/webgpu'
export type AtlasRenderer = THREE.WebGLRenderer | WebGPURenderer
/** One renderer per mounted feature. WebGPU auto-falls back to WebGL2; explicit fallback if init rejects. */
export async function createRenderer(forceWebGL=false):Promise<AtlasRenderer>{
  let gpu:WebGPURenderer|undefined
  try{
    const mod=await import('three/webgpu')
    gpu=new mod.WebGPURenderer({alpha:true,antialias:true,forceWebGL})
    await gpu.init()
    gpu.setClearColor(0x000000,0)
    gpu.outputColorSpace=THREE.SRGBColorSpace
    gpu.toneMapping=THREE.ACESFilmicToneMapping
    gpu.toneMappingExposure=1.12
    return gpu
  }catch(error){
    try{gpu?.dispose()}catch{/* failed init */}
    console.warn('[Universe V4] WebGPU renderer initialization fallback',error)
    const gl=new THREE.WebGLRenderer({alpha:true,antialias:true,powerPreference:'high-performance'})
    gl.setClearColor(0x000000,0);gl.outputColorSpace=THREE.SRGBColorSpace
    gl.toneMapping=THREE.ACESFilmicToneMapping;gl.toneMappingExposure=1.12
    return gl
  }
}
