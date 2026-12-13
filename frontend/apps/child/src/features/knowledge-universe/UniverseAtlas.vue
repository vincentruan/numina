<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, nextTick, useTemplateRef } from 'vue'
import { AtlasEngine, type LabelAnchor } from './AtlasEngine'
import { SKY, CLOUD, GLOW } from './assets'
import { atlasLayout, visibleEdges, type Insets } from './layout'
import { canLaunch, validSelection, type LearningSnapshot } from './contract'

const props=withDefaults(defineProps<{ snapshot:LearningSnapshot; forceWebGL?:boolean; labels?:{ loading:string; empty:string; gpuFallback:string; retry:string; practice:string; previous:string; next:string; progress:string; page:string } }>(),{forceWebGL:false})
const emit=defineEmits<{ activate:[id:string]; challenge:[id:string]; title:[title:string]; retry:[] }>()
const viewport=useTemplateRef<HTMLElement>('viewport'),canvasHost=useTemplateRef<HTMLElement>('canvasHost')
const ui=computed(()=>props.labels ?? {
  loading:'正在打开知识星图…', empty:'这里暂时没有可探索的学习节点。',
  gpuFallback:'当前设备暂时无法显示 3D 星图，仍然可以继续学习。', retry:'重试 3D',
  practice:'开始挑战', previous:'上一页', next:'下一页', progress:'学习进度', page:'知识星图分页',
})
const size=ref({w:0,h:0}),page=ref(0)
const anchors=ref<LabelAnchor[]>([]),busy=ref(true),failed=ref(false)
let engine:AtlasEngine|undefined,observer:ResizeObserver|undefined,disposed=false,revision=0,ready=false
let press:{x:number;y:number;id:number}|undefined

const insets=computed<Insets>(()=>({top:props.snapshot.progress?52:10,bottom:props.snapshot.level==='C'?100:54,left:10,right:10}))
const layout=computed(()=>atlasLayout(props.snapshot.level,size.value.w||320,size.value.h||480,props.snapshot.nodes.length,page.value,insets.value))
const visible=computed(()=>props.snapshot.nodes.slice(layout.value.start,layout.value.start+layout.value.count))
const byId=computed(()=>new Map(props.snapshot.nodes.map(n=>[n.id,n])))
const labels=computed(()=>anchors.value.flatMap(a=>{const node=byId.value.get(a.id);return node?[{...a,node}]:[]}))
const edges=computed(()=>{
  if(props.snapshot.level!=='B')return []
  const map=new Map(anchors.value.map(a=>[a.id,a]))
  return visibleEdges(props.snapshot.edges??[],anchors.value.map(a=>a.id)).flatMap(e=>{
    const a=map.get(e.source),b=map.get(e.target);if(!a||!b)return []
    const dx=b.x-a.x,dy=b.y-a.y
    return [{key:JSON.stringify([e.source,e.target]),d:`M ${a.x} ${a.y-24} Q ${(a.x+b.x)/2+dy*.10} ${(a.y+b.y)/2-24-dx*.10} ${b.x} ${b.y-24}`}]
  })
})
const pageKey=computed(()=>JSON.stringify([props.snapshot.key,props.snapshot.level,props.snapshot.topic,props.snapshot.nodes.map(n=>[n.id,n.asset,n.label])]))
const progressPct=computed(()=>{const p=props.snapshot.progress;return p&&p.total>0?Math.min(100,Math.max(0,p.done/p.total*100)):0})
function activate(id:string){if(validSelection(props.snapshot,id))emit('activate',id)}
function launch(){if(canLaunch(props.snapshot)&&props.snapshot.selectedId)emit('challenge',props.snapshot.selectedId)}
function go(offset:number){
  const next=Math.min(layout.value.pages-1,Math.max(0,layout.value.page+offset))
  if(next===page.value)return
  page.value=next;void rebuild()
}
async function rebuild(){
  if(disposed||failed.value||!ready||!engine||!size.value.w||!size.value.h)return
  const token=++revision
  busy.value=true;anchors.value=[]
  try{
    engine.resize(size.value.w,size.value.h)
    engine.setSelection(props.snapshot.selectedId)
    const a=await engine.show(props.snapshot,page.value,insets.value)
    if(disposed||token!==revision)return
    if(a)anchors.value=a
    engine.setSelection(props.snapshot.selectedId)
  }catch(e){if(token===revision)fail(e)}
  finally{if(token===revision&&!disposed)busy.value=false}
}
function fail(e:unknown){
  if(disposed)return
  console.warn('[Universe V4] using accessible list fallback',e)
  ++revision;failed.value=true;busy.value=false;ready=false;anchors.value=[]
  engine?.dispose();engine=undefined
}
async function start(){
  if(disposed||!canvasHost.value)return
  failed.value=false;busy.value=true
  const instance=new AtlasEngine(canvasHost.value,fail);engine=instance
  try{
    if(!await instance.init(props.forceWebGL)||disposed||instance!==engine)return
    ready=true;await rebuild()
  }catch(e){if(instance===engine)fail(e)}
}
function retry(){emit('retry');void start()}
function down(e:PointerEvent){if(!busy.value&&!failed.value)press={x:e.clientX,y:e.clientY,id:e.pointerId}}
function up(e:PointerEvent){
  const p=press;press=undefined
  if(!p||p.id!==e.pointerId||Math.hypot(e.clientX-p.x,e.clientY-p.y)>10||busy.value)return
  const id=engine?.pick(e.clientX,e.clientY);if(id)activate(id)
}
watch(()=>props.snapshot.title,title=>emit('title',title),{immediate:true})
watch(()=>props.snapshot.key,()=>{page.value=0})
watch(pageKey,()=>{void rebuild()})
watch(()=>!!props.snapshot.progress,()=>{void rebuild()})
watch(()=>props.snapshot.selectedId,id=>engine?.setSelection(id))
watch(()=>props.forceWebGL,()=>{
  ++revision;engine?.dispose();engine=undefined;ready=false;anchors.value=[];void start()
})
onMounted(async()=>{
  await nextTick();if(disposed||!viewport.value)return
  const update=()=>{
    if(!viewport.value)return
    const w=viewport.value.clientWidth,h=viewport.value.clientHeight
    if(w===size.value.w&&h===size.value.h)return
    size.value={w,h}
    if(page.value>=layout.value.pages)page.value=layout.value.pages-1
    void rebuild()
  }
  observer=new ResizeObserver(update);observer.observe(viewport.value);update()
  await start()
})
onBeforeUnmount(()=>{disposed=true;++revision;observer?.disconnect();engine?.dispose();engine=undefined})
</script>

<template>
  <!-- AppShell owns title, back button, safe areas, and bottom navigation. -->
  <section ref="viewport" class="ku4" :aria-label="snapshot.title" :aria-busy="busy"
    :style="{ backgroundImage:`url('${SKY}')` }">
    <div class="ku4-decoration" aria-hidden="true">
      <i class="ku4-cloud left" :style="{backgroundImage:`url('${CLOUD}')`}" />
      <i class="ku4-cloud right" :style="{backgroundImage:`url('${CLOUD}')`}" />
      <i class="ku4-spark s1" :style="{backgroundImage:`url('${GLOW}')`}" />
      <i class="ku4-spark s2" :style="{backgroundImage:`url('${GLOW}')`}" />
    </div>
    <svg v-if="!failed && edges.length" class="ku4-lines" :viewBox="`0 0 ${size.w} ${size.h}`" aria-hidden="true">
      <path v-for="edge in edges" :key="edge.key" :d="edge.d" fill="none" stroke="#ead8ff" stroke-width="1.6" stroke-linecap="round" opacity=".34" stroke-dasharray="4 6"/>
    </svg>
    <div ref="canvasHost" class="ku4-canvas" @pointerdown="down" @pointerup="up" @pointercancel="press=undefined" />
    <div v-if="snapshot.progress" class="ku4-progress">
      <span>{{ snapshot.progress.label ?? '学习进度' }}</span>
      <span class="ku4-progress-track" role="progressbar" :aria-valuemin="0" :aria-valuemax="Math.max(1,snapshot.progress.total)" :aria-valuenow="Math.max(0,Math.min(snapshot.progress.done,snapshot.progress.total))"><i :style="{width:`${progressPct}%`}" /></span>
      <span>{{ snapshot.progress.done }}/{{ snapshot.progress.total }}</span>
    </div>
    <svg v-if="snapshot.level==='C' && !failed && labels.length" class="ku4-leaders" :viewBox="`0 0 ${size.w} ${size.h}`" aria-hidden="true">
      <path v-for="a in labels.filter(a=>a.anchorX!==undefined)" :key="a.id"
        :d="`M ${a.anchorX} ${a.anchorY} Q ${a.anchorX} ${(a.y+(a.anchorY??a.y))/2} ${a.x} ${a.y-20}`"
        stroke="#f4e2bc" stroke-width="1.3" opacity=".44" fill="none" stroke-dasharray="3 5" />
    </svg>
    <div v-if="!failed && !busy" class="ku4-labels">
      <button v-for="a in labels" :key="a.id" type="button" class="ku4-label"
        :class="{selected:a.id===snapshot.selectedId,complete:a.node.completed}"
        :style="{left:`${a.x}px`,top:`${a.y}px`,maxWidth:`${a.w}px`}"
        :disabled="a.node.locked" :aria-pressed="snapshot.level==='C' ? a.id===snapshot.selectedId : undefined"
        :aria-label="`${a.node.label}${a.node.detail?'，'+a.node.detail:''}${a.node.locked?'，未解锁':''}`"
        @click="activate(a.id)">
        <span class="ku4-label-icon" aria-hidden="true">{{ a.node.locked?'🔒':a.node.completed?'✓':'✦' }}</span>
        <span class="ku4-label-name">{{ a.node.label }}</span>
        <small v-if="a.node.detail">{{ a.node.detail }}</small>
      </button>
    </div>
    <div v-if="busy" class="ku4-message" role="status">{{ ui.loading }}</div>
    <div v-else-if="failed" class="ku4-fallback">
      <p>{{ ui.gpuFallback }}</p>
      <button type="button" class="ku4-retry" @click="retry">{{ ui.retry }}</button>
      <button v-for="n in visible" :key="n.id" type="button" :disabled="n.locked" @click="activate(n.id)">{{ n.label }}<span v-if="n.detail"> · {{ n.detail }}</span></button>
    </div>
    <div v-else-if="!snapshot.nodes.length" class="ku4-message">{{ ui.empty }}</div>
    <div class="ku4-bottom">
      <div v-if="layout.pages>1" class="ku4-pages" :aria-label="ui.page">
        <button type="button" :disabled="busy||layout.page===0" :aria-label="ui.previous" @click="go(-1)">‹</button>
        <span>{{ layout.page+1 }} / {{ layout.pages }}</span>
        <button type="button" :disabled="busy||layout.page+1>=layout.pages" :aria-label="ui.next" @click="go(1)">›</button>
      </div>
      <button v-if="snapshot.level==='C'" class="ku4-cta" type="button" :disabled="busy||!canLaunch(snapshot)" @click="launch">{{ snapshot.challengeLabel??ui.practice }}</button>
    </div>
  </section>
</template>

<style scoped>
.ku4{position:relative;isolation:isolate;flex:1 1 auto;min-width:0;min-height:0;width:100%;height:100%;overflow:hidden;background:#3e4278 center/cover no-repeat;color:#fff7ed;font-family:inherit}
.ku4-decoration,.ku4-canvas,.ku4-labels,.ku4-lines,.ku4-leaders{position:absolute;inset:0;width:100%;height:100%}
.ku4-decoration{pointer-events:none;z-index:0;overflow:hidden}.ku4-lines{z-index:1;pointer-events:none}
.ku4-canvas{z-index:2;touch-action:pan-y;overflow:hidden}.ku4-leaders{z-index:3;pointer-events:none}.ku4-labels{z-index:4;pointer-events:none}
.ku4-cloud,.ku4-spark{position:absolute;display:block;background:center/contain no-repeat}
.ku4-cloud{width:70%;aspect-ratio:1;opacity:.25;animation:ku4-drift 19s ease-in-out infinite}
.ku4-cloud.left{left:-30%;bottom:-21%}.ku4-cloud.right{right:-33%;top:12%;animation-delay:-8s;opacity:.15}
.ku4-spark{width:52px;height:52px;animation:ku4-twinkle 4.4s ease-in-out infinite}
.ku4-spark.s1{left:8%;top:21%}.ku4-spark.s2{right:8%;bottom:24%;animation-delay:-2s}
.ku4-label{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;min-height:40px;min-width:44px;box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:5px;padding:6px 10px;border:1px solid rgba(255,255,255,.94);border-radius:22px;background:#fff7e9;color:#49415f;box-shadow:0 4px 14px #27234a44;font:inherit;font-size:clamp(11px,3vw,14px);font-weight:650;white-space:nowrap;cursor:pointer}
.ku4-label-name{overflow:hidden;text-overflow:ellipsis}.ku4-label small{font-size:10px;flex:none}.ku4-label-icon{color:#b58b3a;font-size:14px;flex:none}
.ku4-label.selected{background:#e6fff8;border-color:#82dcd2;box-shadow:0 0 14px #7cded56b}.ku4-label.complete .ku4-label-icon{color:#3d8c73}
.ku4-label:disabled{background:#eee9f0;color:#746c83;cursor:default}.ku4 button:focus-visible{outline:2px solid #ffe7ae;outline-offset:3px}
.ku4-progress{position:absolute;z-index:5;top:9px;left:12px;right:12px;display:flex;align-items:center;gap:9px;min-height:34px;padding:0 12px;border-radius:19px;background:#f9f4edf2;color:#49415f;font-size:12px;font-weight:600}
.ku4-progress-track{height:7px;flex:1;background:#dad6e6;border-radius:10px;overflow:hidden}.ku4-progress-track i{display:block;height:100%;background:#54bdb4;border-radius:10px}
.ku4-bottom{position:absolute;bottom:9px;left:10px;right:10px;z-index:6;display:flex;flex-direction:column;align-items:center;gap:5px;pointer-events:none}.ku4-bottom>*{pointer-events:auto}
.ku4-pages{display:flex;align-items:center;gap:9px;padding:2px 5px;background:#fff7edf0;color:#49415f;border-radius:24px;font-size:12px}.ku4-pages button{width:44px;height:40px;border:0;border-radius:20px;background:#fff;color:#534b70;font-size:22px}
.ku4-pages button:disabled{opacity:.4}.ku4-cta{min-height:46px;min-width:156px;padding:0 24px;border:1px solid #d7fff9;border-radius:25px;background:linear-gradient(110deg,#7fe1d5,#59bdcf);color:#234658;font:inherit;font-weight:700;box-shadow:0 5px 19px #8ce4e655}.ku4-cta:disabled{opacity:.55;box-shadow:none}
.ku4-message{position:absolute;inset:22% 15% auto;z-index:5;text-align:center;background:#332c6088;padding:15px;border-radius:18px;font-size:14px}
.ku4-fallback{position:absolute;z-index:5;inset:55px 12px 104px;overflow:auto;display:flex;flex-direction:column;gap:9px;padding:12px;background:#3e3869cc;border-radius:20px}.ku4-fallback button{min-height:44px;background:#fff6e6;color:#49415f;border:0;border-radius:12px;padding:8px;font:inherit}.ku4-fallback button:disabled{opacity:.55}.ku4-fallback p{margin:0 0 5px;font-size:13px}
@keyframes ku4-drift{0%,100%{transform:translateX(0)}50%{transform:translateX(22px)}}@keyframes ku4-twinkle{0%,100%{opacity:.22;transform:scale(.8)}50%{opacity:.7;transform:scale(1.13)}}
@media(prefers-reduced-motion:reduce){.ku4-cloud,.ku4-spark{animation:none}}
@media(max-height:500px){.ku4-progress{font-size:11px}.ku4-bottom{bottom:5px}}
</style>
