// Declarative tools. No DOM, storage or dynamic code.
const RiftTools = (() => {
 const node=typeof module!=='undefined';
 const frames=node?require('./keyframes.js'):Keyframes;
 const spec=node?require('./tool-spec.js'):ToolSpec;
 const layers=node?require('./layers.js'):Layers;
 const tracks=node?require('./tracks.js'):Tracks;
 const groups=node?require('./tool-group.js'):ToolGroup;
 const multi=node?require('./layer-group.js'):LayerGroup;
 const {schema,fail,validPoint}=spec;
 function check(t){
  if(multi.is(t))return multi.check(t);
  if(groups.is(t))return groups.check(t);
  if(t?.schema!==schema)fail('不支持这个工具版本，请使用兼容的工具文件');
  return spec.check(t)
 }
 const controls=t=>multi.is(t)?multi.controls(t):groups.is(t)?groups.controls(t):spec.controls(t);
 const axesOf=t=>groups.is(t)?groups.axesOf(t):spec.axesOf(t);
 const parameters=t=>groups.is(t)||multi.is(t)?{id:t.id,parameters:controls(t)}:t;
 const defaults=t=>spec.defaults(parameters(t));
 const checkValues=(t,v)=>spec.checkValues(parameters(t),v);
 // Labels and ranges may evolve. A preset must still bind to exactly the same ordered actions.
 function binding(t){
  if(multi.is(t))return [t.schema,t.layers,t.parameters,t.motion,t.flash];
  return [t.schema,...groups.leaves(t).map(s=>[s.id,Object.keys(s.action).sort().map(k=>[k,s.action[k]])])]
 }
 const checkPreset=(t,p)=>spec.checkPreset(parameters(t),p,t&&binding(t));
 function preset(t,name,values){
  const p={schema:spec.presetSchema,tool:t.id,name,values:{...values},binding:binding(t)};
  return structuredClone(checkPreset(t,p))
 }
 const builtins=[
  {schema,id:'move-keys',name:'整组挪动关键帧',selection:'keys',capabilities:['write.x','write.scale'],
   parameters:[{id:'offset',label:'偏移',type:'number',min:spec.actions.move.slots.offset.min,max:spec.actions.move.slots.offset.max,step:1,default:0}],
   action:{type:'move',axes:['x','scale'],offset:'offset'}},
  {schema,id:'pan-amplitude',name:'横移幅度',selection:'keys',capabilities:['write.x'],
   parameters:[
    {id:'amount',label:'幅度',type:'number',min:0,max:200,step:1,default:50},
    {id:'useCenter',label:'指定中心',type:'boolean',default:false},
    {id:'center',label:'中心位置',type:'number',min:spec.axes.x.min,max:spec.axes.x.max,step:1,default:0}
   ],action:{type:'scale',axis:'x',amount:'amount',useCenter:'useCenter',center:'center'}},
  {schema,id:'pan-pulse',name:'定点摇摆',selection:'playhead',capabilities:['write.x'],
   parameters:[
    {id:'amount',label:'幅度',type:'number',min:10,max:200,step:5,default:100},
    {id:'reverse',label:'反向',type:'boolean',default:false}
   ],action:{type:'insert',axis:'x',points:[[-6,0],[0,48],[6,0]],amount:'amount',reverse:'reverse'}},
  {schema,id:'background-flash',name:'背景闪色',selection:'subject',capabilities:['write.background'],
   parameters:[
    {id:'duration',label:'时长',type:'number',min:1,max:layers.maxDuration,step:1,default:4},
    {id:'color',label:'背景颜色',type:'color',default:'#000000'}
   ],action:{type:'background',duration:'duration',color:'color'}}
 ];
 function accents(){
  return [['y',-72],['rot',8],['opacity',30]].map(([axis,peak])=>{
   const {name,capability,center}=spec.axes[axis];
   return {schema,id:'accent-'+axis,name:'定点'+name,selection:'playhead',capabilities:[capability],
    parameters:[{id:'amount',label:name+'幅度',type:'number',min:0,max:axis==='opacity'?140:250,step:1,default:100}],
    action:{type:'insert',axis,points:[[-6,center],[0,peak],[6,center]],amount:'amount'}}
  })
 }
 function sample(){
  const soften=(axis,id,name,label)=>({schema,id,name,selection:'keys',capabilities:[spec.axes[axis].capability],
   parameters:[{id:'strength',type:'number',label,min:0,max:100,step:5,default:50}],
   action:{type:'scale',axis,amount:'strength'}});
  const pair=groups.create('soft-pair','双轴收柔',[
   soften('x','soft-pan','柔和摇摆','横移幅度'),soften('scale','soft-zoom','柔和推近','推近幅度')]);
  const move=structuredClone(builtins[0]);
  Object.assign(move.parameters[0],{min:-15,max:15,default:-2});
  return groups.create('smooth-sync','柔和卡点',[pair,move])
 }
 function preview(doc,selection,anchor,t,values) {
  try {
   check(t);
   checkValues(t,values);
   if(multi.is(t))fail('跨层组合请使用宿主的整组预览');
   if(!groups.is(t))return single(doc,selection,anchor,t,values);
   const source=doc.clips.find(c=>c.id===selection?.clipId)||
    doc.parts?.find(p=>p.lane==='fx'&&p.id===selection?.clipId);
   if(!source)fail('请重新选择片段');
   if(doc.lock.fx)fail('请先解锁运镜轨');
   return groups.run(doc,selection,anchor,t,values,source,single)
  } catch(e){return {error:e?.message||'工具预览失败'}}
 }
 function single(doc,selection,anchor,t,values) {
  try {
   const a=t.action, axis=a.axis, source=doc.clips.find(c=>c.id===selection?.clipId)||
    (a.type!=='background'&&doc.parts?.find(p=>p.lane==='fx'&&p.id===selection?.clipId));
   if (!source) fail('请重新选择片段');
   if (doc.lock.fx) fail('请先解锁运镜轨');
   const get=slot=>Object.hasOwn(a,slot)?values[a[slot]]:undefined;
   if(a.type==='background')return layers.preview(doc,selection,get('duration'),get('color'),tracks.starts(doc).map);
   if (a.type==='move') {
    if (!Array.isArray(selection.axes) || !selection.axes.every(k=>a.axes.includes(k))) fail('选区超出工具能力');
    const delta=get('offset'), result=frames.preview(doc,selection,delta);
    if (!result.error) result.changed=delta!==0;
    return result;
   }
   const factor=get('amount')/100, original=source.keys[axis]||[];
   const center=get('useCenter')?get('center'):spec.axes[axis].center;
   function transform(v) {
    if (factor===1 && !get('reverse')) return v;
    const n=center+(v-center)*factor*(get('reverse')?-1:1);
    if (!validPoint(axis,n)) fail('结果超出属性范围，请降低幅度');
    return Number(n.toFixed(8));
   }
   if (a.type==='scale') {
    if (!selection.axes?.includes(axis)) fail('当前属性未选中');
    const result=frames.preview(doc,{...selection,axes:[axis]},0);
    if (result.error) return result;
    const selected=new Set(result.selection.frames[axis]);
    let before=0,after=0,changed=false;
    const points=result.clip.keys[axis];
    for (const p of points) if (selected.has(p[0])) {
     const next=transform(p[1]);
     before=Math.max(before,Math.abs(p[1]-center));
     after=Math.max(after,Math.abs(next-center));
     if (next!==p[1]) changed=true;
     p[1]=next;
    }
    return {...result,changed,before,after};
   }
   if (!Number.isInteger(anchor) || anchor<0 || anchor>=source.d) fail('播放头不在片段内');
   if (original.length+a.points.length>5000) fail('超过单条曲线的点数上限');
   const existing=new Set(original.map(([f])=>f));
   const group=a.points.map(([offset,v])=>{
    const f=anchor+offset;
    if (f<0 || f>=source.d) fail('插入点超出片段，请移动播放头');
    if (existing.has(f)) fail('第 '+f+' 帧已有关键帧，请移动播放头');
    return [f,transform(v)];
   });
   const keys={...source.keys,[axis]:original.concat(group).sort((a,b)=>a[0]-b[0])};
   const times=group.map(([f])=>f);
   return {clip:{...source,keys,fx:source.fx||'自定变换'},changed:true,count:group.length,
    selection:{clipId:source.id,start:times[0],end:times[times.length-1]+1,axes:[axis],frames:{[axis]:times}}};
  } catch (e) {return {error:e?.message||'工具计算失败'}}
 }
 return {builtins,sample,accents,check,defaults,checkValues,checkPreset,preset,controls,axesOf,preview};
})();
if(typeof module!=='undefined') module.exports=RiftTools;
