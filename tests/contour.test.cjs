const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../ui/src/model.js'),E=require('../ui/src/edit-model.js'),T=require('../ui/src/tracks.js');
const L=require('../ui/src/layers.js'),Mask=L.masks;
function sample(){
 const d=M.seed();d.schema=L.version;
 const a={...Mask.create('polygon'),expand:3,points:[[.3,.3],[.7,.3],[.8,.7],[.3,.7]],
  strokes:[{size:54,erase:true,points:[[.5,.5],[.55,.55]]}]};
 const b=Mask.key({...Mask.key(a,0),x:50,points:a.points.map(([x,y])=>[x-.2,y])},100);
 d.clips[3].mask=b;
 return d
}
test('多边形点、画笔与形状帧的校验、插值、分割和裁剪',()=>{
 const d=sample(),mask=d.clips[3].mask;
 assert.ok(M.validate(d,[]));
 assert.equal(Mask.sample(mask,50).x,25);assert.ok(Math.abs(Mask.sample(mask,50).points[0][0]-.2)<1e-10);
 const before=structuredClone(d);
 for(const wrong of [{points:[]},{points:[1,2,3]},{expand:161},{strokes:[{size:-1}]},{phase:Infinity},{frames:[{t:0,shape:[]}]},{region:{w:4,h:3,runs:[8,5]}}]){
  const broken=structuredClone(d);Object.assign(broken.clips[3].mask,wrong);
  assert.equal(M.validate(broken,[]),false)
 }
 const edit=E.trim(d,{lane:'v',id:4},15,-5,Array(8).fill({}));assert.ok(M.validate(edit.doc,[]));
 for(let f=0;f<100;f++)assert.deepEqual(Mask.shape(Mask.sample(mask,15+f)),Mask.shape(Mask.sample(edit.item.source.mask,f)));
 assert.deepEqual(d,before);
 const right=M.cutClip(d,249,42);assert.ok(M.validate(d,[]));
 for(let f=0;f<96;f++)assert.deepEqual(Mask.sample(mask,f+24).points,Mask.sample(right.mask,f).points)
});
test('提取透明主体或反选背景保留同源素材、锚点和运镜，副本互不影响',()=>{
 const doc=sample(),p={lane:'v',id:4};doc.clips[3].pose={anchorX:58,scale:108};
 for(const pair of [true,false]){
  const res=E.isolate(doc,p,T.layout(doc),pair),subject=res.item.source;
  assert.ok(M.validate(res.doc,[]));assert.equal(subject.gain,0);
  assert.equal(subject.inheritMotion,true);assert.equal(subject.pose.anchorX,58);
  assert.equal(subject.asset,doc.clips[3].asset);
  assert.equal(res.doc.clips[3].mask?.invert,pair?true:undefined);
  const original=doc.clips[3].mask.points[0][0];subject.mask.points[0][0]=42;assert.equal(doc.clips[3].mask.points[0][0],original)
 }
 doc.lock.v=true;assert.ok(E.isolate(doc,p,T.layout(doc),true).error)
});
