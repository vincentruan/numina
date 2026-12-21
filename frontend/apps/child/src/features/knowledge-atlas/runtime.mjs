import { artwork, ART_KEYS } from './art.mjs';
import { atlasLayout, stageAnchors, visibleEdges, canActivate, canLaunch, zoomAt } from './layout.mjs';
import { artworkKeyFromLabel } from './artworkPatterns.mjs';
const artKeys = new Set(ART_KEYS);
// UI strings come from the host. The defaults keep the offline demo self-contained.
const DEFAULT_LABELS = {
  loading:'正在打开知识宇宙…', empty:'这里还没有可探索的学习节点。', retry:'重新加载',
  locked:'未解锁', complete:'已完成', selected:'当前选中', progress:'进度', progressLabel:'学习进度',
  challenge:'开始挑战', previous:'上一页', next:'下一页', pages:'知识节点分页', nodeList:'知识节点列表',
  pageAnnouncement:(page,pages)=>`第 ${page} 页，共 ${pages} 页`,
};
const esc = v => String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const num = v => Number.isFinite(v) ? v : 0;
const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
function islandArt(node, s) {
  if(typeof node.artwork==='string' && /^(subject|topic)-/.test(node.artwork) && artKeys.has(node.artwork))return node.artwork;
  if(s.level==='A'){const k=artworkKeyFromLabel('subject',node.label);return k?`subject-${k}`:'topic-generic'}
  const topic=artworkKeyFromLabel('topic',node.label);
  if(topic)return `topic-${topic}`;
  return s.subject && artKeys.has(`subject-${s.subject}`)?`subject-${s.subject}`:'topic-generic';
}
function propArt(s){
  const topic=s.topic??artworkKeyFromLabel('topic',s.title);
  if(topic && artKeys.has(`prop-${topic}`))return `prop-${topic}`;
  if(s.subject && artKeys.has(`prop-subject-${s.subject}`))return `prop-subject-${s.subject}`;
  return 'prop-generic';
}
const icon = (name) => {
  if(name==='lock')return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 11V8a5 5 0 0 1 10 0v3M6 11h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="16" r="1.6" fill="currentColor"/></svg>';
  if(name==='check')return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  if(name==='play')return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4 20 12 7 20Z" fill="currentColor" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  if(name==='left'||name==='right')return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${name==='left'?'m15 5-7 7 7 7':'m9 5 7 7-7 7'}" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2 14.6 8.8 22 9.2 16.4 14 18.3 21 12 17 5.7 21 7.6 14 2 9.2 9.4 8.8Z" fill="currentColor"/></svg>';
};
let sequence=0;
function background(uid){
  let stars='';
  for(let i=0;i<90;i++){
    const x=(i*137.508+23)%600,y=(i*179.19+31)%900;
    stars+=`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i%12===0?1.65:i%3===0?1:.65}" fill="${i%5===0?'#ffdcae':'#f4e6ff'}" opacity="${i%12===0?.74:.24+(i%5)*.09}"/>`;
  }
  for(const [x,y] of [[82,143],[502,246],[322,89],[545,728],[98,642],[385,480]]){
    stars+=`<g class="nka-twinkle" style="--delay:-${(x+y)%5}s"><circle cx="${x}" cy="${y}" r="12" fill="url(#${uid}-star)"/><path d="M${x} ${y-6} Q${x+1} ${y-1} ${x+6} ${y} Q${x+1} ${y+1} ${x} ${y+6} Q${x-1} ${y+1} ${x-6} ${y} Q${x-1} ${y-1} ${x} ${y-6}Z" fill="#fff1d0"/></g>`;
  }
  return `<div class="nka-space" aria-hidden="true">
    <svg viewBox="0 0 600 900" preserveAspectRatio="xMidYMid slice" class="nka-sky">
      <defs><radialGradient id="${uid}-star"><stop stop-color="#ffdf9c" stop-opacity=".55"/><stop offset="1" stop-color="#ffdf9c" stop-opacity="0"/></radialGradient>
      <linearGradient id="${uid}-planet" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ddd0f3"/><stop offset="1" stop-color="#686da5"/></linearGradient></defs>
      ${stars}
      <g opacity=".46" transform="translate(525 72) rotate(-23)"><ellipse rx="49" ry="13" fill="none" stroke="#f0ccae" stroke-width="2"/><circle r="24" fill="url(#${uid}-planet)"/><path d="M-48 0 Q-14 18 48 0" fill="none" stroke="#f1cfb2" stroke-width="2.7"/></g>
      <g opacity=".23" stroke="#e1c6f2" fill="none"><ellipse cx="306" cy="430" rx="290" ry="150" transform="rotate(-23 306 430)" stroke-width="1"/><ellipse cx="306" cy="430" rx="265" ry="274" transform="rotate(16 306 430)" stroke-width=".8" stroke-dasharray="2 12"/></g>
    </svg>
    <span class="nka-cloud nka-cloud-a"></span><span class="nka-cloud nka-cloud-b"></span>
    <span class="nka-cloud nka-cloud-c"></span>
  </div>`;
}
function status(n){return n.status==='locked'?'lock':n.status==='complete'?'check':'star'}
function aria(n,selected,L){
  return esc([n.label,n.detail,n.status==='locked'?L.locked:n.status==='complete'?L.complete:null,selected?L.selected:null,
    Number.isFinite(n.progress)?`${L.progress} ${Math.round(clamp(n.progress,0,1)*100)}%`:null].filter(Boolean).join(' · '));
}
function chip(n) {
  const hasProgress=Number.isFinite(n.progress);
  return `<span class="nka-chip"><span class="nka-node-icon">${icon(status(n))}</span><span class="nka-node-name">${esc(n.label)}</span>${n.detail?`<span class="nka-detail">${esc(n.detail)}</span>`:''}${hasProgress?`<span class="nka-mini-progress" aria-hidden="true"><i style="width:${clamp(n.progress,0,1)*100}%"></i></span>`:''}</span>`;
}
function stateClass(n,s){
  return `${n.status==='locked'?' is-locked':''}${n.status==='complete'?' is-complete':''}${s.selectedId===n.id?' is-selected':''}`;
}
function nodeButton(n,s,slot,scope){
  const selected=s.selectedId===n.id,L=s.labels??DEFAULT_LABELS;
  return `<button type="button" class="nka-node${stateClass(n,s)}" data-action="node" data-id="${esc(n.id)}"
    aria-label="${aria(n,selected,L)}"${n.status==='locked'?' disabled':''}${selected?' aria-current="true"':''}
    style="--x:${slot.x}px;--y:${slot.y}px;--w:${slot.w}px;--h:${slot.h}px;--art-h:${slot.artH}px;--label-h:${slot.labelH}px;--depth:${slot.depth}px;--delay:-${(slot.index*.73)%4}s">
    <span class="nka-depth"><span class="nka-float"><span class="nka-art">${artwork(islandArt(n,s),scope)}</span></span></span>
    ${chip(n)}
  </button>`;
}
function edgeMarkup(s,l,nodes) {
  if(s.level!=='C'||!s.edges?.length)return '';
  const slots=new Map(nodes.map((n,i)=>[n.id,l.slots[i]]));
  const vw=l.world?.w||l.w,vh=l.world?.h||l.h;
  const lines=visibleEdges(s.edges,nodes.map(n=>n.id)).map((edge)=>{
    const a=slots.get(edge.source),b=slots.get(edge.target);
    const x1=a.x+a.w/2,y1=a.y+a.artH*.67,x2=b.x+b.w/2,y2=b.y+b.artH*.67;
    const mx=(x1+x2)/2+(y2-y1)*.12,my=(y1+y2)/2-(x2-x1)*.1;
    return `<path d="M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}" stroke="#ead5ff" stroke-width="5" opacity=".09" fill="none"/><path d="M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}" stroke="#e4d2fa" stroke-width="1.5" stroke-dasharray="4 6" stroke-linecap="round" opacity=".46" fill="none"/>`;
  }).join('');
  return `<svg class="nka-edges" viewBox="0 0 ${vw} ${vh}" style="position:absolute;left:0;top:0;width:${vw}px;height:${vh}px" aria-hidden="true">${lines}</svg>`;
}
function stageMarkup(s,l,nodes,scope){
  const a=stageAnchors(nodes.length),w=l.world,L=s.labels??DEFAULT_LABELS;
  if(!nodes.length)return '';
  const propPosition=nodes.length===1?{x:32,y:44,w:30}:nodes.length===2?{x:50,y:42,w:29}:{x:50,y:42,w:28};
  let trail='';
  for(let i=0;i<a.length-1;i++){
    const p=a[i],q=a[i+1],x=p.x*6,y=p.y*4.9,xx=q.x*6,yy=q.y*4.9;
    trail+=`<path d="M${x} ${y} Q${(x+xx)/2} ${Math.max(y,yy)+18} ${xx} ${yy}" stroke="#dfc49b" stroke-width="14" stroke-linecap="round" fill="none" opacity=".70"/><path d="M${x} ${y} Q${(x+xx)/2} ${Math.max(y,yy)+18} ${xx} ${yy}" stroke="#fff0bf" stroke-width="4" stroke-linecap="round" stroke-dasharray="1 13" fill="none"/>`;
  }
  return `<div class="nka-world" style="left:${w.x}px;top:${w.y}px;width:${w.w}px;height:${w.h}px">
    <div class="nka-world-depth"><div class="nka-world-art">${artwork('stage-world',scope+'-world')}</div></div>
    <svg class="nka-trail" viewBox="0 0 600 490" aria-hidden="true">${trail}</svg>
    <div class="nka-world-prop" aria-hidden="true" style="--px:${propPosition.x}%;--py:${propPosition.y}%;--pw:${propPosition.w}%">${artwork(propArt(s),scope+'-prop')}</div>
    ${nodes.map((n,i)=>`<button type="button" class="nka-stage${stateClass(n,s)}" data-action="node" data-id="${esc(n.id)}"
      aria-label="${aria(n,s.selectedId===n.id,L)}" aria-pressed="${s.selectedId===n.id}" ${n.status==='locked'?'disabled':''}
      style="--sx:${a[i].x}%;--sy:${a[i].y}%;--sw:${nodes.length===1?35:nodes.length===2?31:27}%;--order:${Math.round(a[i].y)}">
      <span class="nka-stage-glow" aria-hidden="true"></span><span class="nka-stage-art">${artwork('landmark-'+a[i].kind,scope+'-landmark-'+i)}</span>${chip(n)}
    </button>`).join('')}
  </div>`;
}
function progressMarkup(s,L=s.labels??DEFAULT_LABELS) {
  const p=s.progress;
  if(!p || !Number.isFinite(p.done) || !Number.isFinite(p.total) || p.total<=0)return '';
  const done=clamp(p.done,0,p.total),percent=done/p.total*100;
  return `<div class="nka-progress"><span class="nka-progress-name">${esc(p.label??L.progressLabel)}</span><span class="nka-progress-track" role="progressbar" aria-label="${esc(p.label??L.progressLabel)}" aria-valuemin="0" aria-valuemax="${p.total}" aria-valuenow="${done}"><i style="width:${percent}%"></i></span><span class="nka-progress-count">${esc(done)}/${esc(p.total)}</span></div>`;
}
function controls(s,l,nodes){
  const L=s.labels??DEFAULT_LABELS;
  const pages=l.pages>1?`<nav class="nka-pages" aria-label="${esc(L.pages)}"><button type="button" data-action="prev" ${l.page===0||s.loading?'disabled':''} aria-label="${esc(L.previous)}">${icon('left')}</button><span aria-live="polite">${l.page+1} / ${l.pages}</span><button type="button" data-action="next" ${l.page+1>=l.pages||s.loading?'disabled':''} aria-label="${esc(L.next)}">${icon('right')}</button></nav>`:'';
  const cta=s.level==='D'&&nodes.length?`<button type="button" class="nka-cta" data-action="challenge" ${!canLaunch(s,nodes.map(n=>n.id))||s.loading||s.error?'disabled':''}>${icon('play')}<span>${esc(s.challengeLabel??L.challenge)}</span></button>`:'';
  return `<div class="nka-controls">${pages}${cta}</div>`;
}
function listMarkup(s,nodes,l){
  const L=s.labels??DEFAULT_LABELS;
  return `<div class="nka-list" style="top:${l.safe.y}px;height:${l.safe.h}px" role="group" aria-label="${esc(L.nodeList)}">
    ${nodes.map(n=>`<button type="button" class="nka-list-row${stateClass(n,s)}" data-action="node" data-id="${esc(n.id)}" aria-label="${aria(n,s.selectedId===n.id,L)}"${s.selectedId===n.id?' aria-current="true"':''}${n.status==='locked'?' disabled':''}>${chip(n)}</button>`).join('')}
  </div>`;
}
function normalize(s){
  if(!s || !['A','B','C','D'].includes(s.level) || !Array.isArray(s.nodes))throw new TypeError('Invalid AtlasSnapshot');
  // Reject duplicate/malformed IDs deterministically rather than creating ambiguous click targets.
  const seen=new Set();
  const nodes=s.nodes.filter(n=>n && typeof n.id==='string' && n.id.length>0 && typeof n.label==='string' && !seen.has(n.id) && (seen.add(n.id),true));
  return {...s,nodes};
}
export function mountKnowledgeAtlas(host, initial, handlers){
  if(!host || !handlers?.activate || !handlers?.challenge)throw new TypeError('Atlas requires a host and handlers');
  let s=normalize(initial),page=0,destroyed=false,l,nodes=[],revision=0,lastSize='',tilted=null,drawSignature='';
  const uid=`nka${++sequence}`;
  host.classList.add('nka-root');
  host.setAttribute('role','region');
  host.innerHTML=background(uid)+'<div class="nka-content"></div><div class="nka-live" role="status" aria-live="polite"></div>';
  const content=host.querySelector('.nka-content'),live=host.querySelector('.nka-live');
  const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const fine=window.matchMedia?.('(hover: hover) and (pointer: fine)');
  function size(){return {w:host.clientWidth,h:host.clientHeight}}
  function updateVisibility(){host.classList.toggle('nka-paused',document.hidden)}
  function clearTilt(){if(tilted){tilted.style.removeProperty('--rx');tilted.style.removeProperty('--ry');tilted=null}}
  function preserveFocus(){
    const focused=document.activeElement;
    return focused instanceof HTMLElement&&host.contains(focused)?{action:focused.dataset.action,id:focused.dataset.id}:null;
  }
  function restoreFocus(f){
    if(!f)return;
    const next=Array.from(content.querySelectorAll('button[data-action]')).find(b=>b.dataset.action===f.action&&b.dataset.id===f.id&&!b.disabled);
    if(next)next.focus({preventScroll:true});
    else {
      const alt=Array.from(content.querySelectorAll('button[data-action]')).find(b=>!b.disabled&&b.dataset.action==='node');
      alt?.focus({preventScroll:true});
    }
  }
  // --- Camera: pan/zoom the A/B/C world. Level D is a fixed stage scene. ---
  const DRAG_THRESHOLD=6,PINCH_MIN_DISTANCE=6;
  let camera={x:0,y:0,scale:1};
  let pointers=new Map(),drag=null,pinch=null,dragConsumedClick=false;
  // A two-finger spread below level A is a navigation gesture (ascend one level),
  // matching KnowledgeOcean's pinch-out threshold. The pointer pinch still zooms;
  // firing ascend discards that zoom when the host re-renders the new level.
  let pinchOut=null;
  // Android synthesises touch events for the same pinch the pointer path already
  // handles, so ascend is latched per gesture: it may fire once, and only a
  // gesture that truly ended (every finger lifted) re-arms it.
  let ascendLatched=false, activeTouches=0;
  function gestureActive(){return pointers.size>0||activeTouches>0}
  function beginGesture(){if(!gestureActive())ascendLatched=false}
  function endGesture(){if(!gestureActive())ascendLatched=false}
  // Set on a level change so draw() marks the freshly built camera for an entry
  // animation (a fresh element has no prior transform to transition from).
  let levelEntering=false;
  function cameraEnabled(){
    return !destroyed&&s.level!=='D'&&!l?.compact&&!s.loading&&!s.error&&nodes.length>0;
  }
  function worldW(){return l?.world?.w??size().w}
  function worldH(){return l?.world?.h??size().h}
  // The opaque, screen-fixed progress pill overlays the world, so the usable
  // viewport starts at `inset`: `camera.y` is measured from that line, which makes
  // y=0 the resting position (world top just below the pill) rather than the host
  // top. Only the pannable A/B/C world reserves it; level D and the compact list
  // render at the identity camera.
  function cameraInset(){return cameraEnabled()?(l?.inset??0):0}
  function clampPan(value,viewport,extent,inset=0){
    const band=Math.max(1,viewport-inset);
    // A world that fits the band is centred inside it; a taller one may be panned
    // from its resting line (0) up until its bottom reaches the viewport.
    if(extent<=band)return (band-extent)/2;
    return clamp(value,viewport-extent-inset,0);
  }
  function clampCamera(){
    // Level D and the compact list are not pannable: they must render at the
    // identity camera. Centering their smaller world would otherwise translate
    // the fixed 600x490 stage scene down over the pager/CTA band.
    if(!cameraEnabled()){camera={x:0,y:0,scale:1};return}
    const {w,h}=size();
    camera.x=clampPan(camera.x,w,worldW()*camera.scale);
    camera.y=clampPan(camera.y,h,worldH()*camera.scale,cameraInset());
  }
  function applyCamera(){
    const el=content.querySelector('.nka-camera');
    if(el)el.style.transform=`translate(${camera.x}px, ${camera.y+cameraInset()}px) scale(${camera.scale})`;
  }
  function zoomLevel(){return s.level==='A'?0:s.level==='B'?1:2}
  // The camera lives inside the host, so gesture anchors must be host-local, not
  // viewport (client) coordinates: the host sits below the page header/tabs.
  function toLocal(clientX,clientY){
    const r=host.getBoundingClientRect();
    return {x:clientX-r.left,y:clientY-r.top};
  }
  // `camera.y` is measured from the inset line (see clampPan), so a screen anchor
  // has to be expressed in the same space before zoomAt can hold it still.
  function anchorY(screenY){return screenY-cameraInset()}
  function zoomBy(factor){
    if(!cameraEnabled())return;
    const {w,h}=size();
    camera=zoomAt(camera,factor,w/2,anchorY(h/2));
    clampCamera();applyCamera();handlers.onZoom?.(zoomLevel());
  }
  // The entry keyframe owns `transform` for its full 280ms. A gesture inside that
  // window must drop it, otherwise the inline camera transform is overridden by
  // the animation and then snaps when it ends.
  function cancelLevelEntry(){
    content.querySelector('.nka-camera.nka-level-in')?.classList.remove('nka-level-in');
  }
  function resetCamera(){
    camera={x:0,y:0,scale:1};applyCamera();
  }
  function pointerDistance(){
    const list=[...pointers.values()];
    if(list.length<2)return 0;
    return Math.hypot(list[0].x-list[1].x,list[0].y-list[1].y);
  }
  function pointerMidpoint(){
    const list=[...pointers.values()];
    if(list.length<2)return {x:0,y:0};
    return {x:(list[0].x+list[1].x)/2,y:(list[0].y+list[1].y)/2};
  }
  function onWheel(e){
    if(!cameraEnabled())return;
    e.preventDefault();
    cancelLevelEntry();
    const before=camera.scale;
    const anchor=toLocal(e.clientX,e.clientY);
    camera=zoomAt(camera,Math.pow(1.12,-e.deltaY/100),anchor.x,anchorY(anchor.y));
    clampCamera();applyCamera();
    if(Math.abs(camera.scale-before)>1e-4)handlers.onZoom?.(zoomLevel());
  }
  function onPointerDown(e){
    dragConsumedClick=false;
    if(!cameraEnabled())return;
    beginGesture();
    cancelLevelEntry();
    const p=toLocal(e.clientX,e.clientY);
    pointers.set(e.pointerId,{x:p.x,y:p.y});
    if(pointers.size===1){
      drag={id:e.pointerId,startX:p.x,startY:p.y,lastX:p.x,lastY:p.y,moved:false};
      pinch=null;
    } else if(pointers.size===2){
      drag=null;
      const mid=pointerMidpoint();
      pinch={d0:Math.max(pointerDistance(),PINCH_MIN_DISTANCE),cx:mid.x,cy:anchorY(mid.y)};
    }
  }
  function onPointerMove(e){
    const p=toLocal(e.clientX,e.clientY);
    const cur=pointers.get(e.pointerId);
    if(cur){cur.x=p.x;cur.y=p.y}
    if(drag&&drag.id===e.pointerId){
      const dx=p.x-drag.startX,dy=p.y-drag.startY;
      if(!drag.moved&&Math.hypot(dx,dy)>DRAG_THRESHOLD){drag.moved=true;dragConsumedClick=true}
      if(drag.moved){
        camera.x+=p.x-drag.lastX;camera.y+=p.y-drag.lastY;
        drag.lastX=p.x;drag.lastY=p.y;
        clampCamera();applyCamera();
      }
    } else if(pointers.size===2&&pinch){
      const d=pointerDistance();
      if(d>0&&pinch.d0>0){
        camera=zoomAt(camera,d/pinch.d0,pinch.cx,pinch.cy);
        clampCamera();applyCamera();
        pinch.d0=d;
        handlers.onZoom?.(zoomLevel());
      }
    }
    onPointer(e);
  }
  function onPointerUp(e){
    const wasDrag=drag&&drag.id===e.pointerId&&drag.moved;
    if(drag&&drag.id===e.pointerId)drag=null;
    pointers.delete(e.pointerId);
    if(pointers.size<2)pinch=null;
    if(pointers.size===0)endGesture();
    if(wasDrag)handlers.onInteract?.();
  }
  function touchDistanceFrom(touches){
    const a=touches?.[0],b=touches?.[1];
    if(!a||!b)return 0;
    return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  }
  function onTouchStart(e){
    const count=e.touches?.length??0;
    if(!destroyed)cancelLevelEntry();
    // A touchstart while a pinch is already under way is Android re-announcing
    // the same fingers, not a new gesture — only a lifted-to-planted transition
    // may re-arm ascend.
    if(count>0&&activeTouches===0)beginGesture();
    activeTouches=count;
    if(destroyed||s.loading||s.error||count!==2)return;
    pinchOut={d0:touchDistanceFrom(e.touches)};
  }
  function onTouchMove(e){
    if(!pinchOut||e.touches.length!==2)return;
    e.preventDefault();
    if(touchDistanceFrom(e.touches)/pinchOut.d0>1.4){
      pinchOut=null;
      // Below level A a pinch-out is back navigation, not a camera zoom: drop the
      // in-flight pointer pinch so the world does not keep zooming underneath. At
      // level A there is nowhere to ascend to, so leave the pointer pinch running.
      if(s.level!=='A'&&!ascendLatched){
        ascendLatched=true;
        pointers.clear();drag=null;pinch=null;
        handlers.ascend?.();
      }
    }
  }
  function onTouchEnd(e){
    activeTouches=e.touches?.length??0;
    if(activeTouches===0)pinchOut=null;
    endGesture();
  }
  function onKeyDown(){
    // A keyboard-synthesised click (Enter/Space) after a drag has no intervening
    // pointerdown to clear the suppression, so clear it here. Skipped while a
    // pointer gesture is in progress so a real drag release is not un-suppressed.
    if(!drag&&!pointers.size)dragConsumedClick=false;
  }
  function onCaptureClick(e){
    // A drag that ended just before this click must not activate the node it
    // lands on; the click target is still resolved by the browser at release.
    if(dragConsumedClick){dragConsumedClick=false;e.stopPropagation();e.preventDefault()}
  }
  function draw(force=false){
    if(destroyed)return;
    const {w,h}=size();if(w<=0||h<=0)return;
    const L=s.labels??DEFAULT_LABELS;
    l=atlasLayout(s.level,w,h,s.nodes.length,page,!!s.progress&&num(s.progress.total)>0);
    page=l.page;nodes=s.nodes.slice(l.start,l.start+l.count);
    host.setAttribute('aria-label',s.title??L.loading);
    host.setAttribute('aria-busy',String(!!s.loading));
    const compact=l.compact||w<250||h<180;
    const signature=JSON.stringify([s.key,s.level,s.title,s.subject,s.topic,!!s.loading,s.error??'',page,w,h,nodes.map(n=>[n.id,n.label,n.artwork]),s.edges??[],!!s.progress&&num(s.progress.total)>0,compact,s.labels??null]);
    // Preserve the illustrated DOM and ongoing CSS animation when just mastery/selection changes.
    if(!force&&signature===drawSignature&&!s.loading&&!s.error&&nodes.length){
      for(const b of content.querySelectorAll('button[data-action="node"]')){
        const n=nodes.find(n=>n.id===b.dataset.id);if(!n)continue;
        b.classList.toggle('is-selected',s.selectedId===n.id);
        b.classList.toggle('is-complete',n.status==='complete');
        b.classList.toggle('is-locked',n.status==='locked');
        b.disabled=n.status==='locked';
        // Assign raw text directly; no HTML entity should appear in accessible names.
        b.setAttribute('aria-label',[n.label,n.detail,n.status==='locked'?L.locked:n.status==='complete'?L.complete:null,s.selectedId===n.id?L.selected:null,Number.isFinite(n.progress)?`${L.progress} ${Math.round(clamp(n.progress,0,1)*100)}%`:null].filter(Boolean).join(' · '));
        if(b.classList.contains('nka-stage'))b.setAttribute('aria-pressed',String(s.selectedId===n.id));
        else if(s.selectedId===n.id)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
        const old=b.querySelector('.nka-chip');if(old)old.outerHTML=chip(n);
      }
      const oldProgress=content.querySelector('.nka-progress');
      if(oldProgress)oldProgress.outerHTML=progressMarkup(s);
      else if(progressMarkup(s))content.insertAdjacentHTML('afterbegin',progressMarkup(s));
      const oldControls=content.querySelector('.nka-controls'),focus=preserveFocus();
      if(oldControls)oldControls.outerHTML=controls(s,l,nodes);
      if(focus?.action!=='node')restoreFocus(focus);
      return;
    }
    const focus=preserveFocus();clearTilt();drawSignature=signature;revision++;
    const scope=uid+'-'+revision;
    let body;
    if(s.loading)body=`<div class="nka-message"><span class="nka-loading-star">✦</span><p>${esc(L.loading)}</p></div>`;
    else if(s.error)body=`<div class="nka-message"><span class="nka-loading-star">✦</span><p>${esc(s.error)}</p><button type="button" data-action="retry" class="nka-retry">${esc(L.retry)}</button></div>`;
    else if(!nodes.length)body=`<div class="nka-message"><span class="nka-loading-star">✦</span><p>${esc(L.empty)}</p></div>`;
    else if(compact)body=listMarkup(s,nodes,l);
    else if(s.level==='D')body=stageMarkup(s,l,nodes,scope);
    else body=edgeMarkup(s,l,nodes)+nodes.map((n,i)=>nodeButton(n,s,l.slots[i],scope+'-'+i)).join('');
    // The world body lives under the camera so controls (progress/pager/CTA) stay
    // screen-fixed while the pan/zoom transform only moves the node layer. The
    // compact list and messages stay outside so the list can scroll normally.
    const camBody=(compact||s.loading||s.error||!nodes.length)?body:`<div class="nka-camera">${body}</div>`;
    content.innerHTML=progressMarkup(s)+camBody+(!s.loading&&!s.error?controls(s,l,nodes):'');
    clampCamera();
    applyCamera();
    if(levelEntering){
      content.querySelector('.nka-camera')?.classList.add('nka-level-in');
      levelEntering=false;
    }
    restoreFocus(focus);
  }
  function onClick(e){
    if(e.button!==0)return;
    const button=e.target instanceof Element?e.target.closest('button[data-action]'):null;
    if(!button||!host.contains(button)||button.disabled)return;
    const action=button.dataset.action,id=button.dataset.id;
    if(action==='retry'){handlers.retry?.();return}
    if(s.loading||s.error)return;
    if(action==='node'&&id&&nodes.some(n=>n.id===id)&&canActivate(s,id)){
      // The host owns the route: activate() is the only navigation signal, while
      // onInteract/onZoom report the tap and the level it descends from. `0` is a
      // valid zoom report (level A), not a bug — Task 7 must not treat it as absent.
      handlers.activate(id);handlers.onInteract?.();handlers.onZoom?.(zoomLevel());return;
    }
    if(action==='challenge'&&canLaunch(s,nodes.map(n=>n.id))){handlers.challenge(s.selectedId);return}
    if(action==='prev'||action==='next'){
      const next=clamp(page+(action==='next'?1:-1),0,l.pages-1);
      if(next!==page){page=next;draw(true);live.textContent=(s.labels??DEFAULT_LABELS).pageAnnouncement(l.page+1,l.pages)}
    }
  }
  function onPointer(e){
    if(!e.isPrimary||reduced?.matches||!fine?.matches||e.pointerType!=='mouse')return;
    const b=e.target instanceof Element?e.target.closest('.nka-node'):null;
    if(!b||b.disabled){clearTilt();return}
    if(tilted!==b){clearTilt();tilted=b}
    const r=b.getBoundingClientRect();
    b.style.setProperty('--ry',`${clamp((e.clientX-r.left-r.width/2)/Math.max(r.width,1)*12,-6,6)}deg`);
    b.style.setProperty('--rx',`${clamp(-(e.clientY-r.top-r.height/2)/Math.max(r.height,1)*9,-4,4)}deg`);
  }
  const onResize=()=>{
    const {w,h}=size(),key=w+'x'+h;if(key===lastSize)return;lastSize=key;draw(true);
  };
  const ro=typeof ResizeObserver!=='undefined'?new ResizeObserver(onResize):null;
  ro?.observe(host);
  if(!ro)window.addEventListener('resize',onResize);
  host.addEventListener('click',onClick);
  host.addEventListener('pointermove',onPointer);
  host.addEventListener('pointerleave',clearTilt);
  host.addEventListener('pointerdown',onPointerDown);
  host.addEventListener('pointermove',onPointerMove);
  host.addEventListener('pointerup',onPointerUp);
  host.addEventListener('pointercancel',onPointerUp);
  host.addEventListener('touchstart',onTouchStart,{passive:true});
  host.addEventListener('touchmove',onTouchMove,{passive:false});
  host.addEventListener('touchend',onTouchEnd);
  host.addEventListener('touchcancel',onTouchEnd);
  host.addEventListener('wheel',onWheel,{passive:false});
  host.addEventListener('click',onCaptureClick,true);
  host.addEventListener('keydown',onKeyDown);
  document.addEventListener('visibilitychange',updateVisibility);
  updateVisibility();onResize();
  return {
    update(next){
      if(destroyed)return;
      const previous=s;s=normalize(next);
      const levelChanged=previous.level!==s.level;
      // A new level must start at the identity camera so the previous level's
      // pan/zoom never leaks into the freshly drawn world.
      if(previous.key!==s.key||levelChanged){page=0;camera={x:0,y:0,scale:1};live.textContent=s.title??''}
      if(levelChanged)levelEntering=true;
      draw();
      levelEntering=false;
      if(levelChanged)handlers.onZoom?.(zoomLevel());
    },
    zoomBy,
    resetCamera,
    destroy(){
      if(destroyed)return;destroyed=true;ro?.disconnect();if(!ro)window.removeEventListener('resize',onResize);
      host.removeEventListener('click',onClick);host.removeEventListener('pointermove',onPointer);
      host.removeEventListener('pointerleave',clearTilt);
      host.removeEventListener('pointerdown',onPointerDown);host.removeEventListener('pointermove',onPointerMove);
      host.removeEventListener('pointerup',onPointerUp);host.removeEventListener('pointercancel',onPointerUp);
      host.removeEventListener('touchstart',onTouchStart);host.removeEventListener('touchmove',onTouchMove);
      host.removeEventListener('touchend',onTouchEnd);host.removeEventListener('touchcancel',onTouchEnd);
      host.removeEventListener('wheel',onWheel);host.removeEventListener('click',onCaptureClick,true);
      host.removeEventListener('keydown',onKeyDown);
      document.removeEventListener('visibilitychange',updateVisibility);
      pointers.clear();drag=null;pinch=null;
      clearTilt();host.replaceChildren();host.classList.remove('nka-root','nka-paused');host.removeAttribute('role');host.removeAttribute('aria-label');host.removeAttribute('aria-busy');
    }
  };
}
