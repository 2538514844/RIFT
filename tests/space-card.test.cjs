const test=require('node:test');
const assert=require('node:assert/strict');
const A=require('../ui/src/anchor.js'),S=A.spatial,D=S.card,E=require('../ui/src/anchor-exposure.js');
const source={width:1440,height:900,start:23,end:30,fps:60};
const asset={...source,kind:'video',nativeFrames:42,frames:21};
const close=(a,b,eps=1e-7)=>{
 assert.equal(a.length,b.length);
 for(let i=0;i<a.length;i++)assert.ok(Math.abs(a[i]-b[i])<eps,a[i]+' ≠ '+b[i])
};
function camera(spin=false){
 const frames=[-.19,.13,0,.04,.18,.5,-.32].map((a,i)=>{
  const c=Math.cos(a),s=Math.sin(a);
  return {frame:23+i,r:[c,0,s,0,1,0,-s,0,c],t:spin?[0,0,0]:[-.21*a,.27*a,-.1*a],
   f:spin?840:840-160*a,points:63,error:.33,confidence:.95}
 });
 const samples=spin?[]:Array.from({length:16},(_,k)=>[110+k*70,300,1+.01*k]);
 return {version:'rift.camera/1',source,reference:25,model:spin?'rotation':'perspective',
  lens:spin?'fixed':'auto',frames,samples}
}
function fixed(cam=camera(),card={}){
 const b=S.air(null,8,cam,[720,450],84,2.3);
 return S.withParams(b,{card:{...D.defaults(),...card}})
}
const unit=[[0,0],[1,0],[1,1],[0,1]];
// Independent reference. Rotate the two local coordinates through three
// ordinary 2D rotation steps, then use the supplied pinhole camera.
function turn(x,y,degrees){
 const r=Math.PI*degrees/180;
 return [Math.cos(r)*x-Math.sin(r)*y,Math.sin(r)*x+Math.cos(r)*y]
}
function expected(f,xyz,height,aspect,[pitch,yaw,roll],[u,v]){
 const [a,b]=turn(u*height*aspect,v*height,roll);
 const [y,d]=turn(b,0,pitch),[z,x]=turn(d,a,yaw);
 const world=[x,y,z].map((v,i)=>v+xyz[i]);
 const [X,Y,Z]=f.t.map((t,i)=>t+world.reduce((n,v,j)=>n+v*f.r[3*i+j],0));
 return [720+f.f*X/Z,450+f.f*Y/Z]
}
test('同一相机四个不同世界位置和朝向，含变焦、变宽和任意旋转中心',()=>{
 const cam=camera(),base=structuredClone(cam);
 for(const [i,angles] of [[21,35,-13],[-42,-15,7],[61,3,150],[-7,156,-85]].entries()){
  const [pitch,yaw,angle]=angles,pivot=[.2*i,-.2+i*.4],wide=.7+.32*i;
  const b=fixed(cam,{pitch,yaw,wide,pivot}),origin=[.06*i-.14,.16-.05*i,.8+.15*i];
  b.air={...D.place(b.air,origin,.12),angle};
  assert.ok(A.valid(b,asset));close(D.position(b.air),origin);
  for(const f of cam.frames)for(const aspect of [1.7,3.4]){
   const pose=A.sample(b,f.frame,aspect);assert.ok(pose&&!pose.clipped);
   for(let i=0;i<=4;i++)for(let j=0;j<=4;j++){
    const at=expected(f,origin,.12,aspect*wide,angles,[i/4-pivot[0],j/4-pivot[1]]);
    close(A.project(pose.matrix,i/4,j/4),at);close(A.uv(pose.matrix,at),[i/4,j/4])
   }
   assert.equal(pose.back,yaw===156)
  }
 }
 assert.deepEqual(cam,base)
});
test('移动 XYZ 保持世界尺寸，换旋转中心不跳，非参考帧可反投影移位',()=>{
 for(const spin of [true,false]){
  const b=fixed(camera(spin),{yaw:-28,pitch:32,wide:1.2}),start=structuredClone(b);
  const p=D.place(b.air,[.15,.12,spin?1:1.37]);
  close([D.worldHeight(p)],[.1]);close(D.position(p),[.15,.12,spin?1:1.37]);
  const pivot=[1.23,-.14],changed=D.pivot(p,pivot);
  assert.deepEqual(changed.card.pivot,pivot);
  const next={...b,air:changed};
  assert.ok(A.valid(next,asset));
  for(const f of p.camera.frames){
   const pose=A.sample(next,f.frame);
   close(pose.corners.flat(),D.sample(p,f.frame).corners.flat());
   const moved=S.move(next,f.frame,[613,325]);
   close(A.project(A.sample(moved,f.frame).matrix,...pivot),[613,325]);
   assert.deepEqual(moved.air.card,changed.card);
   close([moved.air.depth,D.worldHeight(moved.air)],[changed.depth,D.worldHeight(changed)])
  }
  assert.deepEqual(b,start)
 }
});
test('掠射、侧面、反面和穿过相机的字面均可保存，不转向、不自动缩放',()=>{
 const b=fixed(),before=structuredClone(b);
 for(const yaw of [89.9999999,90,90.0000001,179.9,-180,270,-360]){
  const x=S.withParams(b,{card:{...b.air.card,yaw},blur:72}),pose=A.sample(x,25);
  assert.ok(A.valid(x,asset));assert.ok(A.valid(JSON.parse(JSON.stringify(x)),asset));
  if(yaw===90||yaw===270)assert.equal(pose,undefined);
  else {
   assert.equal(pose.back,Math.cos(yaw*Math.PI/180)<0);
   for(const [i,[u,v]] of unit.entries())
    close(pose.corners[i],expected(x.air.camera.frames[2],[0,0,1],.1,2.3,[0,yaw,0],[u-.5,v-.5]))
  }
  if(yaw!==-360)assert.equal(A.exported(x),null);
  S.distortion(x);
  assert.equal(x.air.card.yaw,yaw);assert.equal(x.air.height,84)
 }
 for(const yaw of [-65,65]){
  const x=S.withParams(b,{card:{...b.air.card,yaw},height:1008,blur:70});
  const pose=A.sample(x,25);
  assert.ok(pose.clipped);assert.ok(pose.corners.flat().every(Number.isFinite));
  close(A.project(pose.matrix,.5,.5),[720,450]);
  close(A.uv(pose.matrix,[720,450]),[.5,.5]);
  assert.ok(A.valid(x,asset));assert.equal(A.exported(x),null);
  assert.equal(E.plan(x,pose,x.air.aspect),undefined)
 }
 const away=structuredClone(b);away.air.camera.frames[0].t=[0,0,-2];
 assert.equal(A.sample(away,23),undefined);assert.ok(A.valid(away,asset));assert.ok(A.sample(away,24));
 assert.deepEqual(b,before)
});
test('固定朝向建议只计算一次，导出可见正面轨迹再导入不改变四角',()=>{
 const b=fixed(),prev=structuredClone(b),d=D.suggest(b.air);
 assert.ok(d&&Number.isFinite(d.pitch)&&Number.isFinite(d.yaw));assert.deepEqual(b,prev);
 const x=S.withParams(b,{card:{...b.air.card,...d},angle:41});
 const baked=A.exported(x);
 assert.ok(A.validTrack(baked,asset));
 const loaded=A.fromFile(baked,8,290,93);
 for(const {frame} of baked.frames)close(A.sample(loaded,frame).corners.flat(),A.sample(x,frame).corners.flat());
 const legacy=S.air(null,8,camera(),[720,450],84,2.3);
 for(const f of legacy.air.camera.frames)close(A.sample(legacy,f.frame).corners.flat(),A.sample(b,f.frame).corners.flat());
 assert.equal(D.fixed({...legacy.air,facing:true}).facing,false)
});
test('不接受无效三维数据及和旧转向冲突的工程，保留旧工程',()=>{
 const b=fixed();
 for(const card of [null,{},false,[],...[
  {v:2},{pitch:NaN},{yaw:Infinity},{pitch:361},{yaw:-361},{wide:-1},{wide:0},{pivot:[1]},{pivot:[3,NaN]},
  {pivot:[101,0]},{lock:1},{extra:true}].map(fields=>({...b.air.card,...fields}))]){
  assert.ok(!A.valid(S.withParams(b,{card}),asset))
 }
 assert.ok(!A.valid(S.withParams(b,{facing:true}),asset));
 const old=S.withParams(b,{facing:true});delete old.air.card;assert.ok(A.valid(old,asset))
});
