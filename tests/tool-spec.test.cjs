const test=require('node:test');
const assert=require('node:assert/strict');
const spec=require('../ui/src/tool-spec.js'),tools=require('../ui/src/tool-engine.js');
const {PARAMS,seed}=require('../ui/src/model.js');
const layers=require('../ui/src/layers.js');
const pan=require('../examples/gentle.rift-tool.json');
const flash=require('../examples/flash.rift-tool.json');
const range={clipId:4,start:27,end:61,axes:['x']};
const preset=(t,values)=>({schema:'rift-preset/1',name:'测试',tool:t.id,values});

test('四类动作与工程共用属性边界，面板按声明顺序和槽位显示单位',()=>{
 for(const key of spec.curves){
  const [,min,max,center,unit]=PARAMS[key];
  const a=spec.axes[key];
  assert.deepEqual([a.min,a.max,a.center,a.unit],[min,max,center,unit]);
  assert.equal(a.capability,'write.'+key)
 }
 assert.equal(spec.axes.background.max,layers.maxDuration);
 for(const t of [...tools.builtins,pan,flash]){
  const tool=structuredClone(t);tool.parameters.reverse();
  tools.check(tool);
  assert.equal(spec.actions[t.action.type].selection,t.selection);
  const fields=tools.controls(tool);
  assert.deepEqual(fields.map(p=>p.id),tool.parameters.map(p=>p.id));
  for(const p of fields){
   assert.equal(tool.action[p.slot],p.id);
   assert.equal(p.unit,({offset:'帧',duration:'帧',amount:'%',center:'px'})[p.slot]||'');
   assert.equal(p.when,p.slot==='center'?tool.action.useCenter:undefined);
   const v=tools.defaults(tool);
   assert.equal(p.default,v[p.id]);
   for(const value of p.type==='number'?[p.min,p.max]:p.type==='boolean'?[true,false]:['#fedCBA','#000000']){
    const next={...v,[p.id]:value};
    assert.doesNotThrow(()=>tools.checkValues(tool,next));
    assert.deepEqual(tools.checkPreset(tool,preset(tool,next)).values,next)
   }
  }
 }
 const zoom=structuredClone(pan);
 zoom.capabilities=['write.scale'];zoom.action.axis='scale';
 Object.assign(zoom.parameters[2],{min:65,max:170,default:100});
 assert.equal(tools.controls(tools.check(zoom))[2].unit,'%');
 zoom.parameters[2].max=171;
 assert.throws(()=>tools.check(zoom),/范围/)
});

test('输入、默认值与预设拒绝相同的非法值，不接受多余字段或错误版本',()=>{
 const doc=seed();
 for(const [t,id,bad] of [[pan,'strength',[9,91,51,NaN,Infinity,'50',false,null,25.5]],
   [pan,'fixed',[0,1,'true',null]],[flash,'color',['red','#fff','#00000000',0,null]]]){
  for(const value of bad){
   const values={...tools.defaults(t),[id]:value};
   const def=structuredClone(t);def.parameters.find(p=>p.id===id).default=value;
   assert.throws(()=>tools.check(def));
   assert.throws(()=>tools.checkValues(t,values));
   assert.throws(()=>tools.checkPreset(t,preset(t,values)));
   assert.ok(tools.preview(doc,range,45,t,values).error);
  }
 }
 const p=preset(pan,tools.defaults(pan));
 for(const change of [{script:''},{name:' '},{name:'a\nb'},{schema:'rift-preset/2'},{tool:'other'},{values:{}},
  {values:{...p.values,extra:1}}])assert.throws(()=>tools.checkPreset(pan,{...p,...change}));
 assert.deepEqual(doc,seed())
});

test('动作、默认值和能力精确匹配，非零下限按步长计算，背景接受不同参数名',()=>{
 const tool=structuredClone(flash);
 Object.assign(tool.parameters[0],{id:'frames',min:1,max:15,step:2,default:3});
 tool.action.duration='frames';tool.parameters.reverse();
 tools.check(tool);
 const doc=layers.register(seed(),8).doc,refs={clipId:4,maskId:1,markId:doc.marks[3].uid};
 for(const n of [1,3,15,4,0,16]){
  const values={...tools.defaults(tool),frames:n},result=tools.preview(doc,refs,0,tool,values);
  if([1,3,15].includes(n)){
   assert.equal(result.effect.d,n);
   assert.equal(tools.checkPreset(tool,preset(tool,values)).values.frames,n)
  }else{
   assert.match(result.error,/步长/);
   assert.throws(()=>tools.checkPreset(tool,preset(tool,values)),/步长/)
  }
 }
 for(const change of [t=>t.action.type='constructor',t=>t.action.type=['background'],
  t=>t.capabilities.push('write.background'),t=>t.action.duration=t.action.color,
  t=>t.parameters[0].min=1,t=>t.parameters[1].step=-2,t=>t.parameters[1].max=16]){
  const def=structuredClone(tool);change(def);
  assert.throws(()=>tools.check(def))
 }
});
