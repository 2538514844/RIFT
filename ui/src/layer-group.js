// Portable compositions encode relative frames and layer roles only.
// The editor supplies media and mask bindings separately for each run.
const LayerGroup=(()=>{
 const node=typeof module!=='undefined';
 const spec=node?require('./tool-spec.js'):ToolSpec;
 const groups=node?require('./tool-group.js'):ToolGroup;
 const L=node?require('./layers.js'):Layers;
 const T=node?require('./tracks.js'):Tracks;
 const time=node?require('./time-map.js'):TimeMap;
 const type=node?require('./typography.js'):Typography;
 const curveOK=node?require('./model.js').validCurve:validCurve;
 const {scene,masks}=L,{fail,exact}=spec;
 const schema='rift-group/2',is=t=>t?.schema===schema;
 const kinds={freeze:'定格',overlay:'叠画',adjustment:'调整层',title:'文字'};
 const fields={
  freeze:['pose','box','inheritMotion','mix','mask'],overlay:['pose','box','inheritMotion','mix','mask'],
  adjustment:['mix'],title:['title','titlePose','titleMix','typography']
 };
 const role=i=>'r'+i;
 const mix=l=>l.kind==='title'?l.data.titleMix:l.data.mix;
 const layersOf=t=>t.layers.map((_,i)=>role(i));
 const bundle=t=>t?.schema==='rift-curves/1';
 const controlsOf=t=>bundle(t)?[]:groups.is(t)?groups.controls(t):spec.controls(t);
 function checkBundle(t){
  exact(t,['schema','capabilities','keys']);
  if(!t.keys||Object.getPrototypeOf(t.keys)!==Object.prototype)fail('请检查保存的运镜曲线');
  spec.checkCapabilities(t,Object.keys(t.keys));
  for(const [k,points] of Object.entries(t.keys)){
   if(!spec.curves.includes(k)||!Array.isArray(points)||!points.length||!points.every(p=>Array.isArray(p)&&Number.isInteger(p[0]))||
    !curveOK(k,points.map(([f,...p])=>[f+18000,...p]),36000))fail('运镜曲线范围或手柄不合法')
  }
  return t
 }
 function captureKeys(c,anchor,from=0,to=c.d){
  if(![anchor,from,to].every(Number.isInteger)||from<0||to>c.d||to<=from)fail('请检查运镜片内起止帧');
  const keys={};
  for(const k of spec.curves){
   const points=(c.keys[k]||[]).filter(([f])=>f>=from&&f<to);
   if(points.length)keys[k]=points.map(([f,v,meta])=>[f-anchor,v,{mode:c.ease,...structuredClone(meta)}])
  }
  if(!Object.keys(keys).length)fail('所选范围内没有运镜关键帧');
  return checkBundle({schema:'rift-curves/1',capabilities:Object.keys(keys).map(k=>'write.'+k),keys})
 }
 function insertKeys(c,local,t){
  const keys={...c.keys};
  for(const [k,points] of Object.entries(t.keys)){
   const added=structuredClone(points);
   for(const p of added)p[0]+=local;
   const old=c.keys[k]||[];
   if(old.some(([f])=>f>=added[0][0]&&f<=added.at(-1)[0]))fail(spec.axes[k].name+'与已有关键帧冲突，请调整锚点');
   keys[k]=old.concat(added).sort((a,b)=>a[0]-b[0]);
   if(!curveOK(k,keys[k],c.d))fail('运镜关键帧超出片段或点数上限')
  }
  return {...c,keys,fx:c.fx||'自定变换'}
 }
 const supportsMask=l=>['freeze','overlay'].includes(l.kind);
 function capabilities(t){
  const caps=new Set();
  for(const l of t.layers){
   caps.add('write.'+l.kind);
   if(l.data.mask)caps.add('write.mask');
   const m=mix(l);
   if(m?.matte)caps.add('write.matte');
   for(const e of m?.effects||[])caps.add('write.effect.'+e.kind)
  }
  for(const s of [t.motion,t.flash])if(s)for(const c of s.capabilities)caps.add(c);
  return [...caps]
 }
 function scope(t){
  return t.capabilities.map(c=>{
   const k=c.slice(6);
   return (k.startsWith('effect.')?scene.specs[k.slice(7)]?.name:
    kinds[k]||spec.axes[k]?.name||({mask:'主体蒙版',matte:'轨道遮罩'})[k])||k
  }).join('、')
 }
 function validateLayer(l,i,t){
  exact(l,['kind','start','d','data']);
  const {kind,start,d,data}=l;
  if(typeof kind!=='string'||!Object.hasOwn(kinds,kind)||!Number.isInteger(start)||Math.abs(start)>=18000||
   !Number.isInteger(d)||d<(kind==='freeze'?1:3)||d>18000)fail('图层类型、相对帧或时长无效');
  if(!data||Object.getPrototypeOf(data)!==Object.prototype||!Object.keys(data).every(k=>fields[kind].includes(k)))
   fail('图层包含不支持的属性或素材引用');
  const lane=kind==='title'?'t':'ov',all=layersOf(t);
  const pictures=all.filter((_,j)=>supportsMask(t.layers[j]));
  const doc={schema:L.version,lanes:{video:['base',...pictures],text:[]},stack:['base',...all]};
  if(kind==='title'&&(typeof data.title!=='string'||!data.title||data.title.length>80))fail('文字不能为空或超过 80 个字符');
  if(data.typography?.subject==='v')fail('请使用主体角色');
  if(kind==='adjustment'&&!data.mix||data.inheritMotion!==undefined&&(!data.pose||typeof data.inheritMotion!=='boolean')||
   !L.validPlacement(doc,{...data,lane,...(kind==='adjustment'?{adjustment:true}:{})}))fail('图层构图、文字、遮罩或特效不合法');
  if(mix(l)?.matte?.lane===role(i))fail('轨道不能遮罩自身');
  const m=data.mask;
  if(m!==undefined&&(!m||Object.hasOwn(m,'maskId')||Object.hasOwn(m,'track')||!masks.valid(m.kind==='image'?{...m,maskId:1}:m,{masks:[{id:1}]},new Set())))
   fail('请使用独立的蒙版轮廓，不可携带工程引用')
 }
 // Only enumerated numeric, Boolean and colour fields can become controls.
 const maskLabels={x:'位置 X',y:'位置 Y',w:'宽度',h:'高度',rot:'角度',feather:'羽化',expand:'扩张',invert:'反选'};
 function property(t,p){
  const {layer,domain,index,key,point}=p;
  if(![layer,index,point].every(Number.isInteger)||typeof key!=='string'||layer<0||index<0||point< -1)fail('参数目标无效');
  const l=t.layers[layer];
  if(!l)fail('参数目标图层无效');
  let obj,slot=key,rule,section='';
  if(domain==='effect'){
   const effect=mix(l)?.effects[index];
   if(!effect||!Object.hasOwn(scene.specs[effect.kind].params,key))fail('特效参数不存在');
   section=scene.specs[effect.kind].name;
   rule=scene.specs[effect.kind].params[key];
   obj=effect.params;
   const points=effect.keys[key]||[];
   if(point>=0){obj=points[point];slot=1;if(obj)section+=' '+(obj[0]-(effect.offset||0))+'f'}
   else if(points.length)fail('请选择一个特效关键帧')
  }else if(domain==='mask'&&index===0&&l.data.mask&&Object.hasOwn(maskLabels,key)){
   const m=l.data.mask;
   obj=m;section='蒙版';
   if(point>=0){
    const frame=m.frames?.[point];
    obj=frame?.shape;
    if(frame)section+=' '+(frame.t-(m.phase||0))+'f'
   }else if(m.frames&&key!=='invert')fail('请选择一个形状关键帧');
   if(key==='invert'&&point===-1)rule={label:maskLabels[key],boolean:true};
   else if(key!=='invert'){
    const [min,max]=masks.limits[key];
    rule={label:maskLabels[key],min,max,unit:['feather','expand'].includes(key)?'px':key==='rot'?'°':'%'}
   }
  }else if(domain==='type'&&index===0&&point===-1&&l.data.typography&&Object.hasOwn(type.fields,key)){
   obj=l.data.typography;section='文字';
   const [label,min,max]=type.fields[key];rule={label,min,max}
  }else if(domain==='type'&&index===0&&point===-1&&l.data.typography?.orbit3D&&Object.hasOwn(type.orbit.fields,key)){
   obj=l.data.typography.orbit3D;section='空间环绕';
   const [label,min,max]=type.orbit.fields[key];rule={label,min,max,step:key==='waves'?1:.1}
  }
  if(!obj||!rule)fail('参数目标不存在');
  const value=obj[slot]??0,name=(layer+1)+' · '+section+' '+rule.label;
  const control={id:p.id,label:p.label||name,unit:rule.unit||'',default:value,
   ...(rule.color?{type:'color'}:rule.boolean?{type:'boolean'}:{type:'number',min:rule.min,max:rule.max,step:rule.step===1?1:'any'})};
  return {control,name,set(v){obj[slot]=v}}
 }
 function options(t){
  const list=[];
  function add(layer,domain,index,key,points){
   const push=point=>{
    const ref={layer,domain,index,key,point};
    list.push({ref,name:property(t,ref).name})
   };
   if(points?.length)points.forEach((_,i)=>push(i));else push(-1)
  }
  t.layers.forEach((l,i)=>{
   mix(l)?.effects.forEach((e,j)=>Object.keys(e.params).forEach(k=>add(i,'effect',j,k,e.keys[k])));
   if(l.data.mask)for(const k of Object.keys(maskLabels))add(i,'mask',0,k,k==='invert'?null:l.data.mask.frames);
   if(l.data.typography)for(const k of Object.keys(type.fields))add(i,'type',0,k)
   if(l.data.typography?.orbit3D)for(const k of Object.keys(type.orbit.fields))add(i,'type',0,k)
  });
  return list
 }
 function controls(t){
  const list=t.parameters.map(p=>property(t,p).control);
  for(const k of ['motion','flash'])if(t[k]){
   for(const p of controlsOf(t[k]))list.push({...p,id:k+'-'+p.id,when:p.when?k+'-'+p.when:undefined})
  }
  return list
 }
 function check(t){
  spec.checkHeader(t,schema,['layers','parameters','motion','flash']);
  if(t.selection!=='layers'||!Array.isArray(t.layers)||t.layers.length>12||!Array.isArray(t.parameters)||
   t.parameters.length>groups.maxParams)fail('跨层组合最多 12 层、24 个参数');
  if(!t.layers.length&&!bundle(t.motion)&&(!t.motion||!t.flash))fail('请选择图层，或组合运镜和背景');
  t.layers.forEach((l,i)=>validateLayer(l,i,t));
  if(t.motion!==null){
   if(bundle(t.motion))checkBundle(t.motion);
   else if(groups.is(t.motion))groups.check(t.motion);else spec.check(t.motion);
   if(t.motion.selection==='subject')fail('运镜步骤无效')
  }
  if(t.flash!==null){
   spec.check(t.flash);
   if(t.flash.selection!=='subject')fail('背景步骤无效')
  }
  const caps=capabilities(t);
  if(!Array.isArray(t.capabilities)||caps.length!==t.capabilities.length||!caps.every(c=>t.capabilities.includes(c)))fail('跨层工具能力不匹配');
  const used=new Set();
  for(const p of t.parameters){
   exact(p,['id','label','layer','domain','index','key','point']);
   const key=JSON.stringify([p.layer,p.domain,p.index,p.key,p.point]);
   if(!spec.validId(p.id)||!spec.label(p.label)||used.has(key))fail('自定义参数的名称、目标或 ID 无效');
   used.add(key)
  }
  const params=controls(t);
  if(params.length>groups.maxParams||new Set(params.map(p=>p.id)).size!==params.length)fail('参数过多或标识重复');
  spec.checkValues({parameters:params},spec.defaults({parameters:params}));
  if(new TextEncoder().encode(JSON.stringify(t)).length>spec.maxBytes)fail('组合不能超过 64 KiB，请减少图层或笔触');
  return t
 }
 function create(id,name,layers,parameters=[],motion=null,flash=null){
  const t=structuredClone({schema,id,name,selection:'layers',layers,parameters,motion,flash});
  return check({...t,capabilities:capabilities(t)})
 }
 function sources(doc,includeMain=false){
  const stack=scene.order(doc);
  const items=T.items(doc,false).filter(p=>T.isOverlay(p.lane)||T.isTitle(p.lane));
  if(includeMain){
   const {map}=T.starts(doc);
   for(const c of doc.clips)items.push({source:c,lane:'v',id:c.id,d:c.d,start:map.get(c.id)})
  }
  return items.sort((a,b)=>stack.indexOf(a.lane)-stack.indexOf(b.lane)||a.start-b.start)
 }
 const kindOf=p=>T.isTitle(p.lane)?'title':p.source.adjustment?'adjustment':time.frozen(p.source)?'freeze':'overlay';
 function capture(doc,anchor,refs){
  if(!Number.isInteger(anchor)||anchor<0||anchor>=T.starts(doc).total||!refs?.length)fail('请选择要保存的图层');
  const chosen=sources(doc,true).filter(p=>refs.some(r=>r.lane===p.lane&&r.id===p.id));
  if(chosen.length!==refs.length||chosen.some(p=>doc.hide[p.lane]||doc.lock[p.lane]))fail('请检查所选图层及显隐、锁定状态');
  function channel(id,p){
   if(id==='v'&&!chosen.some(p=>p.lane==='v'))return 'base';
   const matches=chosen.map((q,i)=>q.lane===id&&T.overlaps(q,p)?role(i):null).filter(Boolean);
   if(matches.length!==1)fail('请一并选择对应的主体或遮罩来源，每项关联选择一个片段');
   return matches[0]
  }
  return chosen.map(p=>{
   const kind=kindOf(p),data={};
   for(const k of fields[kind])if(p.source[k]!==undefined)data[k]=structuredClone(p.source[k]);
   if(p.lane==='v'){data.pose??={};data.inheritMotion=true}
   if(data.mask){
    delete data.mask.maskId;
    delete data.mask.track;
    if(typeof data.mask.follow==='number'){
     if(data.inheritMotion)data.mask=masks.follows(data.mask,'clip');
     else fail('请先将独立运镜蒙版改为跟随画面或固定屏幕')
    }
   }
   const layer={kind,start:p.start-anchor,d:p.d,data};
   const matte=mix(layer)?.matte;
   if(matte)matte.lane=channel(matte.lane,p);
   if(data.typography?.subject)data.typography.subject=channel(data.typography.subject,p);
   return layer
  })
 }
 function bindings(t){
  return t.layers.map(l=>supportsMask(l)?{asset:null,frame:0,mask:null}:null)
 }
 function bindMask(doc,l,value,asset){
  const m=l.data.mask;
  if(value===null){
   if(m?.kind==='image')fail('请为灰度蒙版重新绑定来源');
   return
  }
  if(!m)fail('未声明蒙版能力');
  if(value?.kind==='image'){
   exact(value,['kind','id']);
   if(!doc.masks?.some(q=>q.id===value.id))fail('灰度蒙版已失效');
   const image=masks.create('image',value.id);
   for(const k of [...Object.keys(masks.limits),'invert','follow'])if(m[k]!==undefined)image[k]=m[k];
   l.data.mask=image
  }else{
   exact(value,['kind','lane','id']);
   if(value.kind!=='shape'||value.lane!=='v'&&!T.isOverlay(value.lane))fail('蒙版来源无效');
   const c=value.lane==='v'?doc.clips.find(c=>c.id===value.id):T.find(doc,value)?.source;
   if(!c?.mask||doc.hide[value.lane]||doc.lock[value.lane])fail('请先显示并解锁蒙版来源');
   l.data.mask=structuredClone(c.asset===asset?c.mask:masks.withoutTrack(c.mask))
  }
 }
 function bindMedia(doc,assets,part,l,binding,main){
  const {asset,frame}=binding,follow=asset===null;
  if(!Number.isInteger(frame)||frame<0||frame>=18000)fail('请填写素材内的有效起始帧');
  part.asset=follow?main.c.asset:asset;
  const a=assets[part.asset-8];
  if(!Number.isInteger(part.asset)||part.asset<0||part.asset>=assets.length+8||a?.kind==='audio')fail('请重新指定画面素材');
  part.gain=0;
  if(a?.kind!=='video'){
   if(l.kind==='freeze')fail('定格层需要视频，请指定另一段素材');
   return
  }
  const local=part.start-main.start;
  if(follow&&(local<0||local+(l.kind==='freeze'?1:l.d)>main.c.d))fail('图层超出当前素材片段，请重新指定素材或调整锚点');
  const source=follow?main.c:{sourceIn:frame,d:l.d};
  if(!follow&&(frame+(l.kind==='freeze'?1:l.d)>a.frames))fail('所选素材剩余时长不足');
  if(l.kind==='freeze'){
   const stamp=time.frame(source,follow?local:0,a)/time.ratio(a);
   part.sourceIn=Math.floor(stamp);part.time={v:1,freeze:stamp}
  }else if(follow&&source.time){
   part.sourceIn=source.sourceIn;
   part.time=time.trim(source,local,l.d)
  }else part.sourceIn=source.sourceIn+(follow?local:0)
 }
 // Build new ordinary track elements. Never merge properties into existing sources.
 function place(doc,t,anchor,main,assets,links,values){
  if(!Array.isArray(links)||links.length!==t.layers.length)fail('请重新选择素材与蒙版');
  const group=structuredClone(t),{layers}=group;
  if(!layers.length)return doc;
  if((doc.parts?.length||0)+layers.length>480)fail('独立元素已满');
  const total=T.starts(doc).total;
  const lanes={base:'v'};
  let next=doc;
  layers.forEach((l,i)=>{
   const start=anchor+l.start;
   if(start<0||start+l.d>total)fail('第 '+(i+1)+' 层超出时间轴，请移动锚点');
   if(supportsMask(l)){
    exact(links[i],['asset','frame','mask']);
    bindMask(doc,l,links[i].mask,links[i].asset??main.c.asset)
   }else if(links[i]!==null)fail('此层不需要素材');
   const added=T.manage(next,T.layout(next,true,assets.some(a=>a.kind)),'add',l.kind==='title'?'text':'video');
   if(added.error)fail(added.error);
   next=added.doc;
   const lane=lanes[role(i)]=added.id;
   next.lanes.names[lane]=kinds[l.kind]+' '+(i+1);
   next.stack=scene.order(next).filter(k=>k!==lane).concat(lane)
  });
  for(const p of group.parameters)property(group,p).set(values[p.id]);
  next.parts=[...(doc.parts||[])];
  layers.forEach((l,i)=>{
   const {data}=l,m=mix(l);
   if(data.typography?.subject)data.typography.subject=lanes[data.typography.subject];
   if(m?.matte)m.matte.lane=lanes[m.matte.lane];
   const part={id:T.nextId(next),lane:lanes[role(i)],start:anchor+l.start,d:l.d,bind:null,...data};
   if(l.kind==='adjustment')part.adjustment=true;
   if(supportsMask(l))bindMedia(doc,assets,part,l,links[i],main);
   next.parts.push(part)
  });
  return next
 }
 function args(t,key,values){
  return Object.fromEntries(controlsOf(t[key]).map(p=>[p.id,values[key+'-'+p.id]]))
 }
 return {is,schema,kinds,scope,create,check,controls,options,sources,kindOf,capture,bindings,place,args,bundle,captureKeys,insertKeys}
})();
if(typeof module!=='undefined')module.exports=LayerGroup;
