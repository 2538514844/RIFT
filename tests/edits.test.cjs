const test=require('node:test');
const assert=require('node:assert/strict');
const {seed,span,locate,validate,at}=require('../ui/src/model.js');
const T=require('../ui/src/tracks.js');
const E=require('../ui/src/edit-model.js');
const asset={name:'clock',kind:'video',type:'video/mp4',frames:360,bytes:1000};
const assets=Array(8).fill({kind:'image'}).concat(asset);
const ref={lane:'v',id:4};
function project(){
 const doc=seed();doc.schema='rift-ui/0.5';
 Object.assign(doc.clips[3],{asset:8,sourceIn:40});return doc
}
test('主画面双边修剪保留入点与切点取样，主轨合拢、支持向外恢复',()=>{
 const original=project();
 const {doc,item}=E.trim(original,ref,15,-5,assets);
 assert.deepEqual(original,project());assert.ok(validate(doc,[asset]));
 assert.equal(span(doc),700);
 assert.equal(item.source.sourceIn,55);assert.equal(item.d,100);
 assert.equal(locate(doc,325).c.id,5);
 for(const axis of ['x','scale']){
  assert.equal(at(item.source,axis,0),at(original.clips[3],axis,15));
  assert.equal(at(item.source,axis,99),at(original.clips[3],axis,114))
 }
 assert.equal(E.trim(doc,ref,-15,5,assets).item.source.sourceIn,40);
 for(const [a,b] of [[-41,0],[0,201],[118,0],[1.2,0]])assert.ok(E.trim(original,ref,a,b,assets).error);
 original.lock.fx=true;assert.ok(E.trim(original,ref,1,0,assets).error)
});
test('叠画独立、绑定、分割、重排与边缘冲突',()=>{
 const {doc,item}=E.add(project(),assets,8,'ov',225);
 assert.equal(item.d,360);assert.ok(validate(doc,[asset]));
 assert.ok(E.add(doc,assets,8,'ov',230).error);
 const trim=E.trim(doc,item,15,-245,assets);
 const link=T.place(trim.doc,item,240,4);
 assert.equal(link.item.source.sourceIn,15);assert.equal(link.item.bind,4);
 const split=E.splitPart(link.doc,item,270);
 assert.equal(split.item.source.sourceIn,45);assert.equal(split.item.start,270);
 const moved=T.reorder(split.doc,4,3);
 assert.equal(E.item(moved.doc,split.item).start,195);
 assert.ok(validate(moved.doc,[asset]));
 assert.ok(T.place(moved.doc,split.item,180).error);
 const end=E.add(doc,assets,7,'ov',700);assert.equal(end.item.d,20);
 end.doc.lock.ov=true;
 assert.ok(E.trim(end.doc,end.item,1,0,assets).error);
 assert.ok(T.place(end.doc,end.item,600).error);
 assert.ok(E.splitPart(end.doc,end.item,710).error);
 assert.ok(E.add(end.doc,assets,7,'ov',600).error)
});
test('修剪绑定标题和运镜不会更改主片段长度，吸附同时考虑手工标记和尾边',()=>{
 const p=project(),title=E.trim(p,{lane:'t',id:1},2,-5,assets);
 assert.equal(title.item.start,2);assert.equal(title.item.d,83);assert.equal(span(title.doc),720);
 const fx=E.trim(title.doc,{lane:'fx',id:4},4,-9,assets);
 assert.ok(validate(fx.doc,[asset]));assert.equal(fx.item.d,107);
 p.marks.push(252);
 assert.equal(E.snapTo(p,253,2),252);
 assert.equal(E.snapTo(p,242,2,null,11),241);
 assert.equal(E.snapTo(p,243,1),243)
});
test('快速命中与完整时间轴对所有帧等价，包括旧工程和脱离画面的运镜',()=>{
 const base=project();
 const fx=T.place(base,{lane:'fx',id:4},240).doc;
 const text=T.place(fx,{lane:'t',id:1},90,2).doc;
 const doc=E.add(text,assets,8,'ov',100).doc;
 for(const p of [base,doc]){
  const all=T.items(p);
  for(const lane of ['t','fx','ov','a1'])for(let i=0;i<span(p);i++){
   const expected=all.find(c=>c.lane===lane&&i>=c.start&&i<c.start+c.d);
   assert.deepEqual(T.active(p,lane,i),expected)
  }
 }
});
