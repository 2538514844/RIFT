// A tap is anchored to project time. Its envelope is a normal RIFT curve in
// local frames, independent of the source time map, cuts and camera keys.
const Rhythm=(()=>{
 const curves=typeof module==='undefined'?Curves:require('./curves.js');
 const layers=typeof module==='undefined'?Layers:require('./layers.js');
 const maxFrames=300,maxHits=5000;
 const names={shake:'画面振动',black:'画面变黑'};
 const defaults={
  shake:{frequency:17,points:[[0,85,{mode:'out'}],[4,47,{mode:'smooth'}],[11,0]]},
  black:{points:[[0,0,{mode:'smooth'}],[5,100,{mode:'smooth'}],[13,0]]}
 };
 const duration=hit=>hit.points.at(-1)[0];
 const id=hit=>hit.kind+'-'+hit.at;
 const list=doc=>doc.rhythm?.hits||[];
 const only=(obj,fields)=>!!obj&&typeof obj==='object'&&!Array.isArray(obj)&&Object.keys(obj).every(k=>fields.includes(k));
 function validCurve(a){
  return Array.isArray(a)&&a.length>=2&&a.length<=maxFrames+1&&a.every((p,i)=>
   Array.isArray(p)&&Number.isInteger(p[0])&&p[0]<=maxFrames&&(i?p[0]>a[i-1][0]:p[0]===0)&&
   Number.isFinite(p[1])&&p[1]>=0&&p[1]<=100&&curves.valid(p,100))
 }
 function validPreset(kind,p,hit=false){
  if(typeof kind!=='string'||!Object.hasOwn(names,kind))return false;
  const keys=hit?['at','kind','points']:['points'];
  if(kind==='shake')keys.push('frequency');
  return only(p,keys)&&validCurve(p.points)&&(kind!=='shake'||
   Number.isFinite(p.frequency)&&p.frequency>=.1&&p.frequency<=30)
 }
 const validHit=(hit,total)=>validPreset(hit?.kind,hit,true)&&Number.isInteger(hit.at)&&hit.at>=0&&hit.at<total;
 function valid(doc,total){
  if(doc.rhythm===undefined)return true;
  const r=doc.rhythm;
  if(doc.schema!==layers.version||!only(r,['v','hits'])||r.v!==1||
     !Array.isArray(r.hits)||!r.hits.length||r.hits.length>maxHits)return false;
  const seen=new Set();
  for(const [i,hit] of r.hits.entries()){
   if(!validHit(hit,total)||i&&r.hits[i-1].at>hit.at||seen.has(id(hit)))return false;
   seen.add(id(hit))
  }
  return true
 }
 // Copy only the edited hit. Previous arrays and curves belong to history.
 function edit(doc,total,old,hit){
  if(doc.lock.rhythm||doc.hide.rhythm)throw Error('请先显示并解锁音乐卡点轨');
  const hits=list(doc).slice();
  if(old){
   const i=hits.indexOf(old);
   if(i<0)throw Error('请重新选择拍点');
   hits.splice(i,1)
  }
  if(hit){
   if(!validHit(hit,total))throw Error('请检查拍点位置、曲线范围和振动频率');
   if(hits.length>=maxHits)throw Error('音乐卡点已达 5000 个');
   if(hits.some(h=>h.at===hit.at&&h.kind===hit.kind))throw Error('这一帧已有'+names[hit.kind]);
   const i=hits.findIndex(h=>h.at>hit.at);
   hits.splice(i<0?hits.length:i,0,hit)
  }
  const next={...doc,schema:layers.version};
  if(hits.length)next.rhythm={v:1,hits};
  else delete next.rhythm;
  return next
 }
 function preset(hit){
  const {kind,at,...settings}=hit;
  return structuredClone(settings)
 }
 function create(kind,at,settings=defaults[kind],total=Infinity){
  if(!validPreset(kind,settings))throw Error('音乐预设无效');
  const hit={kind,at,...structuredClone(settings)},remaining=total-1-at;
  if(remaining>=duration(hit))return hit;
  if(remaining>=hit.points.length-1)return resize(hit,remaining);
  if(hit.points[0][1]===0)throw Error('片尾空间不足，请向前移动播放头再打点');
  return hit
 }
 function resize(hit,d){
  if(!Number.isInteger(d)||d<hit.points.length-1||d>maxFrames)
   throw Error('时长须为 '+(hit.points.length-1)+' 到 '+maxFrames+' 帧的整数');
  let last=-1;
  const points=hit.points.map(([t,...rest],i)=>{
   const limit=d-(hit.points.length-1-i);
   last=Math.min(limit,Math.max(last+1,Math.round(t*d/duration(hit))));
   return [last,...rest]
  });
  return {...hit,points}
 }
 function key(hit,t,v){
  if(!Number.isInteger(t)||t<0||t>duration(hit))throw Error('请先定位到这次效果内');
  const a=hit.points.slice(),i=a.findIndex(p=>p[0]>=t);
  if(v===undefined){
   if(a[i][0]!==t||!i||i===a.length-1)throw Error('请保留首尾关键帧');
   a.splice(i,1)
  }else if(a[i][0]===t)a[i]=[t,v,...a[i].slice(2)];
  else a.splice(i,0,[t,v,{mode:'smooth'}]);
  if(!validCurve(a))throw Error('强度须在 0 到 100% 之间');
  return {...hit,points:a}
 }
 const amount=(hit,t)=>t<0||t>duration(hit)?0:curves.sample(hit.points,t,'linear',0,0,100);
 function sample(doc,frame){
  if(!doc.rhythm||doc.hide.rhythm)return;
  // Seek directly to the recent hits. Dense taps share a single transform
  // and a single fade, so neither gain nor render cost grows with a song.
  const a=doc.rhythm.hits;
  let l=0,r=a.length;
  while(l<r){
   const m=(l+r)>>1;
   if(a[m].at<=frame)l=m+1;else r=m
  }
  let black=0,shake=0,time,frequency;
  for(let i=l-1;i>=0&&frame-a[i].at<=maxFrames;i--){
   const hit=a[i],t=frame-hit.at,v=amount(hit,t);
   if(hit.kind==='black')black=Math.max(black,v);
   else if(v>shake){shake=v;time=t;frequency=hit.frequency}
  }
  if(black||shake)return {black,shake,time,frequency}
 }
 return {names,defaults,maxFrames,list,valid,validPreset,id,duration,preset,create,edit,key,resize,amount,sample}
})();
if(typeof module!=='undefined')module.exports=Rhythm;
