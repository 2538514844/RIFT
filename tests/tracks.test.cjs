const test=require('node:test');
const assert=require('node:assert/strict');
const {seed,at,cutClip,validate,span}=require('../ui/src/model.js');
const T=require('../ui/src/tracks.js');
const find=(doc,lane,id)=>T.items(doc).find(i=>i.lane===lane && i.id===id);
const move=(doc,item,start,bind=null)=>{
 const result=T.place(doc,item,start,bind);
 assert.ifError(result.error);
 return result;
};
test('旧工程文字与运镜默认绑定，独立移动沿用原长度、时间和内容',()=>{
 const doc=seed(), first=find(doc,'t',1), fx=find(doc,'fx',4);
 assert.equal(first.bind,1);
 assert.equal(fx.start,225);
 const title=move(doc,first,30);
 assert.equal(T.active(title.doc,'t',29),undefined);
 assert.equal(T.active(title.doc,'t',30).source.title,'夏夜漫游');
 assert.equal(T.active(title.doc,'t',119).bind,null);
 assert.equal(T.active(title.doc,'t',120),undefined);
 const shifted=move(title.doc,fx,240);
 assert.equal(T.active(shifted.doc,'fx',239),undefined);
 assert.equal(T.active(shifted.doc,'fx',359).id,shifted.item.id);
 for(let i=0;i<120;i++)assert.equal(at(T.active(shifted.doc,'fx',240+i).source,'scale',i),at(doc.clips[3],'scale',i));
 assert.equal(shifted.doc.clips[3].fx,'');
 assert.ok(validate(JSON.parse(JSON.stringify(shifted.doc)),[]));
 assert.deepEqual(doc,seed());
});
test('重排时绑定项跟随，独立项留在原时间，改绑保持原时间',()=>{
 const doc=seed();
 const text=move(doc,find(doc,'t',1),235,4);
 const music=move(text.doc,find(text.doc,'a',0),225,4);
 const result=T.reorder(music.doc,4,3);
 assert.ifError(result.error);
 assert.equal(find(result.doc,'t',text.item.id).start,160);
 assert.equal(find(result.doc,'fx',4).start,150);
 assert.equal(T.audioStart(result.doc),150);
 const detached=move(result.doc,find(result.doc,'t',text.item.id),160);
 const back=T.reorder(detached.doc,4,3);
 assert.equal(find(back.doc,'t',text.item.id).start,160);
 assert.equal(T.audioStart(back.doc),225);
 assert.ok(validate(back.doc,[]));
});
test('同轨碰撞、越界、锁轨、失效绑定都不会改工程',()=>{
 const doc=seed();
 const fx=find(doc,'fx',4);
 for(const [start,bind] of [[89,null],[286,null],[-1,null],[601,null],[240,500],[32.4,4]]) {
  assert.ok(T.place(doc,fx,start,bind).error);
 }
 assert.deepEqual(doc,seed());
 doc.lock.fx=true;
 assert.ok(T.place(doc,fx,240,null).error);
 assert.ok(T.reorder(doc,4,3).error);
 const free=move(seed(),fx,100);
 assert.ok(T.reorder(free.doc,1,2).error);
 assert.ok(validate(free.doc,[]));
});
test('音乐可提前或延后，绑定和分割保留实际时间',()=>{
 let doc=seed();
 doc=move(doc,find(doc,'a',0),-30).doc;
 assert.equal(T.audioStart(doc),-30);
 doc=move(doc,find(doc,'a',0),280,4).doc;
 const text=move(doc,find(doc,'t',1),280,4);
 doc=text.doc;
 cutClip(doc,270,90);
 assert.equal(T.audioStart(doc),280);
 assert.equal(find(doc,'a',0).bind,90);
 assert.equal(find(doc,'t',text.item.id).bind,90);
 assert.equal(find(doc,'t',text.item.id).start,280);
 assert.ok(validate(doc,[]));
});
test('删除画面移除其绑定项，独立项不被截断，音轨保留',()=>{
 const doc=seed();
 const text=move(doc,find(doc,'t',1),250,4);
 const music=move(text.doc,find(text.doc,'a',0),200,4);
 const result=T.removeVideo(music.doc,4);
 assert.equal(find(result.doc,'t',text.item.id),undefined);
 assert.equal(T.audioStart(result.doc),200);
 assert.equal(find(result.doc,'a',0).bind,null);
 assert.ok(validate(result.doc,[]));
 const tail=move(doc,find(doc,'t',8),585);
 assert.ok(T.removeVideo(tail.doc,4).error);
 assert.equal(span(tail.doc),720);
});
test('拒绝损坏的位置、重复 ID、异常字段和越界关键帧',()=>{
 const doc=seed(), free=move(doc,find(doc,'fx',4),240).doc;
 for(const edit of [p=>p.start=-1,p=>p.bind=99,p=>p.id=1,p=>p.lane='v',p=>p.d=20,p=>p.keys.x[1][1]=Infinity,p=>p.start=300]){
  const copy=structuredClone(free);
  edit(copy.parts[0]);
  assert.equal(validate(copy,[]),false);
 }
});
