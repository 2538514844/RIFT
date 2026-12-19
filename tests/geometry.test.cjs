const test=require('node:test');
const assert=require('node:assert/strict');
const G=require('../ui/src/geometry.js'),L=require('../ui/src/layers.js');
const {seed,cutClip,validate}=require('../ui/src/model.js');
const Tracks=require('../ui/src/tracks.js'),Edit=require('../ui/src/edit-model.js');
const video={width:1920,height:1080,kind:'video'};

test('画面构图与运镜分别取样，适应、铺满和镜像反算位置',()=>{
 const pose={x:200,y:40,rot:90,scale:70,opacity:50,flipX:true};
 const rect=G.picture(video,{pose},{x:-5,y:2,scale:110,rot:10,opacity:80});
 assert.equal(rect.x,195);assert.equal(rect.y,42);assert.equal(rect.rot,100);
 assert.equal(rect.opacity,40);assert.equal(rect.w,1920*.77);
 assert.equal(G.framing(video,90,false),56.2);assert.equal(G.framing(video,90,true),177.8);
 assert.equal(G.framing(video,0,true),100);
 for(const flipY of [true,false]){
  const b={...rect,flipY},p=G.point(b,123,-70),local=G.local(b,p.x,p.y);
  assert.ok(Math.abs(local.x-123)<1e-6&&Math.abs(local.y+70)<1e-6);
  assert.ok(G.contains(b,p));assert.ok(!G.contains(b,G.point(b,0,b.h/2+1)))
 }
 assert.equal(G.angle(270),-90);
 const ov=G.overlay(video,{box:{x:0,y:0,size:50,rot:45,opacity:65}});
 assert.equal(ov.x,-480);assert.equal(ov.y,-270);assert.equal(ov.rot,45)
});
test('标题独立、绑定、裁剪和视频分割保留各自的构图与颜色',()=>{
 const doc=seed();doc.schema=L.version;
 const titlePose={rot:30,x:110,y:90,scale:60,color:'#fde332'};
 const pose={scale:12,flipY:true};
 Object.assign(doc.clips[0],{titlePose,pose});
 const title={lane:'t',id:1};
 const free=Tracks.place(doc,title,20,null);
 assert.deepEqual(free.item.source.titlePose,titlePose);
 assert.equal(free.doc.clips[0].titlePose,undefined);
 assert.ok(validate(free.doc,[]));
 const trimmed=Edit.trim(doc,title,3,-8,[]);
 assert.deepEqual(trimmed.item.source.titlePose,titlePose);
 assert.ok(validate(trimmed.doc,[]));
 assert.ok(cutClip(doc,49,60));assert.ok(validate(doc,[]));
 assert.deepEqual(doc.clips[1].titlePose,titlePose);
 assert.deepEqual(doc.clips[1].pose,pose)
});
test('旧格式与非法变换值拒绝保存，正常工程重开不改变原数据',()=>{
 const doc=seed();
 doc.clips[0].pose={rot:5};
 assert.ok(!validate(doc,[]));
 doc.schema=L.version;assert.ok(validate(doc,[]));
 const original=structuredClone(doc);
 for(const invalid of [{rot:181},{scale:0},{flipX:'false'},{x:Infinity},{opacity:101},{y:NaN},{scale:'23'},null,[],{unknown:1}]){
  const copy=structuredClone(doc);copy.clips[0].pose=invalid;
  assert.ok(!validate(copy,[]))
 }
 assert.ok(!G.valid({x:5,y:50,size:99,opacity:100,rot:361},'ov'));
 assert.deepEqual(doc,original)
});
