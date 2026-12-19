const test=require('node:test');
const assert=require('node:assert/strict');
const tools=require('../ui/src/tool-engine.js'),group=require('../ui/src/tool-group.js');
const {seed,validate}=require('../ui/src/model.js');
const {create}=require('../ui/src/tool-runtime.js');
const tracks=require('../ui/src/tracks.js');
const sample=require('../examples/smooth-sync.rift-tool.json');
const [move,scale,insert,flash]=tools.builtins;
const range={clipId:4,start:27,end:61,axes:['x','scale']};
const stage=(host,doc,t=sample,values={},s=range)=>host.stage(doc,s,45,t,{...tools.defaults(t),...values});
const compose=(...steps)=>group.create('group','试用',steps);

test('内置示例与文件一致，三步累计效果等于逐步提交，草稿可取消，结果可保存重开',()=>{
 const host=create(),doc=seed();
 assert.deepEqual(tools.sample(),sample);
 assert.deepEqual(tools.defaults(sample),{'s1-strength':50,'s2-strength':50,'s3-offset':-2});
 assert.deepEqual(tools.controls(sample).map(p=>p.unit),['%','%','帧']);
 const draft=stage(host,doc);
 assert.equal(draft.count,4);
 let current=doc;
 for(const [i,t] of group.leaves(sample).entries()){
  const s={...range,axes:tools.axesOf(t)};
  const result=host.commit(current,s,stage(host,current,t,{},s));
  current=result.doc;
  assert.deepEqual(draft.steps[i].clip,current.clips[3]);
  assert.deepEqual(doc,seed())
 }
 assert.deepEqual(draft.selection.frames,{x:[28,58],scale:[25,57]});
 host.discard(draft);
 assert.ok(host.commit(doc,range,draft).error);
 const result=host.commit(doc,range,stage(host,doc));
 assert.deepEqual(result.doc,current);
 assert.deepEqual(result.clip.keys.x,[[0,0],[28,-27.5],[58,24],[89,-24],[119,0]]);
 assert.deepEqual(result.clip.keys.scale,[[0,104],[25,110.5],[57,104],[89,117],[119,104]]);
 assert.ok(validate(JSON.parse(JSON.stringify(result.doc)),[]));
 assert.equal(result.doc.schema,doc.schema);
 assert.deepEqual(doc,seed())
});

test('双轴选区按点跟随，单轴移动不误带另一轴，也不吸入新点',()=>{
 const doc=seed(),host=create();
 const onlyX={...move,capabilities:['write.x'],action:{...move.action,axes:['x']}};
 const zoom=sample.steps[0].steps[1];
 const t=compose(onlyX,zoom,move,scale);
 const s={...range,frames:{x:[30],scale:[59]}};
 const draft=stage(host,doc,t,{'s1-offset':-10,'s3-offset':2},s);
 assert.deepEqual(draft.selection.frames,{x:[22],scale:[61]});
 assert.deepEqual(draft.clip.keys.x,[[0,0],[22,-27.5],[60,48],[89,-24],[119,0]]);
 assert.deepEqual(draft.clip.keys.scale,[[0,104],[27,121],[61,104],[89,117],[119,104]]);
 assert.ok(validate(host.commit(doc,s,draft).doc,[]));
 const detached=tracks.place(doc,{lane:'fx',id:4},240,null);
 const target={...range,clipId:detached.item.id};
 const result=host.commit(detached.doc,target,stage(host,detached.doc,sample,{},target));
 assert.ok(validate(result.doc,[]));
 assert.equal(result.doc.parts[0].keys.x[1][1],-27.5);
 assert.equal(result.doc.clips.length,8)
});

test('锚点插入、嵌套复用和开关独立，后续仅处理新插入点',()=>{
 const host=create(),doc=seed(),s={clipId:4};
 const t=group.create('pulse-pair','左右轻晃',[compose(insert,scale),scale]);
 const values={'s1-reverse':true,'s2-useCenter':true,'s2-center':10,'s3-amount':200};
 const draft=stage(host,doc,t,values,s);
 assert.deepEqual(draft.clip.keys.x.slice(2,5),[[39,10],[45,-38],[51,10]]);
 assert.deepEqual(draft.clip.keys.x[1],[30,-55]);
 assert.equal(draft.count,3);
 assert.deepEqual(draft.selection.frames,{x:[39,45,51]});
 assert.deepEqual(tools.controls(t).filter(p=>p.when).map(p=>p.when),['s2-useCenter','s3-useCenter']);
 const preset={schema:'rift-preset/1',name:'反向轻晃',tool:t.id,values:{...tools.defaults(t),...values}};
 tools.checkPreset(t,preset);
 const configured=group.withDefaults(t,preset.values);
 assert.deepEqual(tools.defaults(tools.check(configured)),preset.values);
 assert.equal(tools.defaults(t)['s1-reverse'],false);
 assert.deepEqual(stage(host,doc,configured,{},s).clip,draft.clip);
 const result=host.commit(doc,s,draft);
 assert.ok(validate(result.doc,[]));
 assert.ok(stage(host,result.doc,t,values,s).error);
 assert.deepEqual(doc,seed())
});

test('中途碰撞、非法数值、锁、选区失效和相反移动不写任何一步',()=>{
 const host=create(),doc=seed();
 const fail=(t,values,match)=>{
  const result=stage(host,doc,t,values);
  assert.match(result.error,match);
  assert.equal(result.steps,undefined);
  assert.ok(host.commit(doc,range,result).error)
 };
 fail(compose(move,move,scale),{'s1-offset':-1,'s2-offset':-26},/第 2 步.*未选点/);
 fail(compose(scale,move),{'s2-offset':120},/第 2 步.*范围/);
 fail(sample,{'s3-offset':1.5},/步长/);
 const zero=stage(host,doc,compose(move,move),{'s1-offset':-2,'s2-offset':2});
 assert.equal(zero.changed,false);
 assert.ok(host.commit(doc,range,zero).error);
 const draft=stage(host,doc);
 assert.ok(host.commit(doc,{...range,start:28},draft).error);
 assert.deepEqual(doc,seed());
 doc.lock.fx=true;fail(sample,{},/锁/)
});

test('不同层级的权限、选区、循环和规模限制独立检查',()=>{
 const nested=group.create('level3','三层',[sample,scale]);
 assert.doesNotThrow(()=>tools.check(nested));
 assert.throws(()=>compose(nested,move),/3 层/);
 assert.throws(()=>compose(scale,insert),/开头/);
 assert.throws(()=>compose(insert,move),/曲线/);
 assert.throws(()=>compose(move,flash),/蒙版/);
 assert.throws(()=>compose(scale),/2 到 8/);
 assert.throws(()=>compose(sample,...Array(6).fill(move)),/8 步/);
 assert.equal(tools.controls(compose(...Array(8).fill(scale))).length,24);
 const cycle=structuredClone(sample);cycle.steps.push(cycle);
 assert.throws(()=>tools.check(cycle),/循环/);
 for(const change of [t=>t.capabilities.pop(),t=>t.steps[0].capabilities.push('write.background'),
  t=>t.steps[0].steps[1].capabilities=['write.x'],t=>t.steps[1].action.axes=['x','rot'],
  t=>t.steps[0].steps[1].schema='rift-tool/2',t=>t.steps[0].schema='rift-group/2',
  t=>t.steps[0].steps[1].action.code='test',t=>t.steps[0].parameters=[],t=>t.selection='playhead',
  t=>t.steps[0].id=t.id,t=>t.steps[1].action.offset='missing']){
  const t=structuredClone(sample);change(t);assert.throws(()=>tools.check(t))
 }
});

test('同一工具出现两次时各自的预设不会被覆盖，组合保存前后行为相同',()=>{
 const pair=compose(scale,scale);
 const params={...tools.defaults(pair),'s1-amount':30,'s2-amount':80};
 const nested=group.withDefaults(pair,params);
 assert.deepEqual(tools.defaults(nested),params);
 assert.deepEqual(tools.defaults(JSON.parse(JSON.stringify(nested))),params);
 assert.notEqual(nested.steps[0],nested.steps[1]);
 assert.equal(tools.defaults(pair)['s1-amount'],50);
 assert.equal(scale.parameters[0].default,50);
 const d=seed(),r=stage(create(),d,nested,{},{...range,axes:['x']});
 assert.equal(r.clip.keys.x[1][1],-13.2)
});
