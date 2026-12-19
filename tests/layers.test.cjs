const test=require('node:test');
const assert=require('node:assert/strict');
const Tools=require('../ui/src/tool-engine.js');
const {seed,cutClip,validate}=require('../ui/src/model.js');
const T=require('../ui/src/tracks.js');
const L=require('../ui/src/layers.js');
const tool=require('../examples/flash.rift-tool.json');
const assets=[{name:'mask',src:'data:image/png;base64,QQ=='}];
function setup(){
 const doc=L.register(seed(),8).doc;
 const refs={clipId:4,maskId:1,markId:doc.marks[3].uid};
 return {doc,refs}
}
const run=(doc,refs,values=Tools.defaults(tool))=>Tools.preview(doc,refs,0,tool,values);
test('声明式闪色只写背景，旧标记升级后 ID 随移动保留；丢失目标或越权整次拒绝',()=>{
 const {doc,refs}=setup(),before=structuredClone(doc);
 const draft=run(doc,refs);
 assert.equal(draft.start,285);assert.equal(draft.count,4);
 assert.deepEqual(doc,before);assert.ok(validate(draft.doc,assets));
 assert.equal(draft.doc.masks,doc.masks);assert.equal(draft.doc.clips,doc.clips);
 for(const patch of [{clipId:1},{clipId:0},{maskId:88},{markId:100}])assert.ok(run(doc,{...refs,...patch}).error);
 for(const patch of [{color:'#fff'},{color:'url(text)'},{duration:16},{duration:0}]){
  assert.ok(run(doc,refs,{...Tools.defaults(tool),...patch}).error)
 }
 assert.throws(()=>Tools.check({...tool,capabilities:['write.x']}),/能力/);
 const moved=T.place(draft.doc,{lane:'m',id:3},286);
 assert.equal(L.resolve(moved.doc,T.starts(moved.doc).map)[0].start,286);
 assert.ok(T.place(draft.doc,{lane:'m',id:3},344).error);
 assert.equal(run(moved.doc,refs).changed,false);
 moved.doc.lock.fx=true;assert.ok(T.place(moved.doc,{lane:'m',id:3},287).error);
 assert.match(run(moved.doc,refs).error,/锁/);
});
test('闪色边界分割、删除、冲突与错误引用',()=>{
 const seedData=setup(),{doc}=run(seedData.doc,seedData.refs);
 const before=structuredClone(doc);
 assert.equal(cutClip(doc,287,100),false);
 assert.deepEqual(doc,before);
 cutClip(doc,285,100);
 assert.equal(doc.flashes[0].clipId,100);
 assert.ok(validate(doc,assets));
 const extra=structuredClone(doc);
 extra.marks.push({uid:99,start:286,bind:null});
 assert.match(run(extra,{clipId:100,maskId:1,markId:99}).error,/重叠/);
 for(const edit of [d=>d.flashes[0].markId=10,d=>d.flashes[0].maskId=400,d=>d.flashes[0].color='script',d=>d.masks[0].asset=9,d=>d.masks.push(d.masks[0]),d=>d.flashes[0].clipId=4]){
  const broken=structuredClone(doc);edit(broken);assert.equal(validate(broken,assets),false)
 }
 L.removeMark(doc,3);assert.equal(doc.flashes.length,0);assert.ok(validate(doc,assets))
});
