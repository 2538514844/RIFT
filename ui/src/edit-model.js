// Non-destructive range edits. left and right are offsets from the old edges.
const EditModel=(()=>{
 const layers=typeof module!=='undefined'?require('./layers.js'):Layers;
 const time=typeof module!=='undefined'?require('./time-map.js'):TimeMap;
 const T=typeof module!=='undefined'?require('./tracks.js'):Tracks;
 const model=typeof module!=='undefined'?require('./model.js'):{at,span,sliceKeys,extendedKeys};
 const error=message=>({error:message});
 function item(doc,ref){
  if(ref?.lane!=='v')return T.find(doc,ref);
  const c=doc.clips.find(c=>c.id===ref.id);
  if(c)return {...ref,source:c,d:c.d,start:T.starts(doc).map.get(c.id)}
 }
 function finish(doc,ref){
  const issue=T.conflict(doc);
  if(issue)return error(issue);
  return {doc,item:item(doc,ref)}
 }
 function trim(doc,ref,left,right,assets,override){
  const p=item(doc,ref);
  if(!p||['a','m'].includes(p.lane))return error('请重新选择片段');
  if(T.locked(doc,p.lane))return error(T.labels[p.lane]+'轨已锁定');
  if(!Number.isInteger(left)||!Number.isInteger(right))return error('裁剪需要整数帧');
  if(!left&&!right&&override===undefined)return {doc,item:p};
  const source=p.source,d=p.d+right-left,main=p.lane==='v';
  if(d<(time.frozen(source)?1:3)||d>18000)return error('普通片段至少 3 帧，定格至少 1 帧，最多 18000 帧');
  if(main&&model.span(doc)+d-p.d>18000)return error('工程最长 10 分钟');
  const next={...doc},clip=layers.scene.shift(p.lane==='fx'||T.isTitle(p.lane)?{...source,d}:layers.masks.offset({...source,d},left,source.mask?.follow===p.id),left);
  if((main||T.isMedia(p.lane))&&!source.adjustment){
   const asset=assets[source.asset];
   if(!asset)return error('找不到素材');
   if(override!==undefined){
    if(override)clip.time=structuredClone(override);else delete clip.time;
    next.schema=layers.version
   }else if(source.time)clip.time=time.trim(source,left,d);
   if(clip.time!==undefined){
    if(!time.valid(clip,asset,T.isOverlay(p.lane)))return error('时间映射超出素材范围，或已达 512 段上限')
   }else if(asset.frames){
    clip.sourceIn=(source.sourceIn||0)+left;
    if(clip.sourceIn<0||clip.sourceIn+d>asset.frames)return error('已到素材边界')
   }
  }
  if((main||p.lane==='fx')&&source.keys){
   clip.keys=model.sliceKeys(source,left,d);
   if(model.extendedKeys(clip.keys))next.schema=layers.version;
   if(Object.values(clip.keys).some(a=>a.length>5000))return error('关键帧过多，请先减少选点')
  }
  if(main){
   next.clips=doc.clips.map(c=>c===source?clip:c);
   if(doc.parts)next.parts=doc.parts.map(part=>{
    if(!T.mirrors(source,part))return part;
    const updated={...part,d,sourceIn:clip.sourceIn};
    if(clip.time)updated.time=structuredClone(clip.time);else delete updated.time;
    return updated
   });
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
   const content=p.lane==='t'?T.titleContent(clip):{keys:clip.keys,ease:clip.ease,fx:clip.fx};
   const clear=p.lane==='t'?T.withoutTitle(source):{...source,keys:{},fx:'',ease:'smooth'};
   next.clips=doc.clips.map(c=>c===source?clear:c);
   next.parts=[...(doc.parts||[]),{id,bind:p.bind,start:left,lane:p.lane,d,...content}];
   if(next.schema==='rift-ui/0.1')next.schema='rift-ui/0.3.1';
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
   Object.assign(left,T.titleContent(p.source));
   next.parts=[...(doc.parts||[]),left];
   const right=layers.scene.shift({...left,id:T.nextId(next),start:cut,d:p.d-cut},cut);
   next.parts.push(right);
   return finish(next,right)
  }
  const left={...p.source,d:cut},right=layers.scene.shift({...p.source,id:T.nextId(doc),d:p.d-cut,start:p.source.start+cut},cut);
  if(right.sourceIn!==undefined)Object.assign(right,time.offset(p.source,cut,right.d));
  if(left.time)left.time=time.trim(p.source,0,cut);
  return finish({...doc,parts:doc.parts.flatMap(c=>c===p.source?[left,layers.masks.offset(right,cut)]:[c])},right)
 }
 function replace(doc,id,asset,assets){
  const c=doc.clips.find(c=>c.id===id),a=assets[asset];
  if(!c||!a||a.kind==='audio'||doc.lock.v)return error('画面不可替换');
  if(c.time&&!time.valid(c,a,false))return error('替换素材无法覆盖当前时间映射');
  if(!c.time&&a.frames&&a.frames<c.d)return error('素材短于目标片段，请先缩短片段');
  const updated={...c,asset};
  if(asset!==c.asset&&c.mask?.track)updated.mask=layers.masks.withoutTrack(c.mask);
  if(a.frames){if(!c.time)updated.sourceIn=0}else delete updated.sourceIn;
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
   const part={id:T.nextId(doc),asset:c.asset,lane,bind:id,start:0,d:c.d,sourceIn:c.sourceIn,...(c.time?{time:structuredClone(c.time)}:{}),gain:c.gain??100};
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
  const fields=kind==='text'?['title','titlePose','titleMix','typography']:['asset','sourceIn','gain','mask','pose','box','time','inheritMotion','mix','adjustment'];
  if(kind==='text'||T.isOverlay(p.lane))fields.push('anchor25');
  for(const key of fields)if(source[key]!==undefined)part[key]=structuredClone(source[key]);
  if(p.lane==='v'){part.pose??={};delete part.gain}
  const next={...added.doc,parts:[...(doc.parts||[]),part]};
  return finish(next,part)
 }
 function remap(doc,ref,assets,map,d){
  const p=item(doc,ref);
  if(!p||p.lane!=='v'&&!T.isOverlay(p.lane)||assets[p.source.asset]?.kind!=='video')return error('请选择视频片段');
  if(map===undefined||time.frozen(p.source))return error('请检查时间映射');
  return trim(doc,ref,0,(d??p.d)-p.d,assets,map)
 }
 function freeze(doc,ref,frame,assets,layout,rect,duration=30){
  const p=item(doc,ref),a=assets[p?.source.asset];
  if(!p||a?.kind!=='video'||p.lane!=='v'&&!T.isOverlay(p.lane)||!Number.isInteger(frame)||frame<p.start||frame>=p.start+p.d)return error('请将播放头移入所选视频');
  if(!Number.isInteger(duration)||duration<1)return error('请填写正整数时长');
  if(T.locked(doc,p.lane)||doc.hide[p.lane])return error('请先显示并解锁视频');
  if(doc.parts?.length>=480)return error('独立元素已满');
  const added=T.manage(doc,layout,'add','video');
  if(added.error)return added;
  const local=frame-p.start,stamp=time.frame(p.source,local,a)/time.ratio(a);
  const part={id:T.nextId(doc),asset:p.source.asset,lane:added.id,bind:null,start:frame,
   d:Math.min(duration,model.span(doc)-frame),sourceIn:Math.floor(stamp),time:{v:1,freeze:stamp},gain:0};
  if(p.lane==='v'&&rect){
   const {x,y,scale,opacity,rot,flipX,flipY}=rect;
   part.pose={x,y,scale,opacity,rot:((rot+180)%360+360)%360-180,flipX:!!flipX,flipY:!!flipY};
   if(!layers.validPlacement(added.doc,part))return error('当前运镜超出单层构图范围，请先减小缩放或位移')
  }else if(p.source.box)part.box=structuredClone(p.source.box);
  else if(p.lane==='v'||p.source.pose)part.pose=structuredClone(p.source.pose||{});
  if(p.source.mask)part.mask=structuredClone(layers.masks.staticAt(layers.masks.offset(p.source,local).mask,0));
  const next={...added.doc,parts:[...(doc.parts||[]),part]};
  return finish(next,part)
 }
 function isolate(doc,ref,layout,pair=false){
  const p=item(doc,ref);
  if(!p?.source.mask||!T.isOverlay(p.lane)&&p.lane!=='v')return error('请先设置画面蒙版');
  const draft=duplicate(doc,ref,layout);
  if(draft.error)return draft;
  const part={...draft.item.source,gain:0};
  if(p.lane==='v')part.inheritMotion=true;
  const source={...p.source};
  if(pair)source.mask={...source.mask,invert:!source.mask.invert};
  else delete source.mask;
  const next={...draft.doc};
  next.parts=next.parts.map(q=>q===draft.item.source?part:q===p.source?source:q);
  if(p.lane==='v')next.clips=next.clips.map(q=>q===p.source?source:q);
  if(pair){
   next.lanes={...next.lanes,names:{...next.lanes.names,[part.lane]:'主体'}};
  }
  return finish(next,part)
 }
 function adjustment(doc,layout,start,d){
  if(doc.parts?.length>=480)return error('独立元素已满');
  if(!Number.isInteger(start)||start<0||!Number.isInteger(d)||d<3||start+d>model.span(doc))return error('请在画面范围内保留至少 3 帧');
  const added=T.manage(doc,layout,'add','video');
  if(added.error)return added;
  const part={id:T.nextId(doc),lane:added.id,adjustment:true,bind:null,start,d,mix:{effects:[]}};
  const next=added.doc;
  next.lanes.names[part.lane]='调整层';
  next.parts=[...(doc.parts||[]),part];
  next.stack=layers.scene.order(next).filter(l=>l!==part.lane).concat(part.lane);
  return finish(next,part)
 }
 function compose(doc,ref,mix){
  const p=item(doc,ref);
  if(!p||!T.isOverlay(p.lane)&&p.lane!=='v'&&!T.isTitle(p.lane))return error('请选择画面或文字');
  if(T.locked(doc,p.lane))return error('所选轨道已锁定');
  if(!layers.scene.validMix(mix,p.lane,doc))return error('请检查遮罩轨道、参数和特效数量（最多 24 个）');
  const list=p.lane==='v'||p.embedded?'clips':'parts',key=layers.scene.field(p.lane);
  const updated={...p.source,[key]:structuredClone(mix)};
  if(!mix.matte)delete updated[key].matte;
  return finish({...doc,schema:layers.version,[list]:doc[list].map(q=>q===p.source?updated:q)},p)
 }
 function style(doc,ref,settings){
  const p=item(doc,ref);
  if(p?.source.anchor25&&settings?.layout==='orbit')return error('请先解除 2.5D 锚点，再切换到环绕');
  if(!p||!T.isTitle(p.lane)||T.locked(doc,p.lane))return error('请先选择未锁定的文字');
  const list=p.embedded?'clips':'parts',source={...p.source};
  if(settings)source.typography=structuredClone(settings);else delete source.typography;
  const next={...doc,schema:layers.version,[list]:doc[list].map(q=>q===p.source?source:q)};
  if(!layers.scene.validSource(source,next))return error('文字、字体、路径或空间参数无效');
  return finish(next,p)
 }
 // Build the cutout and the title binding as one draft. The backing
 // picture stays intact, even when it also owns the embedded title.
 function orbitSubject(doc,title,target,mask,layout){
  const text=item(doc,title),p=item(doc,target);
  if(!text||!T.isTitle(text.lane)||text.source.typography?.layout!=='orbit'||
     !p||p.source.adjustment||p.lane!=='v'&&!T.isOverlay(p.lane)||!T.overlaps(text,p))return error('请在文字与画面重叠处选择主体');
  if(T.locked(doc,text.lane)||T.locked(doc,p.lane)||doc.hide[p.lane]||doc.hide[text.lane])return error('请显示并解锁文字和素材轨');
  if(p.source.mask||!layers.masks.valid(mask,doc,layers.masks.references(doc)))return error('请使用现有蒙版或选择没有蒙版的画面');
  const list=p.lane==='v'?'clips':'parts';
  const temp={...doc,schema:layers.version,[list]:doc[list].map(q=>q===p.source?{...q,mask}:q)};
  const cut=isolate(temp,p,layout);
  if(cut.error)return cut;
  const id=cut.item.lane;
  const stack=layers.scene.order(cut.doc).filter(l=>l!==id);
  stack.splice(stack.indexOf(p.lane)+1,0,id);
  const next={...cut.doc,stack};
  next.lanes={...next.lanes,names:{...next.lanes.names,[id]:'环绕主体'}};
  const result=style(next,text,{...text.source.typography,subject:id});
  return result.error?result:{...result,subject:cut.item}
 }
 return {item,trim,remap,freeze,isolate,adjustment,compose,style,orbitSubject,add,addText,splitPart,replace,extract,snapTo,duplicate}
})();
if(typeof module!=='undefined')module.exports=EditModel;
