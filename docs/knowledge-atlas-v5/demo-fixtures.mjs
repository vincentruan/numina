// DEMONSTRATION FIXTURES ONLY: never import this module into Numina production.
const subjects = [
  ['chinese','语文','Lv.5'],['english','英语','Lv.4'],['math','数学','Lv.4'],['ethics','道法','Lv.5'],
  ['sports','体育','Lv.2'],['art','美术','Lv.3'],['social','社会','Lv.4'],['science','科技','Lv.5']
].map(([id,label,detail],i)=>({id,label,detail,artwork:`subject-${id}`,progress:[.8,.66,.74,.83,.32,.56,.71,.86][i],status:'available'}));
const math = [
  ['integer','整数'],['decimal','小数'],['fraction','分数'],['percent','百分数'],['ratio','比与比例'],
  ['geometry','几何与代数'],['measurement','测量'],['probability','概率'],['arithmetic','乘除法','integer'],
  ['place-value','数的表示与位值','integer'],['transformation','变换','geometry'],['thinking','数学思维','generic']
];
const others = {
  chinese:[['reading','阅读理解'],['poetry','古诗积累','reading'],['writing','写作表达','reading']],
  english:[['language','英语词汇'],['grammar','语法','language'],['speaking','口语','language']],
  ethics:[['rules','规则与责任','generic'],['community','集体生活','map'],['care','关心他人','generic']],
  sports:[['movement','运动技能','generic'],['team','团队合作','generic'],['health','健康常识','generic']],
  art:[['color','色彩与造型','generic'],['drawing','绘画表达','generic'],['music','音乐节奏']],
  social:[['map','地图与地理'],['history','历史文化','reading'],['community','社会生活','map']],
  science:[['experiment','科学实验'],['space','宇宙探索','generic'],['nature','自然与生命','generic']]
};
const topics = subject => (subject==='math'?math:others[subject]??[]).map(([id,label,key])=>({
  id,label,...(key||['integer','decimal','fraction','percent','ratio','geometry','measurement','probability','reading','language','experiment','music','map'].includes(id)?{artwork:`topic-${key??id}`}:{artwork:`subject-${subject}`}),
  status:'available'
}));
const memory=new Map();
const stageKey=(subject,topic)=>`${subject}:${topic}`;
function stageData(subject,topic){
  const key=stageKey(subject,topic);
  if(!memory.has(key)){
    const single=topic==='ratio';
    memory.set(key,{selected:single?'stage-0':'stage-1',done:single?0:1,
      nodes:single?[{id:'stage-0',label:'难度 0',status:'available'}]:[
        {id:'stage-0',label:'基础',status:'complete'},{id:'stage-1',label:'进阶',status:'available'},{id:'stage-2',label:'挑战',status:'locked'}
      ]});
  }
  return memory.get(key);
}
function currentRoute(){
  const [level,subject,topic]=location.hash.slice(1).split('/');
  if(level==='C'&&subjects.some(s=>s.id===subject)&&topics(subject).some(t=>t.id===topic))return{level,subject,topic};
  if(level==='B'&&subjects.some(s=>s.id===subject))return{level,subject};
  return{level:'A'};
}
function snapshot(){
  const r=currentRoute();
  if(r.level==='A')return{key:'A',level:'A',title:'我的知识宇宙',nodes:subjects,selectedId:'math'};
  const subject=subjects.find(s=>s.id===r.subject);
  if(r.level==='B'){
    const list=topics(r.subject);
    // The following graph and counts are local demo fixtures, not inferred real relations.
    const edges=r.subject==='math'?[{source:'integer',target:'decimal'},{source:'decimal',target:'fraction'},{source:'fraction',target:'percent'},{source:'fraction',target:'ratio'}]:[];
    return{key:`B:${r.subject}`,level:'B',title:subject.label,subject:r.subject,nodes:list,edges,
      progress:{done:r.subject==='math'?183:8,total:r.subject==='math'?321:15}};
  }
  const t=topics(r.subject).find(x=>x.id===r.topic),data=stageData(r.subject,r.topic);
  return{key:`C:${r.subject}:${r.topic}`,level:'C',title:t.label,subject:r.subject,
    topic:t.artwork?.startsWith('topic-')?t.artwork.slice(6):undefined,
    nodes:data.nodes,selectedId:data.selected,progress:{done:data.done,total:data.nodes.length},
    canChallenge:data.nodes.some(n=>n.id===data.selected&&n.status!=='locked')};
}
const host=document.getElementById('atlas');
const title=document.getElementById('page-title');
const back=document.getElementById('back');
const dialog=document.getElementById('challenge-dialog');
let atlas=mountKnowledgeAtlas(host,snapshot(),{
  activate(id){
    const r=currentRoute();
    if(r.level==='A')location.hash=`B/${id}`;
    else if(r.level==='B')location.hash=`C/${r.subject}/${id}`;
    else{stageData(r.subject,r.topic).selected=id;refresh()}
  },
  challenge(id){
    const r=currentRoute();if(r.level!=='C')return;
    dialog.dataset.stage=id;document.getElementById('challenge-title').textContent=`${snapshot().title} · 演示挑战`;
    dialog.showModal();
  },
  retry:refresh
});
function refresh(){
  const s=snapshot();title.textContent=s.title;back.disabled=s.level==='A';atlas.update(s);
}
function goBack(){
  const r=currentRoute();
  if(r.level==='C')location.hash=`B/${r.subject}`;
  else if(r.level==='B')location.hash='A';
}
back.addEventListener('click',goBack);
window.addEventListener('hashchange',refresh);
document.getElementById('complete-demo').addEventListener('click',()=>{
  const r=currentRoute();if(r.level==='C'){
    const data=stageData(r.subject,r.topic);const index=data.nodes.findIndex(n=>n.id===dialog.dataset.stage);
    if(index>=0&&data.nodes[index].status!=='locked'){
      data.nodes[index].status='complete';data.done=data.nodes.filter(n=>n.status==='complete').length;
      if(index+1<data.nodes.length&&data.nodes[index+1].status==='locked')data.nodes[index+1].status='available';
    }
  }
  dialog.close();refresh();
});
document.getElementById('close-demo').addEventListener('click',()=>dialog.close());
refresh();
