const test=require('node:test');
const assert=require('node:assert/strict');
const VM=require('../ui/src/video-matte.js');
const M=require('../ui/src/mask.js');
const sample=(n,state,runs)=>[n,state,runs.length?93:0,VM.pack(runs)];
const a=sample(4,'anchor',[8,19,90,3,1558,48]);
const b=sample(6,'review',[20,132,410,3]);
const c=sample(8,'lost',[]);
const d=sample(10,'found',[410,5,65435,100]);
const track={v:2,w:256,h:256,samples:[a,b,c,d]};
test('源帧轮廓压缩、重映射与遮挡空帧',()=>{
 assert.ok(VM.valid(track));
 assert.deepEqual(VM.region(track,4).runs,[8,19,90,3,1558,48]);
 assert.deepEqual(VM.region(track,5).runs,VM.region(track,4).runs);
 assert.deepEqual(VM.region(track,6).runs,[20,132,410,3]);
 for(const n of [0,3,7,8,9,11])assert.deepEqual(VM.region(track,n).runs,[]);
 assert.deepEqual(VM.region(track,10).runs,[410,5,65435,100]);
 assert.deepEqual(VM.region({v:2,w:256,h:256,samples:[a,[22,...d.slice(1)]]},12).runs,[]);
 const mask={...M.create('polygon'),region:VM.region(track,4),track};
 assert.ok(M.valid(mask,{},new Set()));
 assert.equal(M.valid({...mask,kind:'rect',points:undefined},{},new Set()),false);
 assert.equal(M.withoutTrack(mask).track,undefined)
});
test('双向重算到相邻手动帧为止，重复源帧只更新一次，其他帧和旧对象保留',()=>{
 const copy=structuredClone(track);
 const change=sample(8,'anchor',[40,50,510,20]);
 const hidden=sample(12,'hidden',[]);
 const next=VM.replace(track,[change,hidden]);
 assert.deepEqual(track,copy);
 assert.deepEqual(next.samples,[a,b,change,d,hidden]);
 assert.deepEqual(VM.interval(next,8,[18,12,10,9,8,7,6,6,5,4,0]),[[9,10],[7,6,5]]);
 assert.deepEqual(VM.interval(next,10,[12,11,10,9,7]),[[11],[9]]);
 assert.equal(VM.at(next,12)[1],'hidden');
 assert.equal(VM.valid(next),true)
});
test('拒绝不规范压缩、超界源帧、隐藏帧残留、未知属性及损坏数据',()=>{
 for(const bad of [{w:0},{v:1},{h:1025},{script:'x'},{samples:[d,a]},{samples:[a,a]},{samples:[]},
  ...[[36000,'lost',0,''],[0,'hidden',0,'BA'],[0,'anchor',100,''],[0,'auto',120,'AB'],[2,'invalid',0,'AB'],
   [0,'lost',0,'AB'],[2,'auto',90,'AAAA'],[2,'auto',90,'gAB'],[5,'auto',90,'_'],[0,'review',33,'ABC'],
   [0,'auto',0,'script()'],[1,'review',0,'A雪'],sample(5,'anchor',[65535,2])].map(s=>({samples:[s]}))])
  assert.equal(VM.valid({...track,...bad}),false,JSON.stringify(bad))
});
