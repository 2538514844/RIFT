const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('../ui/src/typography.js'),M=require('../ui/src/model.js'),E=require('../ui/src/edit-model.js'),Tracks=require('../ui/src/tracks.js');
test('逐字错时、路径等弧距、旋转锚点和深度',()=>{
 const o=T.create();o.entrance='rise';o.delay=4;
 const widths=[80,80,80];
 assert.equal(T.layout(o,widths,3).length,1);assert.equal(T.layout(o,widths,7).length,2);
 o.chars[1]={...T.letter(),rot:35,opacity:70,scale:130};
 const pose=T.layout(o,widths,45)[1];assert.equal(pose.rot,35);assert.equal(pose.opacity,.7);assert.equal(pose.scale,1.3);
 o.layout='path';o.path=[[-600,0],[-400,0],[420,0],[600,0]];
 assert.ok(Math.abs(T.path(o).length-1200)<1e-8);assert.ok(Math.abs(T.layout(o,widths,35)[0].x+80)<1e-8);
 Object.assign(o,{rx:37,ry:-15,rz:44,ax:200,ay:-60,az:25});
 const pivot=T.project(o,[200,-60,25]);
 assert.equal(pivot.x/pivot.scale,200);assert.equal(pivot.y/pivot.scale,-60);
 assert.deepEqual(T.glyphs('A中👍🏽'),['A','中','👍🏽'])
});
test('环绕前后深度、角速度方向及切割连续，绑定和格式校验',()=>{
 const o={...T.create(),layout:'orbit',subject:'v',angle:90,speed:180,radiusY:500,tilt:0};
 assert.ok(T.layout(o,[100],0)[0].front);
 assert.ok(!T.layout(o,[100],30)[0].front);
 const a=T.layout(o,[100],10)[0],b=T.layout({...o,direction:-1},[100],10)[0];
 assert.ok(a.x<0&&b.x>0);
 const d=M.seed(),ref={lane:'t',id:1};
 const edit=E.style(d,ref,o);assert.ok(M.validate(edit.doc,[]));
 const moved=Tracks.place(edit.doc,ref,15,null);
 assert.deepEqual(moved.item.source.typography,o);
 const split=E.splitPart(edit.doc,ref,25);assert.ok(M.validate(split.doc,[]));
 assert.deepEqual(T.layout(split.item.source.typography,[100],5),T.layout(o,[100],30));
 const crop=E.trim(edit.doc,ref,5,-2,[]);assert.ok(M.validate(crop.doc,[]));
 assert.equal(crop.item.source.typography.offset,5);
 for(const invalid of [{font:'url(x)'},{subject:'t'},{perspective:0},{rx:NaN},{path:[[5,6]]},{chars:{0:{x:2}}}]){
  assert.ok(E.style(d,ref,{...o,...invalid}).error)
 }
 assert.deepEqual(d,M.seed())
});
