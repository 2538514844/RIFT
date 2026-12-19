// Timeline positions are either project frames (bind=null) or offsets from a stable picture ID.
const TrackModel=(()=>{
 const layers=typeof module!=='undefined'?require('./layers.js'):Layers;
 const labels={v:'画面',t:'文字',fx:'运镜',ov:'叠画',a:'练习音乐',a1:'音乐 1',a2:'音乐 2',m:'标记'};
 const isAudio=lane=>lane==='a1'||lane==='a2';
 const isMedia=lane=>lane==='ov'||isAudio(lane);
 const locked=(doc,lane)=>doc.lock[lane==='m'?'a':lane];
 function starts(doc) {
  let time=0;
  const map=new Map();
  for(const c of doc.clips){map.set(c.id,time);time+=c.d}
  return {map,total:time};
 }
 const absolute=(map,p)=>p.bind===null?p.start:map.get(p.bind)+p.start;
 function grid(doc){
  if(doc.tempo)return {step:1800/doc.tempo.bpm,start:doc.tempo.start,bpm:doc.tempo.bpm};
  if(doc.practice!==false)return {step:15,start:audioStart(doc),bpm:120}
 }
 function audioStart(doc) {
  if(!doc.music)return 0;
  return absolute(starts(doc).map,doc.music);
 }
 // Legacy full-length effects stay on the picture until first detached or moved.
 function items(doc,includeMarks=true) {
  const {map,total}=starts(doc), result=[];
  for(const c of doc.clips){
   const base={id:c.id,start:map.get(c.id),bind:c.id,d:c.d,source:c,embedded:true};
   if(c.title)result.push({...base,lane:'t'});
   if(c.fx || Object.keys(c.keys).length)result.push({...base,lane:'fx'});
  }
  for(const p of doc.parts||[])result.push({lane:p.lane,id:p.id,d:p.d,bind:p.bind,source:p,start:absolute(map,p)});
  const music=doc.music||{bind:null,start:0};
  if(doc.practice!==false)result.push({lane:'a',id:0,d:total,bind:music.bind,start:absolute(map,music)});
  if(includeMarks)doc.marks.forEach((mark,id)=>{
   const pos=typeof mark==='number'?{start:mark,bind:null}:mark;
   result.push({lane:'m',id,d:1,bind:pos.bind,start:absolute(map,pos)});
  });
  return result;
 }
 const find=(doc,ref)=>ref && items(doc).find(p=>p.id===ref.id && p.lane===ref.lane);
 const overlaps=(a,b)=>a.start<b.start+b.d && b.start<a.start+a.d;
 function active(doc,lane,f) {
  return items(doc,lane==='m').find(p=>p.lane===lane && f>=p.start && f<p.start+p.d);
 }
 function conflict(doc) {
  const {map,total}=starts(doc), end={};
  for(const p of items(doc).sort((a,b)=>a.start-b.start)){
   if(p.bind!==null && !map.has(p.bind))return '找不到绑定的画面';
   if(!Number.isSafeInteger(p.start) || (p.lane==='a'?Math.abs(p.start)>=total:p.start<0 || p.start+p.d>total))
    return labels[p.lane]+'超出时间轴，请调整位置';
   if(end[p.lane]>p.start)return labels[p.lane]+'会与同轨元素重叠';
   end[p.lane]=p.start+p.d;
  }
  return layers.conflict(doc,map)
 }
 function validate(doc,ids,validCurves,validMedia) {
  const position=p=>p && typeof p==='object' && !Array.isArray(p) && Number.isSafeInteger(p.start)
   && (p.bind===null || ids.has(p.bind));
  if(doc.music!==undefined && !position(doc.music))return false;
  const keys=new Set();
  for(const m of doc.marks){
   if(Number.isInteger(m))continue;
   if(!position(m))return false;
   if(m.uid!==undefined){
    if(!Number.isSafeInteger(m.uid)||m.uid>1e9||m.uid<=0||keys.has(m.uid)||doc.schema!=='rift-ui/0.5')return false;
    keys.add(m.uid)
   }
  }
  if(doc.schema==='rift-ui/0.1' && (doc.parts || doc.music || doc.marks.some(m=>typeof m!=='number')))return false;
  if(doc.parts!==undefined && (!Array.isArray(doc.parts)||doc.parts.length>480))return false;
  const seen=new Set(ids);
  for(const p of doc.parts||[]){
   if(!position(p)||!Number.isSafeInteger(p.id)||p.id<=0||p.id>1e9||seen.has(p.id)||
     !Number.isInteger(p.d)||p.d<3||p.d>18000)return false;
   if(isMedia(p.lane)){if(doc.schema!=='rift-ui/0.5'||!validMedia(p))return false}
   else if(p.lane==='t'){if(typeof p.title!=='string'||!p.title)return false}
   else if(p.lane!=='fx' || typeof p.fx!=='string'||!validCurves(p))return false;
   seen.add(p.id);
  }
  return !conflict(doc);
 }
 function nextId(doc) {
  const used=new Set([...doc.clips,...(doc.parts||[])].map(c=>c.id));
  let id=30;
  while(used.has(id))id++;
  return id;
 }
 function clear(doc,p) {
  if(p.embedded){
   doc.clips=doc.clips.map(c=>c.id!==p.id?c:p.lane==='t'?{...c,title:''}:{...c,keys:{},fx:'',ease:'smooth'});
  }else doc.parts=doc.parts.filter(part=>part.id!==p.id);
 }
 function place(doc,ref,start,bind=null) {
  const p=find(doc,ref);
  if(!p)return {error:'请重新选择元素'};
  if(locked(doc,p.lane))return {error:labels[p.lane]+'轨已锁定'};
  if(!Number.isSafeInteger(start))return {error:'请选择整数帧'};
  const {map}=starts(doc);
  if(bind!==null && !map.has(bind))return {error:'找不到绑定的画面'};
  if(p.start===start && p.bind===bind)return {doc,item:p};
  if(p.lane==='m'&&doc.flashes?.some(e=>e.markId===doc.marks[p.id]?.uid)&&(doc.lock.v||doc.lock.fx))return {error:'关联闪色的轨道已锁定'};
  const pos={bind,start:bind===null?start:start-map.get(bind)};
  const next={...doc,schema:doc.schema==='rift-ui/0.1'?'rift-ui/0.3.1':doc.schema};
  let id=p.id;
  if(p.lane==='a')next.music=pos;
  else if(p.lane==='m'){
   next.marks=doc.marks.slice();
   const uid=doc.marks[id]?.uid;
   next.marks[id]=uid?{...pos,uid}:bind===null?start:pos;
  }else if(isMedia(p.lane)){
   next.parts=doc.parts.map(part=>part===p.source?{...part,...pos}:part)
  }else{
   if(p.embedded && doc.parts?.length>=480)return {error:'已达到独立元素上限'};
   if(p.embedded)id=nextId(doc);
   clear(next,p);
   const {fx,keys,ease,title}=p.source;
   const content=p.lane==='t'?{title}:{fx,keys,ease};
   next.parts=[...(next.parts||[]),{id,lane:p.lane,d:p.d,...pos,...content}];
  }
  const error=conflict(next);
  return error?{error}:{doc:next,item:find(next,{id,lane:p.lane})};
 }
 function reorder(doc,id,targetId) {
  const clips=doc.clips.slice();
  const from=clips.findIndex(c=>c.id===id),to=clips.findIndex(c=>c.id===targetId);
  if(doc.lock.v || from<0 || to<0)return {error:'无法移动画面，请检查画面轨锁定状态'};
  clips.splice(to,0,...clips.splice(from,1));
  const next={...doc,clips},before=starts(doc).map,after=starts(next).map;
  for(const p of items(doc))if(p.bind!==null && locked(doc,p.lane) && before.get(p.bind)!==after.get(p.bind))
   return {error:'绑定的'+labels[p.lane]+'已锁定'};
  const error=conflict(next);
  return error?{error}:{doc:next,start:after.get(id)};
 }
 function removeVideo(doc,id) {
  if(doc.clips.length<=1 || doc.lock.v || !doc.clips.some(c=>c.id===id))return {error:'无法删除画面'};
  const next={...doc,clips:doc.clips.filter(c=>c.id!==id)};
  const {map,total}=starts(next), before=starts(doc).map;
  for(const p of items(doc))if(locked(doc,p.lane) && p.bind!==null &&
    map.get(p.bind)!==before.get(p.bind))return {error:'绑定的'+labels[p.lane]+'已锁定'};
  if(doc.parts)next.parts=doc.parts.filter(p=>p.bind!==id);
  if(doc.music?.bind===id)next.music={start:audioStart(doc),bind:null};
  next.marks=doc.marks.filter(m=>typeof m==='number'?m<total:m.bind!==id&&(m.bind!==null||m.start<total));
  if(doc.flashes){
   next.flashes=doc.flashes.filter(e=>e.clipId!==id&&next.marks.some(m=>m.uid===e.markId));
   if(doc.lock.fx&&next.flashes.length!==doc.flashes.length)return {error:'关联闪色的运镜轨已锁定'}
  }
  const error=conflict(next);
  return error?{error}:{doc:next};
 }
 function splitLinks(doc,left,right,cut) {
  for(const p of [...(doc.parts||[]),doc.music,...doc.marks]){
   if(p?.bind===left && p.start>=cut){p.bind=right;p.start-=cut}
  }
 }
 return {isMedia,isAudio,grid,locked,items,active,find,starts,overlaps,conflict,validate,nextId,place,reorder,removeVideo,splitLinks,audioStart,labels};
})();
if(typeof module!=='undefined')module.exports=TrackModel;
