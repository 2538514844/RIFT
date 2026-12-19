// Non-destructive range edits. left and right are offsets from the old edges.
const EditModel=(()=>{
 const T=typeof module!=='undefined'?require('./tracks.js'):Tracks;
 const model=typeof module!=='undefined'?require('./model.js'):{at,span};
 const error=message=>({error:message});
 function item(doc,ref){
  if(ref?.lane!=='v')return T.find(doc,ref);
  const c=doc.clips.find(c=>c.id===ref.id);
  if(c)return {...ref,source:c,d:c.d,start:T.starts(doc).map.get(c.id)}
 }
 function curves(c,left,d){
  const keys={};
  for(const [k,points] of Object.entries(c.keys)){
   if(!points.length)continue;
   const pts=points.filter(([t])=>t>=left&&t<left+d).map(([t,v])=>[t-left,v]);
   if(left>points[0][0]&&pts[0]?.[0]!==0)pts.unshift([0,model.at(c,k,left)]);
   if(left+d-1<points.at(-1)[0]&&pts.at(-1)?.[0]!==d-1)pts.push([d-1,model.at(c,k,left+d-1)]);
   keys[k]=pts
  }
  return keys
 }
 function finish(doc,ref){
  const issue=T.conflict(doc);
  if(issue)return error(issue);
  return {doc,item:item(doc,ref)}
 }
 function trim(doc,ref,left,right,assets){
  const p=item(doc,ref);
  if(!p||['a','m'].includes(p.lane))return error('请重新选择片段');
  if(T.locked(doc,p.lane))return error(T.labels[p.lane]+'轨已锁定');
  if(!Number.isInteger(left)||!Number.isInteger(right))return error('裁剪需要整数帧');
  if(!left&&!right)return {doc,item:p};
  const source=p.source,d=p.d+right-left,main=p.lane==='v';
  if(d<3||d>18000)return error('片段需保留 3 到 18000 帧');
  if(main&&model.span(doc)+d-p.d>18000)return error('工程最长 10 分钟');
  const next={...doc},clip={...source,d};
  if(main||T.isMedia(p.lane)){
   const asset=assets[source.asset];
   if(!asset)return error('找不到素材');
   if(asset.frames){
    clip.sourceIn=(source.sourceIn||0)+left;
    if(clip.sourceIn<0||clip.sourceIn+d>asset.frames)return error('已到素材边界')
   }
  }
  if((main||p.lane==='fx')&&source.keys){
   clip.keys=curves(source,left,d);
   if(Object.values(clip.keys).some(a=>a.length>5000))return error('关键帧过多，请先减少选点')
  }
  if(main){
   next.clips=doc.clips.map(c=>c===source?clip:c);
   const before=T.starts(doc).map,after=T.starts(next).map;
   for(const q of T.items(doc)){
    if(q.bind!==null&&T.locked(doc,q.lane)&&((q.embedded&&q.bind===p.id)||before.get(q.bind)!==after.get(q.bind)))
     return error('绑定的'+T.labels[q.lane]+'已锁定')
   }
  }else if(p.embedded){
   if(doc.parts?.length>=480)return error('独立元素已满');
   const id=T.nextId(doc);
   const content=p.lane==='t'?{title:source.title}:{keys:clip.keys,ease:clip.ease,fx:clip.fx};
   const clear=p.lane==='t'?{title:''}:{keys:{},fx:'',ease:'smooth'};
   next.clips=doc.clips.map(c=>c===source?{...c,...clear}:c);
   next.parts=[...(doc.parts||[]),{id,bind:p.bind,start:left,lane:p.lane,d,...content}];
   if(doc.schema==='rift-ui/0.1')next.schema='rift-ui/0.3.1';
   return finish(next,{id,lane:p.lane})
  }else{
   clip.start+=left;
   next.parts=doc.parts.map(c=>c===source?clip:c)
  }
  return finish(next,ref)
 }
 function add(doc,assets,asset,lane,start){
  const a=assets[asset];
  if(!T.isMedia(lane)||!a||a.kind==='audio')return error('请选择视频或图片');
  if(doc.lock[lane])return error(T.labels[lane]+'轨已锁定');
  if(doc.parts?.length>=480)return error('独立元素已满');
  let end=model.span(doc);
  for(const p of T.items(doc,false))if(p.lane===lane&&p.start>=start)end=Math.min(end,p.start);
  const d=Math.min(a.frames||90,end-start);
  if(!Number.isInteger(start)||start<0||d<3)return error('请在空白处预留至少 3 帧');
  const part={id:T.nextId(doc),asset,lane,start,d,bind:null};
  if(a.frames)part.sourceIn=0;
  return finish({...doc,schema:'rift-ui/0.5',parts:[...(doc.parts||[]),part]},part)
 }
 function splitPart(doc,ref,frame){
  const p=item(doc,ref);
  if(!p||!T.isMedia(p.lane))return error('请选择音视频片段');
  if(T.locked(doc,p.lane))return error(T.labels[p.lane]+'轨已锁定');
  if(doc.parts.length>=480)return error('独立元素已满');
  const cut=frame-p.start;
  if(!Number.isInteger(cut)||cut<3||p.d-cut<3)return error('切点两边各需保留至少 3 帧');
  const left={...p.source,d:cut},right={...p.source,id:T.nextId(doc),d:p.d-cut,start:p.source.start+cut};
  if(right.sourceIn!==undefined)right.sourceIn+=cut;
  return finish({...doc,parts:doc.parts.flatMap(c=>c===p.source?[left,right]:[c])},right)
 }
 function replace(doc,id,asset,assets){
  const c=doc.clips.find(c=>c.id===id),a=assets[asset];
  if(!c||!a||a.kind==='audio'||doc.lock.v)return error('画面不可替换');
  if(a.frames&&a.frames<c.d)return error('素材短于目标片段，请先缩短片段');
  const updated={...c,asset};
  if(a.frames)updated.sourceIn=0;else delete updated.sourceIn;
  return finish({...doc,clips:doc.clips.map(clip=>clip===c?updated:clip)},{lane:'v',id})
 }
 function snapTo(doc,frame,tolerance,ref,d=0){
  const {map,total}=T.starts(doc);
  const points=[...map.values(),total];
  for(const p of T.items(doc)){
   if(p.id===ref?.id&&p.lane===ref.lane)continue;
   if(p.lane==='m')points.push(p.start);
   if(T.isMedia(p.lane))points.push(p.start,p.start+p.d)
  }
  const audio=T.audioStart(doc);
  for(const edge of [frame,frame+d]){
   const beat=audio+Math.round((edge-audio)/15)*15;
   if(doc.practice!==false&&ref?.lane!=='a'&&beat>=audio&&beat<total)points.push(beat)
  }
  if(d)points.push(...points.map(t=>t-d));
  const nearest=points.reduce((a,b)=>Math.abs(a-frame)<=Math.abs(b-frame)?a:b);
  return Math.abs(nearest-frame)<tolerance?nearest:frame
 }
 return {item,trim,add,splitPart,replace,snapTo}
})();
if(typeof module!=='undefined')module.exports=EditModel;
