// Rebuild the static art library and the self-contained preview. Node only; no npm install.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=path.dirname(fileURLToPath(import.meta.url));
const feature=path.resolve(here,'../../frontend/apps/child/src/features/knowledge-atlas');
const read=p=>fs.readFileSync(p,'utf8');
const source=path.join(here,'svg-source');
const art={};
for(const name of fs.readdirSync(source).filter(n=>n.endsWith('.svg')).sort()){
  art[name.slice(0,-4)]=read(path.join(source,name)).trim().replace(/>\s+</g,'><');
}
const code=`// Original vector illustrations; generated from docs/knowledge-atlas/svg-source.
const ART = ${JSON.stringify(art)};
export const ART_KEYS = Object.freeze(Object.keys(ART));
export function artwork(key, scope) {
  const id = String(scope).replace(/[^a-zA-Z0-9_-]/g,'_');
  const raw = Object.prototype.hasOwnProperty.call(ART,key) ? ART[key] : ART['topic-generic'];
  return raw.replaceAll('__P__', 'ka_'+id+'_');
}
`;
fs.writeFileSync(path.join(feature,'art.mjs'),code);
function strip(s){return s.replace(/^import .*?;\s*$/gm,'').replace(/^export (?=(const|function)\b)/gm,'')}
const parts=[
 `const {artwork, ART_KEYS}=(()=>{${strip(read(path.join(feature,'art.mjs')))}\nreturn {artwork,ART_KEYS};})();`,
 `const {ARTWORK_PATTERNS, artworkKeyFromLabel}=(()=>{${strip(read(path.join(feature,'artworkPatterns.mjs')))}\nreturn {ARTWORK_PATTERNS,artworkKeyFromLabel};})();`,
 `const {atlasLayout,stageAnchors,visibleEdges,canActivate,canLaunch}=(()=>{${strip(read(path.join(feature,'layout.mjs')))}\nreturn {atlasLayout,stageAnchors,visibleEdges,canActivate,canLaunch};})();`,
 `const mountKnowledgeAtlas=(()=>{${strip(read(path.join(feature,'runtime.mjs')))}\nreturn mountKnowledgeAtlas;})();`,
 read(path.join(here,'demo-fixtures.mjs')),
];
const css=read(path.join(here,'demo-shell.css'))+read(path.join(feature,'atlas.css'));
const html=read(path.join(here,'demo-shell.html')).replace('__NKA_CSS__',()=>css).replace('__NKA_JS__',()=>parts.join('\n').replace(/<\/script/gi,'<\\/script'));
fs.writeFileSync(path.join(here,'knowledge-atlas-demo.html'),html);
console.log(`Built ${Object.keys(art).length} SVG illustrations and knowledge-atlas-demo.html`);
