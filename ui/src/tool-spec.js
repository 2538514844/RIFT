// Shared contract for tool files, presets, controls and execution.
const ToolSpec=(()=>{
 const node=typeof module!=='undefined';
 const limits=node?require('./model.js').PARAMS:PARAMS;
 const layers=node?require('./layers.js'):Layers;
 const schema='rift-tool/1',presetSchema='rift-preset/2',legacyPreset='rift-preset/1',maxBytes=64*1024;
 const fail=message=>{throw Error(message)};
 const validId=id=>typeof id==='string'&&/^[a-z][a-zA-Z0-9_-]{0,47}$/.test(id)&&!(id in Object.prototype);
 const label=s=>typeof s==='string'&&s.trim()&&s.length<=32&&!/[<>\x00-\x1f]/.test(s);
 function exact(obj,fields){
  if(!obj||Object.getPrototypeOf(obj)!==Object.prototype||
    Object.keys(obj).length!==fields.length||fields.some(k=>!Object.hasOwn(obj,k)))
   fail('缺少必要字段或包含未支持的字段')
 }
 const number=(min,max,unit)=>({type:'number',min,max,unit});
 const flag={type:'boolean'},amount=number(0,400,'%');
 function curve(axis,name){
  const [,min,max,center,unit]=limits[axis];
  return {name,capability:'write.'+axis,center,...number(min,max,unit)}
 }
 const axes={
  x:curve('x','横移'),scale:curve('scale','缩放'),y:curve('y','纵移'),
  rot:curve('rot','旋转'),opacity:curve('opacity','不透明度'),
  background:{name:'背景',capability:'write.background',...number(1,layers.maxDuration,'帧')}
 };
 const curves=Object.keys(axes).filter(k=>axes[k].center!==undefined);
 const actions={
  move:{selection:'keys',fields:['axes'],slots:{offset:number(-18000,18000,'帧')}},
  scale:{selection:'keys',fields:['axis'],slots:{amount},optional:{useCenter:flag,center:'axis'}},
  insert:{selection:'playhead',fields:['axis','points'],slots:{amount},optional:{reverse:flag}},
  background:{selection:'subject',fields:[],slots:{duration:axes.background,color:{type:'color'}}}
 };
 function checkHeader(t,version,fields){
  exact(t,['schema','id','name','selection','capabilities',...fields]);
  if(t.schema!==version||!validId(t.id)||!label(t.name))fail('工具版本、ID 或名称无效')
 }
 function checkCapabilities(t,keys){
  const caps=t.capabilities;
  if(!Array.isArray(caps)||!keys.length||keys.length!==caps.length||new Set(keys).size!==keys.length||
    !keys.every(k=>Object.hasOwn(axes,k)&&caps.includes(axes[k].capability)))
   fail('工具能力与写入的属性不匹配')
 }
 const axesOf=t=>t.action.type==='background'?['background']:t.action.type==='move'?t.action.axes:[t.action.axis];
 const validPoint=(axis,v)=>Number.isFinite(v)&&v>=axes[axis].min&&v<=axes[axis].max;
 function valueOK(p,v){
  if(p.type==='color')return layers.validColor(v);
  if(p.type==='boolean')return typeof v==='boolean';
  return p.type==='number'&&v>=p.min&&v<=p.max&&(p.step==='any'?Number.isFinite(v):Number.isSafeInteger(v)&&(v-p.min)%p.step===0)
 }
 function checkValue(p,v){
  if(valueOK(p,v))return;
  const help=p.type==='number'?p.min+' 至 '+p.max+(p.step==='any'?'':'，步长 '+p.step):p.type==='color'?'#RRGGBB 颜色':'开关值';
  fail('请检查「'+p.label+'」'+help)
 }
 function checkParameter(p,rule){
  if(!validId(p?.id)||!label(p.label))fail('参数引用、名称或 ID 无效');
  const numeric=rule.type==='number';
  exact(p,['id','label','type','default',...(numeric?['min','max','step']:[])]);
  if(p.type!==rule.type)fail('参数类型与动作不符');
  if(numeric&&(![p.min,p.max,p.step].every(Number.isSafeInteger)||p.min<rule.min||p.max>rule.max||
     p.min>=p.max||p.step<=0||(p.max-p.min)%p.step!==0))fail('参数范围或步长无效');
  checkValue(p,p.default)
 }
 const defaults=t=>Object.fromEntries(t.parameters.map(p=>[p.id,p.default]));
 function checkValues(t,values){
  exact(values,t.parameters.map(p=>p.id));
  for(const p of t.parameters)checkValue(p,values[p.id])
 }
 function checkPreset(t,p,binding){
  const legacy=p?.schema===legacyPreset;
  if(!legacy&&p?.schema!==presetSchema)fail('不支持这个预设版本');
  exact(p,['schema','tool','name','values',...(legacy?[]:['binding'])]);
  if(!label(p.name))fail('预设名称或格式无效');
  if(!t||t.id!==p.tool)fail('请先导入预设对应的工具');
  if(!legacy&&(!binding||JSON.stringify(p.binding)!==JSON.stringify(binding)))
   fail('预设对应的工具动作已经变化，请使用原版本');
  checkValues(t,p.values);
  return p
 }
 function slotsOf(a,rule){
  const optional=Object.keys(rule.optional||{}).some(k=>Object.hasOwn(a,k));
  return optional?{...rule.slots,...rule.optional}:rule.slots
 }
 function check(t){
  checkHeader(t,schema,['parameters','action']);
  const a=t.action;
  if(typeof a?.type!=='string'||!Object.hasOwn(actions,a.type))fail('未知工具动作');
  const rule=actions[a.type],slots=slotsOf(a,rule);
  exact(a,['type',...rule.fields,...Object.keys(slots)]);
  if(t.selection!==rule.selection)fail('选区类型不适用于该动作');
  const keys=axesOf(t);
  if(!Array.isArray(keys)||a.type!=='background'&&!keys.every(k=>curves.includes(k)))fail('无效的工具属性');
  checkCapabilities(t,keys);
  if(a.type==='insert'&&(!Array.isArray(a.points)||!a.points.length||a.points.length>128||
    !a.points.every((p,i)=>Array.isArray(p)&&p.length===2&&Number.isInteger(p[0])&&
     Math.abs(p[0])<18000&&(!i||p[0]>a.points[i-1][0])&&validPoint(a.axis,p[1]))))
   fail('插入点必须按相对帧递增，且数值在属性范围内');
  const params=t.parameters;
  if(!Array.isArray(params)||params.length!==Object.keys(slots).length)fail('参数数量与动作不符');
  const used=new Set();
  for(const [slot,bounds] of Object.entries(slots)){
   const p=params.find(p=>p?.id===a[slot]);
   if(!p||used.has(p.id))fail('参数引用或 ID 无效');
   checkParameter(p,bounds==='axis'?axes[a.axis]:bounds);
   used.add(p.id)
  }
  return t
 }
 // Controls preserve declaration order even when IDs differ from action slots.
 function controls(t){
  const a=t.action,slots=slotsOf(a,actions[a.type]);
  return t.parameters.map(p=>{
   const slot=Object.keys(slots).find(k=>a[k]===p.id);
   const rule=slots[slot]==='axis'?axes[a.axis]:slots[slot];
   return {...p,slot,unit:rule.unit||'',when:slot==='center'?a.useCenter:undefined}
  })
 }
 return {schema,presetSchema,legacyPreset,maxBytes,axes,curves,actions,check,controls,defaults,checkValues,checkPreset,
  axesOf,validPoint,valueOK,checkParameter,checkHeader,checkCapabilities,validId,label,exact,fail}
})();
if(typeof module!=='undefined')module.exports=ToolSpec;
