const test=require('node:test');
const assert=require('node:assert/strict');
const Tools=require('../ui/src/tool-engine.js'),Runtime=require('../ui/src/tool-runtime.js');
const {seed,validate}=require('../ui/src/model.js');
const T=require('../ui/src/tracks.js'),L=require('../ui/src/layers.js');
const gentle=require('../examples/gentle.rift-tool.json');
const selection=()=>({clipId:4,start:27,end:61,axes:['x']});
const stage=(host,d,s)=>host.stage(d,s,45,gentle,Tools.defaults(gentle));
test('稳定宿主接口 · 预览与应用分开，公开草稿不能改变最终结果，一次消费',()=>{
 const d=seed(),s=selection(),host=Runtime.create(),draft=stage(host,d,s);
 assert.equal(Runtime.schema,'rift-host/1');assert.equal(draft.clip.keys.x[1][1],-27.5);
 draft.clip.keys.x[1][1]=100;draft.clip.title='无权限';
 assert.deepEqual(seed(),d);
 const next=host.commit(d,s,draft);
 assert.equal(next.doc.clips[3].keys.x[1][1],-27.5);assert.equal(next.doc.clips[3].title,'');
 assert.ok(validate(next.doc,[]));assert.deepEqual(seed(),d);
 assert.ok(host.commit(d,s,draft).error);
 const discarded=stage(host,d,s);host.discard(discarded);assert.ok(host.commit(d,s,discarded).error);
 assert.ok(host.commit(d,s,{clip:d.clips[3]}).error)
});
test('面板切换、选区变更、原地编辑、换工程和锁轨均使旧草稿失效',()=>{
 for(const edit of [(d,s)=>{s.clipId=5},(d,s)=>{s.start=28},d=>{d.clips[3].keys.x[1][1]=0},
  d=>{d.clips[3]=structuredClone(d.clips[3])},d=>{d.lock.fx=true},d=>{d.clips[2].d--}]){
  const host=Runtime.create(),d=seed(),s=selection(),draft=stage(host,d,s);
  edit(d,s);const before=structuredClone(d);
  assert.ok(host.commit(d,s,draft).error);assert.deepEqual(d,before)
 }
 const host=Runtime.create(),d=seed(),s=selection(),draft=stage(host,d,s);
 assert.ok(host.commit(seed(),s,draft).error);
 assert.ok(Runtime.create().commit(d,s,draft).error)
});
test('独立运镜不混进主画面列表，禁止相交的写入',()=>{
 const host=Runtime.create(),s=selection();
 const {doc,item}=T.place(seed(),{lane:'fx',id:4},240,null);
 assert.ok(stage(host,doc,s).error);
 s.clipId=item.id;
 const result=host.commit(doc,s,stage(host,doc,s));
 assert.ok(validate(result.doc,[]));assert.equal(result.doc.parts[0].keys.x[1][1],-27.5);
 assert.equal(result.doc.clips.length,8);assert.deepEqual(result.doc.clips[3].keys,{});
 assert.equal(doc.parts[0].keys.x[1][1],-55)
});
test('背景工具检查画面、标记、蒙版、锁和权限，拒绝旧引用',()=>{
 const host=Runtime.create(),d=L.register(seed(),8).doc;
 const s={clipId:4,maskId:1,markId:d.marks[3].uid},tool=Tools.builtins[3];
 const preview=()=>host.stage(d,s,0,tool,Tools.defaults(tool));
 const draft=preview();assert.equal(draft.start,285);
 d.marks[3].start++;assert.ok(host.commit(d,s,draft).error);assert.equal(d.flashes,undefined);
 assert.equal(host.commit(d,s,preview()).start,286);
 d.hide.fx=true;assert.ok(preview().error)
});
