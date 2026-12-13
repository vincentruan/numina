import type { Level } from './contract'
export interface Rect { x:number; y:number; w:number; h:number }
export interface AtlasSlot { model:Rect; label:Rect }
export interface AtlasLayout { safe:Rect; page:number; pages:number; start:number; count:number; slots:AtlasSlot[]; stage?:Rect }
export interface Insets { top:number; bottom:number; left?:number; right?:number }
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v))
export function atlasLayout(level:Level,width:number,height:number,total:number,page=0,insets:Insets={top:12,bottom:12}):AtlasLayout {
  const w=Math.max(1,width),h=Math.max(1,height)
  const l=Math.min(insets.left??12,w/4),r=Math.min(insets.right??12,w/4)
  const top=Math.min(insets.top,h*.32),bottom=Math.min(insets.bottom,h*.34)
  const safe={x:l,y:top,w:Math.max(1,w-l-r),h:Math.max(1,h-top-bottom)}
  const cols=safe.w>=760?4:safe.w>=580?3:2
  // Compact screens page sooner, rather than collapsing the atlas into a tower.
  const maxRows=level==='A'?4:3
  const rows=clamp(Math.floor(safe.h/130),1,maxRows)
  const limit=level==='C'?3:Math.min(level==='A'?8:5,cols*rows)
  const n=Math.max(0,Math.floor(total)),pages=Math.max(1,Math.ceil(n/limit))
  const actualPage=clamp(Math.floor(page),0,pages-1),start=actualPage*limit,count=Math.max(0,Math.min(limit,n-start))
  const slots:AtlasSlot[]=[]
  if(level==='C') {
    // Reserve a real readable stage label strip, separate from the CTA.
    const labelH=Math.min(54,safe.h*.23)
    for(let i=0;i<count;i++){
      const cell=safe.w/count
      slots.push({model:{x:0,y:0,w:0,h:0},label:{x:safe.x+i*cell+3,y:safe.y+safe.h-labelH,w:Math.max(1,cell-6),h:labelH}})
    }
    return {safe,page:actualPage,pages,start,count,slots,stage:{x:safe.x+4,y:safe.y+4,w:Math.max(1,safe.w-8),h:Math.max(1,safe.h-labelH-12)}}
  }
  if(!count)return{safe,page:actualPage,pages,start,count,slots}
  let pattern:number[]=[]
  if(cols===2 && count===5) pattern=[2,1,2] // central hero, breathing room on both sides
  else if(cols===2 && count===3 && rows>=2) pattern=[1,2]
  else {
    let left=count
    while(left>0){const n=Math.min(cols,left);pattern.push(n);left-=n}
  }
  // A slightly varied rhythm gives the atlas a constellation composition, not a list.
  const rowWeights=pattern.map(n=>n===1?1.12:1)
  const sum=rowWeights.reduce((a,b)=>a+b,0)
  let y=safe.y
  pattern.forEach((n,row)=>{
    const ch=safe.h*rowWeights[row]/sum
    const cell=safe.w/(n===1?1.4:Math.max(n,cols===2?2:n))
    const groupW=cell*n
    const x0=safe.x+(safe.w-groupW)/2
    const labelH=Math.min(46,ch*.34)
    for(let c=0;c<n;c++){
      const x=x0+c*cell
      const inset=Math.min(10,cell*.045)
      const offset=n===2?(c===row%2?3:-3):0
      const mh=Math.max(1,ch-labelH-9)
      slots.push({model:{x:x+inset,y:y+4+offset,w:Math.max(1,cell-2*inset),h:Math.max(1,mh-4)},
        label:{x:x+3,y:y+ch-labelH-1,w:Math.max(1,cell-6),h:labelH}})
    }
    y+=ch
  })
  return {safe,page:actualPage,pages,start,count,slots}
}
export function stagePositions(count:number):readonly [number,number,number][] {
  if(count===1)return [[0,.07,.12]]
  if(count===2)return [[-.94,.07,.02],[.94,.07,.02]]
  if(count===3)return [[-1.06,.07,-.16],[0,.07,.62],[1.06,.07,-.16]]
  return []
}
export function visibleEdges(edges:readonly {source:string;target:string}[],ids:readonly string[]) {
  const set=new Set(ids),seen=new Set<string>()
  return edges.filter(e=>{
    if(e.source===e.target||!set.has(e.source)||!set.has(e.target))return false
    const key=JSON.stringify([e.source,e.target].sort())
    if(seen.has(key))return false
    seen.add(key);return true
  }).slice(0,8)
}

export interface StageLabel { id:string; x:number; y:number; w:number; h:number; anchorX:number; anchorY:number }
/** Place the chips near their buildings; deterministic safe strip only if all nearby candidates collide. */
export function attachStageLabels(items:readonly StageLabel[],safe:Rect,fallback:readonly AtlasSlot[]):StageLabel[]{
  const placed:StageLabel[]=[]
  for(const item of items){
    const w=Math.min(item.w,safe.w),h=Math.min(item.h,safe.h)
    const options=[[0,0],[0,48],[0,-48],[0,96],[-w*.55,0],[w*.55,0],[0,-96]]
      .map(([dx,dy])=>({...item,w,h,
        x:clamp(item.anchorX+dx,safe.x+w/2,safe.x+safe.w-w/2),
        y:clamp(item.anchorY+26+dy,safe.y+h/2,safe.y+safe.h-h/2)}))
    const good=options.find(c=>placed.every(p=>Math.abs(c.x-p.x)>=(c.w+p.w)/2+4||Math.abs(c.y-p.y)>=(c.h+p.h)/2+4))
    if(!good)return items.map((v,i)=>{const f=fallback[i].label;return {...v,x:f.x+f.w/2,y:f.y+f.h/2,w:f.w,h:f.h}})
    placed.push(good)
  }
  return placed
}
