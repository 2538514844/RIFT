const test = require('node:test');
const assert = require('node:assert/strict');
const {seed,validate,at} = require('../ui/src/model.js');
const Tools = require('../ui/src/tool-engine.js');
const gentle = require('../examples/gentle.rift-tool.json');
const invalid = require('../examples/invalid.rift-tool.json');
const [move,scale,insert] = Tools.builtins;
const range = {clipId:4,start:27,end:61,axes:['x','scale']};
const preview = (tool, params, doc=seed(), selection=range, anchor=45) =>
  Tools.preview(doc,selection,anchor,tool,{...Tools.defaults(tool),...params});

test('内置工具和导入工具都必须声明可验证的参数、选区和写入权限',()=>{
  for (const tool of [...Tools.builtins,gentle]) assert.doesNotThrow(()=>Tools.check(tool));
  assert.throws(()=>Tools.check(invalid),/能力/);
  for (const change of [
    t=>t.schema='rift-tool/2', t=>t.id='__proto__', t=>t.name='<script>x</script>',
    t=>t.action.type='script', t=>t.action.code='run()', t=>t.selection='playhead',
    t=>t.action.axis='rot', t=>t.capabilities.push('write.scale'),t=>t.capabilities=['write.file'],
    t=>t.parameters[0].max=Infinity, t=>t.parameters[0].step=0,
    t=>t.parameters[0].default=31, t=>t.parameters[1].default='true',
    t=>t.parameters[0].id='constructor', t=>t.parameters[1].id='strength',
    t=>t.action.amount='fixed', t=>t.action.center='strength', t=>t.extra={script:'run()'}
  ]) {
    const t=structuredClone(gentle);change(t);
    assert.throws(()=>Tools.check(t),undefined,String(change));
  }
  for(const params of [{strength:NaN},{strength:100},{strength:51},{bad:0},{fixed:1}])
    assert.ok(preview(gentle,params).error);
});

test('声明式移动复用 0.2 选区，偏移必须在声明范围内',()=>{
  const doc=seed(), result=preview(move,{offset:-2},doc);
  assert.deepEqual(result.selection.frames,{x:[28,58],scale:[25,57]});
  assert.deepEqual(doc,seed());
  assert.ok(preview(move,{offset:-27}).error);
  assert.ok(preview(move,{offset:400}).error);
  assert.ok(preview(move,{offset:1.1}).error);
  assert.equal(preview(move,{offset:0}).changed,false);
});

test('按零基线减半，保留点的时间、其他属性和未选点，预览不累积',()=>{
  const doc=seed(), before=structuredClone(doc);
  const a=preview(gentle,{},doc), b=preview(gentle,{},doc);
  assert.deepEqual(a,b);
  assert.deepEqual(a.clip.keys.x,[[0,0],[30,-27.5],[60,24],[89,-24],[119,0]]);
  assert.deepEqual(a.clip.keys.scale,doc.clips[3].keys.scale);
  assert.deepEqual(doc,before);
  doc.clips[3].keys.x[1][1]=55;
  assert.equal(at(preview(scale,{},doc).clip,'x',30),27.5);
  assert.equal(preview(scale,{amount:100}).changed,false);
});

test('非零中心与精确选点，越界拒绝整组',()=>{
  const doc=seed(), selection={...range,frames:{x:[30],scale:[27,59]}};
  const result=preview(gentle,{fixed:true,pivot:15},doc,selection);
  assert.deepEqual(result.clip.keys.x,[[0,0],[30,-20],[60,48],[89,-24],[119,0]]);
  assert.equal(preview(gentle,{fixed:false,pivot:15}).clip.keys.x[1][1],-27.5);
  doc.clips[3].keys.x[1][1]=350;
  assert.ok(preview(scale,{amount:200},doc).error);
  assert.equal(doc.clips[3].keys.x[1][1],350);
});

test('播放头锚定：相对帧组可反向、不可覆盖原点，结果是普通工程数据',()=>{
  const doc=seed();
  const result=preview(insert,{reverse:true},doc);
  assert.deepEqual(result.clip.keys.x.slice(2,5),[[39,0],[45,-48],[51,0]]);
  assert.deepEqual(result.clip.keys.scale,doc.clips[3].keys.scale);
  assert.deepEqual(doc,seed());
  assert.ok(preview(insert,{},doc,range,1).error);
  assert.ok(preview(insert,{},doc,range,113).error);
  assert.ok(preview(insert,{},doc,range,36).error);
  doc.clips[3]=result.clip;
  const reopened=JSON.parse(JSON.stringify(doc));
  assert.ok(validate(reopened,[]));
  assert.equal(at(reopened.clips[3],'x',45),-48);
  assert.ok(preview(insert,{},doc).error);
  for(const points of [[],[[0,1],[0,2]],[[1,1],[0,2]],[[0.5,1]],[[0,Infinity]],[[0,401]]])
    assert.throws(()=>Tools.check({...insert,action:{...insert.action,points}}));
});

test('所有动作拒绝锁轨、片段不存在、非法能力，草稿不写工程',()=>{
  for (const t of Tools.builtins) {
    const doc=seed();doc.lock.fx=true;
    assert.match(preview(t,{},doc).error,/锁/);
    assert.ok(preview(t,{},seed(),{...range,clipId:999}).error);
    assert.ok(preview({...t,capabilities:[]},{}).error);
  }
});

test('导入的单轴移动与缩放工具只写声明轴，插入缩放围绕原尺寸计算',()=>{
  const onlyX={...move,capabilities:['write.x'],action:{...move.action,axes:['x']}};
  assert.ok(preview(onlyX,{offset:1}).error);
  assert.deepEqual(preview(onlyX,{offset:1},seed(),{...range,axes:['x']}).clip.keys.scale,seed().clips[3].keys.scale);
  const zoom={...scale,capabilities:['write.scale'],action:{...scale.action,axis:'scale'},
    parameters:[...scale.parameters.slice(0,2),{...scale.parameters[2],min:65,max:170,default:100}]};
  const res=preview(zoom,{amount:50});
  assert.equal(res.clip.keys.scale[1][1],110.5);
  assert.deepEqual(res.clip.keys.x,seed().clips[3].keys.x);
  const pulse={...insert,capabilities:['write.scale'],action:{...insert.action,axis:'scale',points:[[0,120],[6,100]]}};
  assert.equal(at(preview(pulse,{amount:50}).clip,'scale',45),110);
});
