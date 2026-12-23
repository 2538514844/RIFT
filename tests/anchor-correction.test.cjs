const test=require('node:test');
const assert=require('node:assert/strict');
const A=require('../ui/src/anchor.js'),S=A.spatial,C=S.correction,D=S.card;
const E=require('../ui/src/anchor-exposure.js');
const source={width:1280,height:720,start:20,end:52,fps:60};
const asset={...source,kind:'video',frames:32,nativeFrames:64};
const near=(got,want)=>want.forEach((x,i)=>assert.ok(Math.abs(got[i]-x)<1e-7,got[i]+' ≠ '+x));
const key=(changes={},radius=0,lens=false)=>({...C.zero(lens),radius,...changes});
const one=(changes,radius,lens=false,n=31)=>C.put(undefined,n,key(changes,radius,lens));
function both(){
 const frames=Array.from({length:32},(_,i)=>{
  const a=(i-4)*.009,c=Math.cos(a),s=Math.sin(a);
  return {frame:20+i,r:[c,0,s,0,1,0,-s,0,c],t:[a*.75,a*.1,-a*.12],f:700,points:36,error:.2,confidence:.94}
 });
 const camera={version:'rift.camera/1',model:'perspective',lens:'fixed',source,reference:24,frames,
  samples:Array.from({length:20},(_,i)=>[40*i,240,.7+.02*i])};
 const track={version:'rift.anchor/1',mode:'plane',engine:'lk',reference:24,source,manual:[],
  frames:frames.map(({frame})=>{
   const corners=[[200,150],[850,204],[840,452],[213,505]].map(([u,v])=>[u+(frame-24)*6,v]);
   return {frame,corners,matrix:A.matrix(corners),held:false,occluded:false,confidence:.9}
  })};
 const base=A.fromFile(track,8,220,95);
 const wall=S.withParams(S.wall(base,24,track.frames[4].corners,2.1,2.4),{blur:65});
 return S.withParams(S.air(wall,8,camera,[550,310],92,2.6),
  {card:{...D.defaults(),pitch:17,yaw:-58,pivot:[.3,.78]},angle:11,depth:1.6,blur:65})
}
test('严格验证稀疏修正，旧工程无新增字段，相机修正只能用于固定字面',()=>{
 const b=both(),fix=one({dx:.5}),lensFix=one({yaw:11},120,true);
 assert.ok(A.valid(b,asset));assert.ok(!Object.hasOwn(b.air,'fix')&&!Object.hasOwn(b.wall,'fix'));
 assert.ok(A.valid(S.withParams(b,{fix,lensFix}),asset));
 assert.ok(!A.valid({...b,mode:'plane',wall:{...b.wall,lensFix}},asset));
 const old=structuredClone(b);delete old.air.card;old.air.facing=true;
 assert.ok(A.valid(S.withParams(old,{fix}),asset));assert.ok(!A.valid(S.withParams(old,{lensFix}),asset));
 for(const invalid of [undefined,null,{},1,[],{...fix,v:2},{...fix,extra:0},{v:1,keys:[]},
  {...fix,keys:[...fix.keys,...fix.keys]},lensFix,{v:1,keys:[null]}]){
  assert.equal(A.valid(S.withParams(b,{fix:invalid}),asset),false)
 }
 for(const invalid of [{frame:19},{frame:52},{frame:'31'},{scale:0},{scale:10001},{dx:5121},{dy:-2881},
  {dx:Infinity},{dy:null},{radius:121},{radius:-1},{radius:1.2},{roll:-361},{foo:1}]){
  const bad={v:1,keys:[{...fix.keys[0],...invalid}]};
  assert.equal(A.valid(S.withParams(b,{fix:bad}),asset),false)
 }
 for(const invalid of [fix,one({pitch:'0'},1,true),one({yaw:361},3,true)])
  assert.equal(A.valid(S.withParams(b,{lensFix:invalid}),asset),false);
 assert.ok(!C.valid({v:1,keys:[{...fix.keys[0],frame:45},fix.keys[0]]},source));
 assert.ok(C.valid(one({dx:5120,dy:-2880,scale:1,roll:360},120),source));
 const edited=S.withParams(b,{fix});
 assert.deepEqual(C.replace(edited.air,'fix',C.put(fix,31,null)),b.air)
});
test('渐变在指定源帧截止，邻键平滑相接，单帧覆盖不截断已有过渡，跟踪断点两侧隔离',()=>{
 const a=one({dx:16,scale:110},7),b=C.put(a,35,key({dx:-16,scale:90},7));
 assert.deepEqual(C.at(a,31),a.keys[0]);assert.equal(C.at(a,27).dx,8);
 assert.equal(C.at(a,35).scale,105);assert.ok(C.at(a,38).dx>0);
 assert.equal(C.at(a,23),undefined);assert.equal(C.at(a,39),undefined);
 assert.equal(C.at(b,32).dx,11);assert.equal(C.at(b,33).dx,0);assert.equal(C.at(b,34).dx,-11);
 const c=C.put(b,32,key({dx:50})),d=C.put(c,30,key({dy:-23}));
 assert.deepEqual(d.keys.map(k=>k.frame),[30,31,32,35]);
 for(let n=20;n<52;n++)if(n!==30&&n!==32)assert.deepEqual(C.at(d,n),C.at(b,n));
 assert.equal(C.at(d,32).dx,50);assert.deepEqual(C.put(C.put(d,32,null),30,null),b);
 assert.equal(C.at(b,32,[33]).dx,C.at(a,32).dx);assert.equal(C.at(a,33,[33]),undefined);
 assert.equal(C.at(a,30,[31]),undefined);assert.equal(C.at(a,31,[31]).dx,16);
 const wall={...both(),mode:'plane'};wall.base.tracks.breaks=[33];
 const fixed=S.withParams(wall,{fix:a});assert.ok(A.valid(fixed,asset));
 assert.deepEqual(A.sample(fixed,33),A.sample(wall,33));assert.ok(A.sample(fixed,32).corrected)
});
function similarity([x,y],[u,v],key){
 const rad=key.roll*Math.PI/180,c=Math.cos(rad)*key.scale/100,s=Math.sin(rad)*key.scale/100;
 return [u+c*(x-u)-s*(y-v)+key.dx,v+s*(x-u)+c*(y-v)+key.dy]
}
test('贴墙、悬空围绕各自旋转中心修正，同一投影的四角、网格、反算移位和导出一致',()=>{
 const b=both(),fix=one({dx:-4.5,dy:12,scale:118,roll:-23});
 for(const mode of ['pin','plane']){
  const raw={...b,mode},original=structuredClone(raw),v=S.withParams(raw,{fix});
  const old=A.sample(raw,31),p=A.sample(v,31),pivot=S.parameter(raw).card?.pivot||[.5,.5];
  assert.ok(p.edited&&p.corrected);
  const o=A.project(old.matrix,...pivot);
  for(const uv of [[0,0],[1,0],[0,1],[1,1],[.3,.75],pivot]){
   const pt=similarity(A.project(old.matrix,...uv),o,fix.keys[0]);
   near(A.project(p.matrix,...uv),pt);near(A.uv(p.matrix,pt),uv)
  }
  near(A.exported(v).frames[11].corners.flat(),p.corners.flat());
  const moved=S.move(v,31,[740,410]);near(A.project(A.sample(moved,31).matrix,...pivot),[740,410]);
  assert.deepEqual(raw,original);assert.deepEqual(A.sample({...v,mode:mode==='pin'?'plane':'pin'},31),
   A.sample({...raw,mode:mode==='pin'?'plane':'pin'},31));
  if(mode==='plane'){
   const recalibrated=S.wall(v,24,v.wall.ruler,v.wall.ratio,v.wall.aspect);
   assert.deepEqual(recalibrated.wall.fix,fix);near(A.sample(recalibrated,31).corners.flat(),p.corners.flat())
  }
 }
});
test('同机位按相机坐标先俯仰再偏航，保持光心和世界几何，兼容局部微调及极斜或不可见帧',()=>{
 const b=both(),original=structuredClone(b),fix=one({dx:8,dy:-2,roll:4,scale:97});
 const lensFix=one({yaw:7,pitch:-5,roll:-6,scale:102,dx:1.25,dy:-2.75},0,true);
 const v=S.withParams(b,{fix,lensFix}),p=A.sample(v,31),geometry=D.geometry(b.air),cam=b.air.camera.frames[11];
 const k=lensFix.keys[0],f=C.camera(cam,k);
 const origin=m=>[0,1,2].map(i=>-m.t.reduce((sum,t,j)=>sum+m.r[3*j+i]*t,0));
 near(origin(f),origin(cam));
 const point=uv=>{
  const [x,y,z]=D.cameraPoint(b.air,31,geometry.point(...uv)),a=k.pitch*Math.PI/180,r=k.yaw*Math.PI/180;
  const Y=y*Math.cos(a)-z*Math.sin(a),d=y*Math.sin(a)+z*Math.cos(a);
  const X=x*Math.cos(r)+d*Math.sin(r),Z=d*Math.cos(r)-x*Math.sin(r);
  return similarity([640+cam.f*X/Z,360+cam.f*Y/Z],[640,360],k)
 };
 const center=point(b.air.card.pivot);
 for(const uv of [[0,0],[1,0],[0,1],[1,1],[.15,.67]])
  near(A.project(p.matrix,...uv),similarity(point(uv),center,fix.keys[0]));
 const moved=S.move(v,31,[380,211]);near(A.project(A.sample(moved,31).matrix,...b.air.card.pivot),[380,211]);
 const backwards=S.withParams(v,{lensFix:one({yaw:180},0,true)});
 assert.ok(A.valid(backwards,asset));assert.equal(A.sample(backwards,31),undefined);
 assert.deepEqual(b,original);assert.deepEqual(D.geometry(v.air).origin,geometry.origin)
});
test('单帧修正不扩散到前后帧及其动态模糊，逆序、重复帧按实际源帧取键',()=>{
 const fix=one({dx:-22,dy:4,scale:123,roll:8}),lensFix=one({yaw:9,pitch:5},0,true);
 for(const mode of ['pin','plane']){
  const raw={...both(),mode},v=S.withParams(raw,mode==='pin'?{fix,lensFix}:{fix});
  for(let n=20;n<52;n++)if(n!==31){
   const a=A.sample(raw,n),b=A.sample(v,n);
   assert.deepEqual(b,a);assert.deepEqual(E.plan(v,b),E.plan(raw,a))
  }
  assert.ok(E.plan(raw,A.sample(raw,32)));
  const sample=(x,y,t)=>A.frame(v,{asset:8,d:8,time:{v:1,spans:[[[0,x,{mode:'linear'}],[8,y]]]}},t,asset);
  assert.equal(sample(18,14,4).frame,31);assert.ok(sample(18,14,4).edited);
  assert.deepEqual(sample(15,17,2),sample(15,17,3));assert.ok(sample(15,17,2).edited);
  assert.equal(sample(15,17,4).edited,false);assert.equal(sample(15,17,1).edited,false)
 }
});
