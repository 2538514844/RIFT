const test=require('node:test');
const assert=require('node:assert/strict');
const engine=require('../ui/src/tool-engine.js');
const {create}=require('../ui/src/tool-runtime.js');
const {seed}=require('../ui/src/model.js');
const layers=require('../ui/src/layers.js');
const [move,scale,,flash]=engine.builtins;
const range={clipId:4,start:27,end:61,axes:['x']};
const stage=(host,doc,t=scale,s=range)=>host.stage(doc,s,45,t,engine.defaults(t));
test('公开草稿与原始选择、未改曲线、标题和背景工程完全分开',()=>{
 const host=create(),doc=seed(),s=structuredClone(range);
 const draft=stage(host,doc,scale,s);
 draft.clip.keys.scale[1][1]=100;
 draft.selection.frames.x.length=0;
 draft.clip.title='测试';draft.selection.axes.length=0;
 assert.deepEqual(doc,seed());
 assert.deepEqual(s,range);
 assert.equal(host.commit(doc,s,draft).clip.keys.scale[1][1],121);
 const marked=layers.register(seed(),8).doc,before=structuredClone(marked);
 const refs={clipId:4,maskId:1,markId:marked.marks[3].uid};
 const bg=stage(host,marked,flash,refs);
 bg.doc.clips[3].title='覆写';bg.doc.masks[0].asset=888;
 bg.doc.marks[3].start=5;bg.effect.d=20;
 assert.deepEqual(marked,before);
 const result=host.commit(marked,refs,bg);
 assert.equal(result.count,4);
 assert.deepEqual(result.doc.clips,before.clips)
});

test('被后一次预览替换或取消的草稿不能再提交，隐藏和锁定拒绝编辑',()=>{
 const host=create({singlePreview:true}),doc=seed(),a=stage(host,doc),b=stage(host,doc);
 assert.ok(host.commit(doc,range,a).error);
 assert.equal(host.commit(doc,range,b).clip.keys.x[1][1],-27.5);
 const stale=stage(host,doc);
 assert.ok(stage(host,doc,{...scale,capabilities:['write.scale']}).error);
 assert.ok(host.commit(doc,range,stale).error);
 const draft=stage(host,doc);doc.hide.fx=true;
 assert.match(host.commit(doc,range,draft).error,/显示/);
 assert.match(stage(host,doc).error,/显示/);
 doc.hide.fx=false;doc.lock.fx=true;
 assert.ok(stage(host,doc).error);
 doc.lock.fx=false;
 assert.equal(stage(host,doc).count,2)
});

test('宿主隔离计算异常和越权结果，失败后仍能正常预览和提交',()=>{
 const host=create(),doc=seed(),original=engine.preview;
 const faults=[
  ()=>{throw Error('模拟运算失败')},()=>{throw null},()=>undefined,
  r=>{r.clip.title='别的轨道';return r},
  r=>{r.clip.keys.scale=[[1,120]];return r},
  r=>{r.clip.keys.x=[[1,Infinity]];return r},
  r=>{r.clip.keys.x=[[999,10]];return r},
  r=>{r.clip.keys.x=[[1,20],[1,30]];return r},
  r=>{r.selection.clipId=5;return r}
 ];
 for(const fault of faults){
  const good=stage(host,doc);
  try{
   engine.preview=(...args)=>fault(original(...args));
   assert.ok(host.commit(doc,range,good).error);
   assert.ok(stage(host,doc).error)
  }finally{engine.preview=original}
  assert.deepEqual(doc,seed());
  assert.equal(host.commit(doc,range,stage(host,doc)).clip.keys.x[1][1],-27.5)
 }
 const marked=layers.register(seed(),8).doc;
 const refs={clipId:4,maskId:1,markId:marked.marks[3].uid};
 const valid=stage(host,marked,flash,refs);
 try{
  engine.preview=(...args)=>{
   const r=original(...args);
   r.doc.mute=true;
   return r
  };
  assert.ok(host.commit(marked,refs,valid).error)
 }finally{engine.preview=original}
 assert.equal(marked.mute,false);
 assert.ok(host.commit(marked,refs,stage(host,marked,flash,refs)).doc)
});

test('写入只限选中点，不能改同一轴的其他点、未勾选轴或闪色蒙版',()=>{
 const host=create(),doc=seed(),original=engine.preview;
 const marked=layers.register(doc,8).doc,refs={clipId:4,maskId:1,markId:marked.marks[3].uid};
 for(const [t,s,target,fault] of [
  [scale,range,doc,r=>r.clip.keys.x[0][1]=1],
  [scale,range,doc,r=>r.clip.keys.x.push([120,2])],
  [move,range,doc,r=>r.clip.keys.scale[0][1]=80],
  [scale,range,doc,r=>r.selection.frames.x=[2]],
  [flash,refs,marked,r=>r.effect.mask={kind:'image',maskId:1}],
  [flash,refs,marked,r=>r.effect.unexpected=true]
 ]){
  try{
   engine.preview=(...args)=>{const r=original(...args);fault(r);return r};
   const result=host.stage(target,s,45,t,t===move?{offset:-1}:engine.defaults(t));
   assert.ok(result.error)
  }finally{engine.preview=original}
 }
 assert.deepEqual(doc,seed())
});
