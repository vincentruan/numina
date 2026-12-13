import { atlasLayout, stagePositions, visibleEdges, attachStageLabels } from './layout'
import { canLaunch, validSelection, semanticAsset, type Level, type LearningSnapshot } from './contract'
const assert=(x:boolean,msg:string)=>{if(!x)throw new Error(msg)}
let scenarios=0
for(const [w,h] of [[320,420],[375,660],[500,700],[768,340],[1024,720],[1440,900]]){
  for(const level of ['A','B','C'] as Level[])for(const total of [0,1,2,3,5,8,12,45,321]){
    const insets={top:52,bottom:level==='C'?100:54,left:10,right:10}
    const first=atlasLayout(level,w,h,total,0,insets)
    let covered=0
    for(let page=0;page<first.pages;page++){
      const l=atlasLayout(level,w,h,total,page,insets)
      assert(l.start===covered,'no missing nodes')
      assert(l.count<=(level==='A'?8:level==='B'?5:3),'capacity')
      covered+=l.count
      for(const s of l.slots){
        for(const r of [s.model,s.label]){
          if(!r.w&&!r.h)continue
          assert(r.x>=0&&r.y>=0&&r.x+r.w<=w+1e-5&&r.y+r.h<=h+1e-5,'viewport bounds')
        }
      }
      for(let i=0;i<l.slots.length;i++)for(let j=i+1;j<l.slots.length;j++){
        const a=l.slots[i].label,b=l.slots[j].label
        assert(a.x+a.w<=b.x+1e-5||b.x+b.w<=a.x+1e-5||a.y+a.h<=b.y+1e-5||b.y+b.h<=a.y+1e-5,'label overlap')
      }
      if(level==='C')assert(stagePositions(l.count).length===l.count,'one landmark per real stage')
      scenarios++
    }
    assert(covered===total,'all nodes reachable')
  }
}
const edges=visibleEdges([{source:'a',target:'b'},{source:'b',target:'a'},{source:'a',target:'a'},{source:'b',target:'hidden'}],['a','b'])
assert(edges.length===1,'only distinct visible relations')
const s:LearningSnapshot={key:'C:ratio',level:'C',title:'比与比例',nodes:[{id:'0',label:'难度 0'},{id:'1',label:'难度 1',locked:true}],selectedId:'1',canChallenge:true}
assert(!validSelection(s,'1')&&!canLaunch(s),'locked stage cannot enter')
assert(canLaunch({...s,selectedId:'0'}),'host-permitted stage can enter')
assert(!canLaunch({...s,selectedId:'0',canChallenge:false}),'host denies challenge')
assert(semanticAsset('B','比与比例')==='topic-ratio','ratio semantic asset')
const stageLayout=atlasLayout('C',320,480,3,0,{top:52,bottom:100})
const anchored=attachStageLabels([0,1,2].map((n)=>({id:String(n),x:160,y:230,w:96,h:44,anchorX:158+n*3,anchorY:212+n*2})),stageLayout.safe,stageLayout.slots)
for(let i=0;i<anchored.length;i++)for(let j=i+1;j<anchored.length;j++){
  const a=anchored[i],b=anchored[j]
  assert(Math.abs(a.x-b.x)>=(a.w+b.w)/2||Math.abs(a.y-b.y)>=(a.h+b.h)/2,'C anchored labels overlap')
}
console.log(`PASS: ${scenarios} paginated layout scenarios, business gates and edge rules`)
