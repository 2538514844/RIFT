// Non-destructive range edits. left and right are offsets from the old edges.
const EditModel=(()=>{
 const layers=typeof module!=='undefined'?require('./layers.js'):Layers;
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
  const next={...doc},clip=p.lane==='fx'||p.lane==='t'||source.mask?.follow===p.id?{...source,d}:layers.masks.offset({...source,d},left);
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
   if(doc.parts)next.parts=doc.parts.map(part=>T.mirrors(source,part)?{...part,d,sourceIn:clip.sourceIn}:part);
   const before=T.starts(doc).map,after=T.starts(next).map;
   for(const q of T.items(doc)){
    if(q.bind!==null&&T.locked(doc,q.lane)&&((q.embedded&&q.bind===p.id)||(q.source&&T.mirrors(source,q.source))||before.get(q.bind)!==after.get(q.bind)))
     return error('绑定的'+T.labels[q.lane]+'已锁定')
   }
   const linked=T.linkedIssue(doc,next);
   if(linked)return error(linked)
  }else if(p.embedded){
   if(p.lane==='fx'&&T.lockedMask(doc,p.id))return error('关联蒙版的轨道已锁定');
   if(doc.parts?.length>=480)return error('独立元素已满');
   const id=T.nextId(doc);
   const content=p.lane==='t'?{title:source.title,...(source.titlePose?{titlePose:source.titlePose}:{})}:{keys:clip.keys,ease:clip.ease,fx:clip.fx};
   const clear=p.lane==='t'?T.withoutTitle(source):{...source,keys:{},fx:'',ease:'smooth'};
   next.clips=doc.clips.map(c=>c===source?clear:c);
   next.parts=[...(doc.parts||[]),{id,bind:p.bind,start:left,lane:p.lane,d,...content}];
   if(doc.schema==='rift-ui/0.1')next.schema='rift-ui/0.3.1';
   if(p.lane==='fx')layers.masks.relink(next,p.id,id);
   return finish(next,{id,lane:p.lane})
  }else{
   clip.start+=left;
   next.parts=doc.parts.map(c=>c===source?clip:c)
  }
  return finish(next,ref)
 }
 function add(doc,assets,asset,lane,start){
  const a=assets[asset];
  if(!T.isMedia(lane)||!T.lanes.exists(doc,lane)||!a)return error('请重新选择素材');
  if(T.isAudio(lane)?!a.audio:a.kind==='audio')return error(T.isAudio(lane)?'素材没有声音':'请选择视频或图片');
  if(doc.lock[lane])return error(T.labels[lane]+'轨已锁定');
  if(doc.parts?.length>=480)return error('独立元素已满');
  let end=model.span(doc);
  for(const p of T.items(doc,false))if(p.lane===lane&&p.start>=start)end=Math.min(end,p.start);
  const d=Math.min(a.frames||90,end-start);
  if(!Number.isInteger(start)||start<0||d<3)return error('请在空白处预留至少 3 帧');
  const part={id:T.nextId(doc),asset,lane,start,d,bind:null};
  if(a.frames)part.sourceIn=0;
  if(T.isOverlay(lane)&&(lane!=='ov'||doc.lanes))part.pose={};
  return finish({...doc,schema:layers.mediaSchema(doc),parts:[...(doc.parts||[]),part]},part)
 }
 function splitPart(doc,ref,frame){
  const p=item(doc,ref);
  if(!p||!T.isMedia(p.lane)&&!T.isTitle(p.lane))return error('请选择文字或音视频片段');
  if(T.locked(doc,p.lane))return error(T.labels[p.lane]+'轨已锁定');
  if((doc.parts?.length||0)+(p.embedded?2:1)>480)return error('独立元素已满');
  const cut=frame-p.start;
  if(!Number.isInteger(cut)||cut<3||p.d-cut<3)return error('切点两边各需保留至少 3 帧');
  if(p.embedded){
   const next={...doc,schema:layers.version,clips:doc.clips.map(c=>c.id===p.id?T.withoutTitle(c):c)};
   const left={id:T.nextId(doc),lane:p.lane,title:p.source.title,start:0,bind:p.id,d:cut};
   if(p.source.titlePose)left.titlePose=p.source.titlePose;
   next.parts=[...(doc.parts||[]),left];
   const right={...left,id:T.nextId(next),start:cut,d:p.d-cut};
   next.parts.push(right);
   return finish(next,right)
  }
  const left={...p.source,d:cut},right={...p.source,id:T.nextId(doc),d:p.d-cut,start:p.source.start+cut};
  if(right.sourceIn!==undefined)right.sourceIn+=cut;
  return finish({...doc,parts:doc.parts.flatMap(c=>c===p.source?[left,layers.masks.offset(right,cut)]:[c])},right)
 }
 function replace(doc,id,asset,assets){
  const c=doc.clips.find(c=>c.id===id),a=assets[asset];
  if(!c||!a||a.kind==='audio'||doc.lock.v)return error('画面不可替换');
  if(a.frames&&a.frames<c.d)return error('素材短于目标片段，请先缩短片段');
  const updated={...c,asset};
  if(a.frames)updated.sourceIn=0;else delete updated.sourceIn;
  if(!a.audio)delete updated.gain;
  return finish({...doc,clips:doc.clips.map(clip=>clip===c?updated:clip)},{lane:'v',id})
 }
 function extract(doc,assets,id){
  const c=doc.clips.find(c=>c.id===id);
  if(!c||!assets[c.asset]?.audio||doc.lock.v)return error('请先选择带原声的未锁定视频');
  if(doc.parts?.length>=480)return error('独立元素已满');
  if(doc.parts?.some(p=>T.mirrors(c,p)))return error('原声已分离，可直接选择音乐片段');
  const start=T.starts(doc).map.get(id);
  for(const lane of T.lanes.list(doc,'audio')){
   if(doc.lock[lane]||T.items(doc,false).some(p=>p.lane===lane&&T.overlaps(p,{start,d:c.d})))continue;
   const part={id:T.nextId(doc),asset:c.asset,lane,bind:id,start:0,d:c.d,sourceIn:c.sourceIn,gain:c.gain??100};
   const clips=doc.clips.map(v=>v===c?{...v,gain:0}:v);
   return finish({...doc,clips,parts:[...(doc.parts||[]),part]},part)
  }
  return error('音乐轨没有足够空位，请先解锁或移动片段')
 }
 function addText(doc,lane,start,title){
  if(!T.isTitle(lane)||!T.lanes.exists(doc,lane)||typeof title!=='string'||!title.trim()||title.length>40)return error('请检查文字和轨道');
  if(T.locked(doc,lane))return error('文字轨已锁定');
  if(doc.parts?.length>=480)return error('独立元素已满');
  let end=model.span(doc);
  for(const p of T.items(doc,false))if(p.lane===lane&&p.start>=start)end=Math.min(end,p.start);
  const d=Math.min(90,end-start);
  if(!Number.isInteger(start)||start<0||d<3)return error('请在文字轨空白处预留至少 3 帧');
  const part={id:T.nextId(doc),lane,start,d,title,bind:null};
  return finish({...doc,schema:layers.version,parts:[...(doc.parts||[]),part]},part)
 }
 function snapTo(doc,frame,tolerance,ref,d=0){
  const {map,total}=T.starts(doc);
  const points=[...map.values(),total];
  for(const p of T.items(doc)){
   if(p.id===ref?.id&&p.lane===ref.lane)continue;
   if(p.lane==='m')points.push(p.start);
   if(T.isMedia(p.lane))points.push(p.start,p.start+p.d)
  }
  const grid=T.grid(doc);
  if(grid)for(const edge of [frame,frame+d]){
   const beat=Math.round(grid.start+Math.round((edge-grid.start)/grid.step)*grid.step);
   if(ref?.lane!=='a'&&beat>=grid.start&&beat<total)points.push(beat)
  }
  if(d)points.push(...points.map(t=>t-d));
  const nearest=points.reduce((a,b)=>Math.abs(a-frame)<=Math.abs(b-frame)?a:b);
  return Math.abs(nearest-frame)<tolerance?nearest:frame
 }
 // Duplicate onto a fresh track at the original time. Copy the clip settings, not the media.
 function duplicate(doc,ref,layout){
  const p=item(doc,ref);
  if(!p||!T.isMedia(p.lane)&&!T.isTitle(p.lane)&&p.lane!=='v')return error('请选择画面、音乐或文字片段');
  if(T.locked(doc,p.lane))return error('请先解锁所选轨道');
  if(doc.parts?.length>=480)return error('独立元素已满');
  const kind=p.lane==='v'?'video':T.lanes.kind(p.lane);
  const added=T.manage(doc,layout,'add',kind);
  if(added.error)return added;
  const {source}=p;
  const part={id:T.nextId(doc),lane:added.id,bind:p.lane==='v'?p.id:p.bind,
   start:p.embedded||p.lane==='v'?0:source.start,d:p.d};
  const fields=kind==='text'?['title','titlePose']:['asset','sourceIn','gain','mask','pose','box'];
  for(const key of fields)if(source[key]!==undefined)part[key]=structuredClone(source[key]);
  if(p.lane==='v'){part.pose??={};delete part.gain}
  const next={...added.doc,parts:[...(doc.parts||[]),part]};
  return finish(next,part)
 }
 return {item,trim,add,addText,splitPart,replace,extract,snapTo,duplicate}
})();
if(typeof module!=='undefined')module.exports=EditModel;
