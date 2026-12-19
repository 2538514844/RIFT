// Declarative tools. No DOM, storage or dynamic code.
const RiftTools = (() => {
 const node=typeof module!=='undefined';
 const frames=node?require('./keyframes.js'):Keyframes;
 const limits=node?require('./model.js').PARAMS:PARAMS;
 const layers=node?require('./layers.js'):Layers;
 const tracks=node?require('./tracks.js'):Tracks;
 const schema='rift-tool/1';
 const builtins=[
  {schema,id:'move-keys',name:'整组挪动关键帧',selection:'keys',capabilities:['write.x','write.scale'],
   parameters:[{id:'offset',label:'偏移',type:'number',min:-18000,max:18000,step:1,default:0}],
   action:{type:'move',axes:['x','scale'],offset:'offset'}},
  {schema,id:'pan-amplitude',name:'横移幅度',selection:'keys',capabilities:['write.x'],
   parameters:[
    {id:'amount',label:'幅度',type:'number',min:0,max:200,step:1,default:50},
    {id:'useCenter',label:'指定中心',type:'boolean',default:false},
    {id:'center',label:'中心位置',type:'number',min:-400,max:400,step:1,default:0}
   ],action:{type:'scale',axis:'x',amount:'amount',useCenter:'useCenter',center:'center'}},
  {schema,id:'pan-pulse',name:'定点摇摆',selection:'playhead',capabilities:['write.x'],
   parameters:[
    {id:'amount',label:'幅度',type:'number',min:10,max:200,step:5,default:100},
    {id:'reverse',label:'反向',type:'boolean',default:false}
   ],action:{type:'insert',axis:'x',points:[[-6,0],[0,48],[6,0]],amount:'amount',reverse:'reverse'}},
  {schema,id:'background-flash',name:'背景闪色',selection:'subject',capabilities:['write.background'],
   parameters:[
    {id:'duration',label:'时长',type:'number',min:1,max:300,step:1,default:4},
    {id:'color',label:'背景颜色',type:'color',default:'#000000'}
   ],action:{type:'background',duration:'duration',color:'color'}}
 ];
 const fail=message=>{throw Error(message)};
 const validId=id=>typeof id==='string' && /^[a-z][a-zA-Z0-9_-]{0,47}$/.test(id) && !(id in Object.prototype);
 const label=s=>typeof s==='string' && s.trim() && s.length<=32 && !/[<>\x00-\x1f]/.test(s);
 function exact(obj,fields) {
  if (!obj || Object.getPrototypeOf(obj)!==Object.prototype ||
      Object.keys(obj).length!==fields.length || fields.some(k=>!Object.hasOwn(obj,k)))
    fail('缺少必要字段或包含未支持的字段');
 }
 function valueOK(p,v) {
  if(p.type==='color')return layers.validColor(v);
  return p.type==='boolean' ? typeof v==='boolean' :
   Number.isSafeInteger(v) && v>=p.min && v<=p.max && (v-p.min)%p.step===0;
 }
 const defaults=t=>Object.fromEntries(t.parameters.map(p=>[p.id,p.default]));
 function checkValues(t,values) {
  exact(values,t.parameters.map(p=>p.id));
  for (const p of t.parameters) if (!valueOK(p,values[p.id])) fail('请检查「'+p.label+'」的类型、范围和步长');
 }
 const axesOf=t=>t.action.type==='background'?['background']:t.action.type==='move'?t.action.axes:[t.action.axis];
 function validPoint(axis,v) {
  return Number.isFinite(v) && v>=limits[axis][1] && v<=limits[axis][2];
 }
 // Each parameter must be consumed exactly once by a known action slot.
 function check(t) {
  exact(t,['schema','id','name','selection','parameters','capabilities','action']);
  if (t.schema!==schema || !validId(t.id) || !label(t.name)) fail('工具版本、ID 或名称无效');
  const a=t.action, slots={};
  if (a?.type==='move') {
   exact(a,['type','axes','offset']);
   slots.offset=[-18000,18000];
  } else if (a?.type==='scale') {
   const useCenter=Object.hasOwn(a,'center') || Object.hasOwn(a,'useCenter');
   exact(a,['type','axis','amount',...(useCenter?['center','useCenter']:[])]);
   slots.amount=[0,400];
   if (useCenter) {slots.center=a.axis==='x'?[-400,400]:[65,170];slots.useCenter='boolean'}
  } else if (a?.type==='insert') {
   const reverse=Object.hasOwn(a,'reverse');
   exact(a,['type','axis','points','amount',...(reverse?['reverse']:[])]);
   slots.amount=[0,400];
   if (reverse) slots.reverse='boolean';
  } else if(a?.type==='background'){
   exact(a,['type','duration','color']);
   slots.duration=[1,300];slots.color='color'
  } else fail('未知工具动作');
  if (t.selection!==(a.type==='background'?'subject':a.type==='insert'?'playhead':'keys')) fail('选区类型不适用于该动作');
  const axes=axesOf(t), caps=t.capabilities;
  if (!Array.isArray(axes) || !axes.length || axes.length>2 || new Set(axes).size!==axes.length ||
      !Array.isArray(caps) || axes.length!==caps.length ||
      !axes.every(k=>(a.type==='background'?k==='background':['x','scale'].includes(k)) && caps.includes('write.'+k))) fail('工具能力与写入的属性不匹配');
  if (a.type==='insert' && (!Array.isArray(a.points) || !a.points.length || a.points.length>128 ||
      !a.points.every((p,i)=>Array.isArray(p) && p.length===2 && Number.isInteger(p[0]) &&
       Math.abs(p[0])<18000 && (!i || p[0]>a.points[i-1][0]) && validPoint(a.axis,p[1]))))
    fail('插入点必须按相对帧递增，且数值在属性范围内');
  const params=t.parameters;
  if (!Array.isArray(params) || params.length!==Object.keys(slots).length) fail('参数数量与动作不符');
  const used=new Set();
  for (const [slot,bounds] of Object.entries(slots)) {
   const p=params.find(p=>p?.id===a[slot]), simple=typeof bounds==='string';
   if (!p || !validId(p.id) || used.has(p.id) || !label(p.label)) fail('参数引用、名称或 ID 无效');
   used.add(p.id);
   exact(p,['id','label','type','default',...(simple?[]:['min','max','step'])]);
   if (p.type!==(simple?bounds:'number')) fail('参数类型与动作不符');
   if (!simple && (![p.min,p.max,p.step].every(Number.isSafeInteger) || p.min<bounds[0] ||
       p.max>bounds[1] || p.min>=p.max || p.step<=0 || (p.max-p.min)%p.step!==0)) fail('参数范围或步长无效');
  }
  checkValues(t,defaults(t));
  return t;
 }
 function preview(doc,selection,anchor,t,values) {
  try {
   check(t);
   checkValues(t,values);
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
   const center=get('useCenter')?get('center'):limits[axis][3];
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
  } catch (e) {return {error:e.message}}
 }
 return {builtins,check,defaults,checkValues,axesOf,preview};
})();
if(typeof module!=='undefined') module.exports=RiftTools;
