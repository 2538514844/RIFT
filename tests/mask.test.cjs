const test=require('node:test');
const assert=require('node:assert/strict');
const Mask=require('../ui/src/mask.js'),Layers=require('../ui/src/layers.js');
const {seed,validate,cutClip}=require('../ui/src/model.js');
const Tracks=require('../ui/src/tracks.js'),Edit=require('../ui/src/edit-model.js');
const project=()=>{
 const d=seed();d.schema=Layers.version;
 d.clips[3].mask={...Mask.create('ellipse'),follow:4};
 return d
};
test('蒙版沿镜像矩形移动、旋转、缩放，父级和画布两种基准',()=>{
 const r={x:22,y:33,w:520,h:300,rot:32,flipX:true},m={...Mask.create('rect'),rot:45};
 const b=Mask.box(m,Mask.basis(m,r));
 assert.equal(b.rot,-13);assert.equal(b.x,22);
 const shifted=Mask.box(Mask.translate(m,b,56,123),r);
 assert.ok(Math.abs(shifted.x-78)<1&&Math.abs(shifted.y-156)<1);
 assert.equal(Mask.resize(m,2).w,130);
 const fixed=Mask.basis({...m,follow:'screen'},r);
 assert.equal(fixed.w,1920);
 const move=Mask.basis({...m,follow:4},r,r,{x:10,y:15,scale:130,rot:10});
 assert.equal(move.w,676);assert.equal(move.x,32);assert.equal(move.rot,42)
});
test('跟随指定运镜的引用在分割、解绑、修剪和删除时有效',()=>{
 const d=project(),before=structuredClone(d);
 assert.ok(validate(d,[]));
 for(const result of [Tracks.place(d,{lane:'fx',id:4},225,null),Edit.trim(d,{lane:'fx',id:4},3,-3,[])]){
  assert.ok(result.doc);assert.ok(validate(result.doc,[]));
  assert.equal(result.doc.clips[3].mask.follow,result.item.id);assert.notEqual(result.item.id,4)
 }
 assert.deepEqual(d,before);
 const right=cutClip(d,249,39);
 assert.equal(right.mask.follow,39);
 assert.ok(validate(d,[]));
 d.clips[1].mask={...Mask.create('ellipse'),follow:4};
 const removed=Tracks.removeVideo({...d,marks:[]},4);
 assert.equal(removed.doc.clips[1].mask.follow,'clip');assert.ok(validate(removed.doc,[]));
 const ov=Edit.add(d,[{},{}],1,'ov',0).doc;
 ov.parts[0].mask={...Mask.create('ellipse'),follow:39};
 const split=Edit.splitPart(ov,ov.parts[0],13);
 assert.equal(split.item.source.mask.offset,13);assert.ok(validate(split.doc,[]))
});
test('不合法跟随、尺寸、引用、版本和类型被拒，闪色换色保留变换',()=>{
 for(const bad of [{follow:6.1},{follow:2},{follow:'invalid'},{rot:181},{w:NaN},{h:-1},{kind:'image',maskId:1},{feather:-1},{invert:1},{unknown:1}]){
  const d=project();Object.assign(d.clips[3].mask,bad);
  assert.equal(validate(d,[]),false)
 }
 const d=project();d.schema='rift-ui/0.5.8';assert.equal(validate(d,[]),false);
 const p=Layers.register(project(),8).doc,refs={clipId:4,maskId:1,markId:p.marks[3].uid};
 const flash=Layers.preview(p,refs,4,'#000000',Tracks.starts(p).map).doc;
 flash.flashes[0].mask={...Mask.create('image',1),rot:35};
 const next=Layers.preview(flash,refs,5,'#ff1111',Tracks.starts(flash).map).doc;
 assert.equal(next.flashes[0].mask.rot,35);assert.ok(validate(next,[{name:'m',src:'data:image/png;base64,QQ=='}]))
});
