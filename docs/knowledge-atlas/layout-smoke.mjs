import assert from 'node:assert/strict';
import {atlasLayout,stageAnchors,visibleEdges,canActivate,canLaunch} from '../../frontend/apps/child/src/features/knowledge-atlas/layout.mjs';
import {ART_KEYS,artwork} from '../../frontend/apps/child/src/features/knowledge-atlas/art.mjs';
let scenarios=0;
const overlap=(a,b)=>a.x<b.x+b.w-1e-6&&b.x<a.x+a.w-1e-6&&a.y<b.y+b.h-1e-6&&b.y<a.y+a.h-1e-6;
for(const [w,h] of [[240,170],[320,530],[375,702],[500,702],[768,310],[1024,658],[1440,850]]){
 for(const level of ['A','B','C'])for(const n of [0,1,2,3,5,8,12,45,321])for(const progress of [false,true]){
  const first=atlasLayout(level,w,h,n,0,progress);let seen=0;
  for(let p=0;p<first.pages;p++){
   const l=atlasLayout(level,w,h,n,p,progress);
   assert.equal(l.start,seen);seen+=l.count;
   assert.ok(l.count<=l.capacity);assert.ok(l.pages>=1);
   const rs=level==='C'?[l.world]:l.slots;
   for(const r of rs){
     assert.ok(r.x>=-1e-6&&r.y>=-1e-6&&r.x+r.w<=w+1e-6&&r.y+r.h<=h+1e-6,`bounds ${level} ${w} ${h}`);
   }
   if(level!=='C')for(let i=0;i<rs.length;i++)for(let j=i+1;j<rs.length;j++)assert.ok(!overlap(rs[i],rs[j]),`hit-box overlap ${level} ${w} ${h}`);
   if(level==='C')assert.equal(stageAnchors(l.count).length,l.count);
   scenarios++;
  }
  assert.equal(seen,n);
 }
}
assert.deepEqual(visibleEdges([{source:'a',target:'b'},{source:'b',target:'a'},{source:'a',target:'x'},{source:'a',target:'a'}],['a','b']),[{source:'a',target:'b'}]);
const s={level:'C',nodes:[{id:'a',status:'available'},{id:'b',status:'locked'}],selectedId:'b',canChallenge:true};
assert.equal(canActivate(s,'b'),false);assert.equal(canLaunch(s,['a','b']),false);
assert.equal(canLaunch({...s,selectedId:'a'},['a','b']),true);
assert.equal(canLaunch({...s,selectedId:'a'},['b']),false);
assert.equal(canLaunch({...s,selectedId:'a',canChallenge:false},['a']),false);
assert.ok(ART_KEYS.includes('subject-math')&&ART_KEYS.includes('prop-ratio')&&ART_KEYS.includes('stage-world'));
assert.ok(!artwork('subject-math','first').includes('__P__'));
assert.ok(artwork('subject-math','first')!==artwork('subject-math','second'));
console.log(`PASS: ${scenarios} paginated layout cases + stage counts, edge filters, challenge gates, SVG scope`);
