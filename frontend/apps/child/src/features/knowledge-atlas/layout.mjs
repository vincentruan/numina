/** Pure CSS-pixel geometry. No graph-world coordinates, no camera or renderer. */
const finite = (v, fallback) => Number.isFinite(v) ? v : fallback;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export function atlasLayout(level, width, height, total, requestedPage = 0, progress = false) {
  const w = Math.max(1, finite(width, 1)), h = Math.max(1, finite(height, 1));
  const n = Math.max(0, Math.floor(finite(total, 0)));
  const pad = w < 360 ? 8 : 12, top = progress ? 48 : 12;
  const cols = w >= 850 ? 4 : w >= 600 ? 3 : 2;
  // Reserve pagination space when calculating capacity, preventing a layout/pagination oscillation.
  const minRow = w < 350 ? 115 : 128;
  const rows = clamp(Math.floor((h - top - 52) / minRow), 1, level === 'A' ? 4 : 3);
  const capacity = level === 'C' ? 3 : Math.max(1, Math.min(level === 'A' ? 8 : (cols === 2 ? 5 : 8), cols * rows));
  const pages = Math.max(1, Math.ceil(n / capacity));
  const page = clamp(Math.floor(finite(requestedPage, 0)), 0, pages - 1);
  const start = page * capacity, count = Math.min(capacity, n - start);
  // Reserve room for the real control heights: pager 44px buttons + 2px padding +
  // 1px border = 50, the CTA 46, a 4px gap and the 8px bottom inset.
  const bottom = level === 'C' ? (pages > 1 ? 110 : 60) : (pages > 1 ? 60 : 12);
  const safe = {x:pad, y:Math.min(top,h*.24), w:Math.max(1,w-pad*2), h:Math.max(1,h-Math.min(top,h*.24)-Math.min(bottom,h*.35))};
  if (level === 'C') {
    // Scene is 600:490; do not clip waterfalls or buildings. On very short screens
    // use the widest aspect that fits and an accessible list if it cannot fit labels.
    const sw = Math.min(safe.w, safe.h * 600 / 490);
    const sh = sw * 490 / 600;
    const world = {x:safe.x+(safe.w-sw)/2,y:safe.y+(safe.h-sh)*.44,w:sw,h:sh};
    return {level,w,h,safe,page,pages,start,count,capacity,slots:[],world,compact:sw<245};
  }
  const slots = [];
  if (!count) return {level,w,h,safe,page,pages,start,count,capacity,slots,compact:false};
  // On wider portrait screens the eight-subject atlas uses a true authored constellation.
  // Its center lane can overlap in Y with the side lanes, never in hit-box X.
  if(level==='A' && count===8 && w>=440 && w<600 && safe.h>=590){
    const positions=[
      [.25,0,.48,.23,false],[.75,0,.48,.23,false],
      [.5,.23,.46,.27,true],
      [.133,.30,.266,.31,false],[.867,.30,.266,.31,false],
      [.5,.50,.46,.26,true],
      [.25,.76,.48,.24,false],[.75,.76,.48,.24,false]
    ];
    positions.forEach(([cx,yy,ww,hh,hero],i)=>{
      const cellW=safe.w*ww,rowH=safe.h*hh,margin=3;
      const labelH=Math.min(39,Math.max(30,rowH*.27));
      slots.push({index:i,x:safe.x+safe.w*cx-cellW/2+3,y:safe.y+safe.h*yy+margin,
        w:cellW-6,h:rowH-2*margin,artH:Math.max(1,rowH-2*margin-labelH),labelH,depth:hero?12:i%2?4:-3,hero});
    });
    return {level,w,h,safe,page,pages,start,count,capacity,slots,compact:false};
  }
  let pattern = [];
  if (cols === 2 && count === 5 && rows >= 3) pattern = [2,1,2];
  else if (cols === 2 && count === 3 && rows >= 2) pattern = [2,1];
  else {
    for (let left = count; left > 0; left -= cols) pattern.push(Math.min(cols,left));
  }
  const rowH = safe.h / pattern.length;
  let k = 0;
  pattern.forEach((num, row) => {
    const cw = safe.w / cols, groupW = num * cw;
    const x0 = safe.x+(safe.w-groupW)/2;
    for (let col=0;col<num;col++) {
      const centered = num===1;
      const cellW = centered ? Math.min(safe.w*.78, cw*1.38) : cw;
      const cx = centered ? safe.x+safe.w/2 : x0+cw*(col+.5);
      // Labels use 44px click targets; the art and label are in the same button.
      // Stagger only inside a cell; neighboring hit boxes never overlap.
      const margin = Math.min(5,rowH*.035);
      const y = safe.y+row*rowH+margin;
      const labelH = Math.min(43, Math.max(32,rowH*.28));
      const artH = Math.max(1,rowH-2*margin-labelH);
      const depth = centered ? 12 : ((row+col)%2===0 ? 6 : -5);
      slots.push({index:k++,x:cx-cellW/2+3,y,w:Math.max(1,cellW-6),h:Math.max(1,rowH-2*margin),artH,labelH,depth,hero:centered});
    }
  });
  return {level,w,h,safe,page,pages,start,count,capacity,slots,compact:rowH<83};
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
  return snapshot.level==='C' && snapshot.canChallenge===true && typeof snapshot.selectedId==='string' &&
    ids.includes(snapshot.selectedId) && canActivate(snapshot,snapshot.selectedId);
}
