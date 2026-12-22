/** Pure CSS-pixel geometry. Levels A/B/C are laid out in world coordinates and
 *  panned/zoomed by the runtime camera; level D is a fixed authored stage scene. */
const finite = (v, fallback) => Number.isFinite(v) ? v : fallback;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const MIN_SCALE = 0.6;
export const MAX_SCALE = 2.2;

export function clampScale(value) {
  return clamp(finite(value, 1), MIN_SCALE, MAX_SCALE);
}

/** Zoom around a screen point: the world point under (cx, cy) stays put. */
export function zoomAt(camera, factor, cx, cy) {
  const c = camera ?? {x:0,y:0,scale:1};
  const scale = clampScale(c.scale * finite(factor, 1));
  const k = scale / (c.scale || 1);
  return {x:cx-(cx-c.x)*k, y:cy-(cy-c.y)*k, scale};
}

export function atlasLayout(level, width, height, total, requestedPage = 0, progress = false) {
  const w = Math.max(1, finite(width, 1)), h = Math.max(1, finite(height, 1));
  const n = Math.max(0, Math.floor(finite(total, 0)));
  const pad = w < 360 ? 8 : 12, top = progress ? 48 : 12;
  // Screen-fixed overlay above the pan/zoom world: the opaque progress pill sits
  // at 7px + 34px, so the camera must keep the world's top at or below it. In
  // screen pixels, independent of the camera scale (hence not part of `safe`).
  const inset = progress ? 41 : 0;
  if (level === 'D') {
    // Scene is 600:490; do not clip waterfalls or buildings. On very short screens
    // use the widest aspect that fits and an accessible list if it cannot fit labels.
    const capacity = 3;
    const pages = Math.max(1, Math.ceil(n / capacity));
    const page = clamp(Math.floor(finite(requestedPage, 0)), 0, pages - 1);
    const start = page * capacity, count = Math.min(capacity, n - start);
    const bottom = pages > 1 ? 110 : 60;
    const safe = {x:pad, y:Math.min(top,h*.24), w:Math.max(1,w-pad*2), h:Math.max(1,h-Math.min(top,h*.24)-Math.min(bottom,h*.35))};
    const sw = Math.min(safe.w, safe.h * 600 / 490);
    const sh = sw * 490 / 600;
    const world = {x:safe.x+(safe.w-sw)/2,y:safe.y+(safe.h-sh)*.44,w:sw,h:sh};
    return {level,w,h,safe,page,pages,start,count,capacity,slots:[],world,compact:sw<245,inset};
  }
  // A/B/C never paginate: every node gets a slot in world coordinates and the
  // camera pans/zooms the whole world, so a 75-topic domain stays reachable.
  const page = 0, pages = 1, start = 0, count = n, capacity = n;
  const safe = {x:pad, y:Math.min(top,h*.24), w:Math.max(1,w-pad*2), h:Math.max(1,h-Math.min(top,h*.24))};
  if (!count) return {level,w,h,safe,page,pages,start,count,capacity,slots:[],compact:false,inset};
  // Lay the world out from the camera origin (0,0) so the camera's own centering
  // of a smaller world does not double-apply the safe gutter. The compact list
  // still uses the viewport-relative `safe` rect below.
  const worldSafe={x:0,y:0,w:safe.w,h:safe.h};
  const slots = level==='A' ? subjectConstellation(worldSafe, count) : gridSlots(worldSafe, count, level);
  const bw = Math.max(safe.w, ...slots.map(s=>s.x+s.w));
  const bh = Math.max(safe.h, ...slots.map(s=>s.y+s.h));
  return {level,w,h,safe,page,pages,start,count,capacity,slots,compact:false,world:{w:bw,h:bh},inset};
}

/** Authored 8-subject constellation; falls back to the grid for other counts. */
function subjectConstellation(safe, count) {
  if (count === 8) {
    const positions=[
      [.25,0,.48,.23,false],[.75,0,.48,.23,false],
      [.5,.23,.46,.27,true],
      [.133,.30,.266,.31,false],[.867,.30,.266,.31,false],
      [.5,.50,.46,.26,true],
      [.25,.76,.48,.24,false],[.75,.76,.48,.24,false]
    ];
    return positions.map(([cx,yy,ww,hh,hero],i)=>{
      const cellW=safe.w*ww,rowH=safe.h*hh,margin=3;
      const labelH=Math.min(39,Math.max(30,rowH*.27));
      return {index:i,x:safe.x+safe.w*cx-cellW/2+3,y:safe.y+safe.h*yy+margin,
        w:cellW-6,h:rowH-2*margin,artH:Math.max(1,rowH-2*margin-labelH),labelH,depth:hero?12:i%2?4:-3,hero};
    });
  }
  return gridSlots(safe, count, 'A');
}

/** World-space grid: fixed cell size per level, so larger worlds simply pan. */
function gridSlots(safe, count, level) {
  const cellW=132;
  const minRow = level === 'A' ? 150 : 140;
  const cols = level === 'A'
    ? (safe.w >= 850 ? 4 : safe.w >= 600 ? 3 : 2)
    : clamp(Math.max(1, Math.floor(safe.w / (cellW + 6))), 1, 4);
  const rows = Math.max(1, Math.ceil(count / cols));
  const rowH = Math.max(minRow, safe.h / rows);
  const groupW = Math.min(count, cols) * (cellW + 6);
  const x0 = safe.x + (safe.w - groupW) / 2 + (cellW + 6) / 2 - 3;
  const slots = [];
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols), col = i % cols;
    const isSingle = Math.min(count, cols) === 1;
    const cell = isSingle ? Math.min(safe.w * .78, cellW * 1.38) : cellW;
    const cx = isSingle ? safe.x + safe.w / 2 : x0 + col * (cellW + 6);
    const margin = Math.min(5, rowH * .035);
    const labelH = Math.min(43, Math.max(32, rowH * .28));
    slots.push({
      index:i,x:cx-cell/2+3,y:safe.y+row*rowH+margin,w:Math.max(1,cell-6),h:Math.max(1,rowH-2*margin),
      artH:Math.max(1,rowH-2*margin-labelH),labelH,
      depth:isSingle?12:((row+col)%2===0?6:-5),hero:isSingle,
    });
  }
  return slots;
}

export function stageAnchors(count) {
  // Coordinates match the authored 600x490 stage-world SVG turf.
  if (count===1) return [{x:50,y:55,kind:'pavilion'}];
  if (count===2) return [{x:28,y:54,kind:'cottage'},{x:72,y:54,kind:'portal'}];
  if (count===3) return [{x:24,y:52,kind:'cottage'},{x:50,y:62,kind:'pavilion'},{x:76,y:52,kind:'portal'}];
  return [];
}
export function visibleEdges(edges, ids) {
  const available = new Set(ids), seen=new Set(), out=[];
  for(const e of edges??[]){
    if(!e || e.source===e.target || !available.has(e.source) || !available.has(e.target))continue;
    const k=JSON.stringify([e.source,e.target].sort());
    if(seen.has(k))continue;
    seen.add(k);out.push(e);
    if(out.length>=8)break;
  }
  return out;
}
export function canActivate(snapshot,id) {
  return !!snapshot.nodes.find(n=>n.id===id && n.status!=='locked');
}
export function canLaunch(snapshot,ids) {
  return snapshot.level==='D' && snapshot.canChallenge===true && typeof snapshot.selectedId==='string' &&
    ids.includes(snapshot.selectedId) && canActivate(snapshot,snapshot.selectedId);
}