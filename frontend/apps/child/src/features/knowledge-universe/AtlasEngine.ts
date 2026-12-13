import * as THREE from 'three'
import { Assets, fallbackModel, release, type Instance } from './assets'
import { createRenderer, type AtlasRenderer } from './renderer'
import { atlasLayout, stagePositions, attachStageLabels, type AtlasLayout, type Insets, type Rect } from './layout'
import { semanticAsset, type LearningSnapshot } from './contract'

export interface LabelAnchor { id:string; x:number; y:number; w:number; h:number; anchorX?:number; anchorY?:number }
interface Visual { root:THREE.Group; base:THREE.Vector3; phase:number; amplitude:number; id?:string }
interface Revision {
  group:THREE.Group; owned:THREE.Object3D[]; mixers:THREE.AnimationMixer[];
  visuals:Visual[]; marks:Map<string,THREE.Object3D>; picks:THREE.Object3D[];
  landmarks:Map<string,THREE.Object3D>; sceneLayout:AtlasLayout
}
const blank=(layout:AtlasLayout):Revision=>({group:new THREE.Group(),owned:[],mixers:[],visuals:[],marks:new Map(),picks:[],landmarks:new Map(),sceneLayout:layout})
function disposeRevision(r:Revision){
  r.group.removeFromParent()
  for(const m of r.mixers){m.stopAllAction();m.uncacheRoot(m.getRoot())}
  for(const obj of r.owned)release(obj)
  r.group.clear()
}
function markId(root:THREE.Object3D,id:string){root.userData.learningId=id}
function projectedExtent(root:THREE.Object3D,camera:THREE.OrthographicCamera){
  root.updateWorldMatrix(true,true);camera.updateMatrixWorld(true)
  const box=new THREE.Box2()
  const v=new THREE.Vector3(),p=new THREE.Vector2()
  // Actual mesh vertices, not a world-axis box that overestimates a tilted island.
  // Only called while fitting a new revision, not on every render.
  root.traverseVisible(o=>{
    const mesh=o as THREE.Mesh
    if(!mesh.isMesh)return
    const position=mesh.geometry.getAttribute('position')
    if(!position)return
    for(let i=0;i<position.count;i++){
      v.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
      box.expandByPoint(p.set(v.x,v.y))
    }
  })
  return box
}
function fit(root:THREE.Group,slot:Rect,camera:THREE.OrthographicCamera,w:number,h:number){
  root.position.set(0,0,0);root.scale.setScalar(1)
  const box=projectedExtent(root,camera)
  if(box.isEmpty())return
  const size=box.getSize(new THREE.Vector2()),center=box.getCenter(new THREE.Vector2())
  const scale=Math.min(slot.w/Math.max(size.x,.01),slot.h/Math.max(size.y,.01))*.94
  root.scale.setScalar(scale)
  const x=slot.x+slot.w/2-w/2-center.x*scale
  const y=h/2-slot.y-slot.h/2-center.y*scale
  const right=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,0)
  const up=new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld,1)
  root.position.copy(right.multiplyScalar(x).add(up.multiplyScalar(y)))
  root.updateWorldMatrix(true,true)
}
function worldAnchor(o:THREE.Object3D,camera:THREE.OrthographicCamera,w:number,h:number){
  const box=new THREE.Box3().setFromObject(o)
  const p=box.getCenter(new THREE.Vector3())
  p.y=box.min.y
  p.project(camera)
  return {x:(p.x+1)*w/2,y:(1-p.y)*h/2}
}

export class AtlasEngine{
  private scene=new THREE.Scene()
  private camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,4000)
  private assets=new Assets()
  private renderer?:AtlasRenderer
  private active?:Revision
  private generation=0
  private destroyed=false
  private frame=0
  private last=0
  private clock=0
  private selection?:string
  private w=1
  private h=1
  private readonly ray=new THREE.Raycaster()
  private motion=typeof window.matchMedia==='function'?window.matchMedia('(prefers-reduced-motion: reduce)'):undefined
  private suspended=false
  private readonly visibility=()=>{
    this.last=0
    if(document.hidden){cancelAnimationFrame(this.frame);this.frame=0}
    else this.startLoop()
  }

  constructor(private host:HTMLElement,private onFailure:(error:unknown)=>void){
    const ambient=new THREE.HemisphereLight('#FFF3D8','#9E91C7',2.05)
    const sun=new THREE.DirectionalLight('#FFF0D0',2.6);sun.position.set(-4,7,5)
    const rim=new THREE.DirectionalLight('#CFDCFF',1.25);rim.position.set(3,2,-4)
    this.scene.add(ambient,sun,rim)
    this.camera.position.set(0,480,1050);this.camera.lookAt(0,0,0)
    this.camera.updateMatrixWorld(true)
    document.addEventListener('visibilitychange',this.visibility)
  }
  async init(forceWebGL=false){
    const renderer=await createRenderer(forceWebGL)
    if(this.destroyed){renderer.dispose();return false}
    this.renderer=renderer
    renderer.domElement.setAttribute('aria-hidden','true')
    renderer.domElement.style.cssText='display:block;position:absolute;inset:0;width:100%;height:100%;'
    this.host.appendChild(renderer.domElement)
    this.resize(this.host.clientWidth,this.host.clientHeight)
    this.startLoop()
    return true
  }
  resize(w:number,h:number){
    this.w=Math.max(1,w);this.h=Math.max(1,h)
    this.camera.left=-this.w/2;this.camera.right=this.w/2
    this.camera.top=this.h/2;this.camera.bottom=-this.h/2
    this.camera.updateProjectionMatrix();this.camera.updateMatrixWorld(true)
    if(this.renderer){
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.6))
      this.renderer.setSize(this.w,this.h,false)
    }
  }
  private startLoop(){
    if(this.frame||this.destroyed||this.suspended||document.hidden||!this.renderer)return
    this.frame=requestAnimationFrame(this.tick)
  }
  private tick=(time:number)=>{
    this.frame=0
    if(this.destroyed||this.suspended||!this.renderer||document.hidden)return
    const dt=this.last?Math.min(.05,(time-this.last)/1000):0;this.last=time
    try{
      if(this.active){
        const reduced=this.motion?.matches===true
        if(!reduced)this.clock+=dt
        for(const v of this.active.visuals){
          v.root.position.copy(v.base)
          if(!reduced)v.root.position.y+=Math.sin(this.clock*1.2+v.phase)*v.amplitude
        }
        for(const mixer of this.active.mixers) {
          if(reduced)mixer.setTime(0);else mixer.update(dt)
        }
        for(const mark of this.active.marks.values()){
          mark.rotation.y=reduced?0:this.clock*.65
          mark.position.y=mark.userData.baseY+(reduced?0:Math.sin(this.clock*2)*.045)
        }
      }
      this.renderer.render(this.scene,this.camera)
    }catch(e){
      this.suspended=true;this.onFailure(e);return
    }
    this.startLoop()
  }
  clear(){
    ++this.generation
    if(this.active){disposeRevision(this.active);this.active=undefined}
  }
  private async load(name:string,kind:'island'|'world'|'landmark',r:Revision):Promise<Instance>{
    const i=await this.assets.get(name)
    if(i)return i
    const f=fallbackModel(kind);r.owned.push(f.root);return f
  }
  private animate(i:Instance,r:Revision){
    if(i.clips.length){
      const mixer=new THREE.AnimationMixer(i.root)
      for(const clip of i.clips)mixer.clipAction(clip).play()
      r.mixers.push(mixer)
    }
  }
  private steps(r:Revision,root:THREE.Group,points:readonly [number,number,number][]){
    if(points.length<2)return
    const path=new THREE.Group()
    // Real visual connectors between buildings, not a claim about prerequisites.
    const geo=new THREE.SphereGeometry(1,12,8)
    const mat=new THREE.MeshStandardMaterial({color:'#EAD5AF',roughness:.9})
    for(let i=0;i<points.length-1;i++){
      const a=new THREE.Vector3(...points[i]),b=new THREE.Vector3(...points[i+1])
      for(let k=1;k<8;k++){
        const p=a.clone().lerp(b,k/8);p.y=.075
        const m=new THREE.Mesh(geo,mat);m.scale.set(.135,.035,.105);m.position.copy(p);path.add(m)
      }
    }
    root.add(path);r.owned.push(path)
  }
  async show(snapshot:LearningSnapshot,page:number,insets:Insets):Promise<LabelAnchor[]|undefined>{
    const generation=++this.generation
    if(this.active){disposeRevision(this.active);this.active=undefined}
    const width=this.w,height=this.h
    const l=atlasLayout(snapshot.level,width,height,snapshot.nodes.length,page,insets)
    const nodes=snapshot.nodes.slice(l.start,l.start+l.count)
    const r=blank(l)
    const stale=()=>this.destroyed||generation!==this.generation
    try{
      if(snapshot.level==='C'&&nodes.length&&l.stage){
        const landmarkNames=nodes.length===1?['pavilion']:nodes.length===2?['cottage','portal']:['cottage','pavilion','portal']
        const topic=snapshot.topic??'generic'
        const prop=`prop-${topic}`
        const [world,landmarks,propAsset,star]=await Promise.all([
          this.load('stage-world','world',r),
          Promise.all(landmarkNames.map(n=>this.load(`landmark-${n}`,'landmark',r))),
          this.assets.get(prop),this.assets.get('discovery-star')
        ])
        if(stale()){disposeRevision(r);return}
        const island=new THREE.Group();island.add(world.root);this.animate(world,r)
        const positions=stagePositions(nodes.length)
        this.steps(r,island,positions)
        if(propAsset){
          propAsset.root.position.set(0,.075,-.83);propAsset.root.scale.setScalar(.67)
          island.add(propAsset.root)
        }
        nodes.forEach((node,i)=>{
          const a=landmarks[i];a.root.position.set(...positions[i])
          // The landmarks have their origins at their feet and are independent of terrain.
          a.root.scale.setScalar(nodes.length===1?1.13:.94)
          markId(a.root,node.id);island.add(a.root)
          r.picks.push(a.root);r.landmarks.set(node.id,a.root)
          if(star){
            const marker=star.root.clone(true)
            const top=new THREE.Box3().setFromObject(a.root).max.y
            marker.position.set(positions[i][0],top+.26,positions[i][2])
            marker.userData.baseY=marker.position.y
            marker.visible=node.id===this.selection
            island.add(marker);r.marks.set(node.id,marker)
          }
        })
        // Fit including all potential marker positions, then set actual visibility.
        for(const m of r.marks.values())m.visible=true
        fit(island,l.stage,this.camera,width,height)
        for(const [id,m] of r.marks)m.visible=id===this.selection
        r.group.add(island);r.visuals.push({root:island,base:island.position.clone(),phase:0,amplitude:1.7})
      }else{
        const items=await Promise.all(nodes.map(n=>this.load(n.asset??semanticAsset(snapshot.level,n.label),'island',r)))
        if(stale()){disposeRevision(r);return}
        nodes.forEach((node,i)=>{
          const asset=items[i],slot=l.slots[i]
          const wrapper=new THREE.Group();wrapper.add(asset.root)
          markId(wrapper,node.id);this.animate(asset,r)
          fit(wrapper,slot.model,this.camera,width,height)
          r.group.add(wrapper);r.picks.push(wrapper)
          r.visuals.push({root:wrapper,base:wrapper.position.clone(),phase:i*.77,amplitude:1.7,id:node.id})
        })
      }
      if(stale()){disposeRevision(r);return}
      this.active=r;this.scene.add(r.group);this.scene.updateMatrixWorld(true)
      this.setSelection(this.selection)
      return this.anchors()
    }catch(e){disposeRevision(r);if(!stale())throw e;return}
  }
  setSelection(id?:string){
    this.selection=id
    if(this.active)for(const [key,m] of this.active.marks)m.visible=key===id
  }
  anchors():LabelAnchor[]{
    const r=this.active;if(!r)return []
    const l=r.sceneLayout
    if(r.landmarks.size){
      // Labels are attached near the actual landmark base; only fall back to the safe strip if needed.
      const items=Array.from(r.landmarks.entries()).map(([id,o],i)=>{
        const s=l.slots[i].label,a=worldAnchor(o,this.camera,this.w,this.h)
        return {id,x:s.x+s.w/2,y:s.y+s.h/2,w:Math.min(s.w,136),h:Math.min(s.h,44),anchorX:a.x,anchorY:a.y}
      })
      return attachStageLabels(items,l.safe,l.slots)
    }
    return r.visuals.flatMap((v,i)=>{
      if(!v.id)return []
      const s=l.slots[i].label;return [{id:v.id,x:s.x+s.w/2,y:s.y+s.h/2,w:s.w,h:s.h}]
    })
  }
  pick(clientX:number,clientY:number):string|undefined{
    if(!this.active||!this.renderer||this.suspended)return
    const rect=this.host.getBoundingClientRect()
    if(rect.width<=0||rect.height<=0)return
    const ndc=new THREE.Vector2((clientX-rect.left)/rect.width*2-1,1-(clientY-rect.top)/rect.height*2)
    this.scene.updateMatrixWorld(true)
    this.ray.setFromCamera(ndc,this.camera)
    for(const hit of this.ray.intersectObjects(this.active.picks,true)){
      let o:THREE.Object3D|null=hit.object
      while(o){if(typeof o.userData.learningId==='string')return o.userData.learningId;o=o.parent}
    }
  }
  dispose(){
    if(this.destroyed)return
    this.destroyed=true;this.clear()
    cancelAnimationFrame(this.frame);this.frame=0
    document.removeEventListener('visibilitychange',this.visibility)
    this.assets.dispose()
    if(this.renderer){this.renderer.domElement.remove();this.renderer.dispose();this.renderer=undefined}
  }
}
