const test=require('node:test');
const assert=require('node:assert/strict');
const A=require('../ui/src/anchor.js'),S=A.spatial;
const source={width:1440,height:900,start:8,end:14,fps:60};
const asset={...source,kind:'video',nativeFrames:14,frames:7};
const native=[[-1,-1],[1,-1],[1,1],[-1,1]];
const close=(a,b)=>{assert.equal(a.length,b.length);for(const [i,v] of a.entries())assert.ok(Math.abs(v-b[i])<1e-7,v+' ≠ '+b[i])};
function camera(spin=false){
 const frames=[-.09,-.04,0,.07,.14,-.1].map((x,i)=>{
  const c=Math.cos(x),s=Math.sin(x);
  return {frame:i+8,r:[c,0,s,0,1,0,-s,0,c],t:spin?[0,0,0]:[-.72*x,x*.2,-.5*x],
   f:spin?830:830+x*460,points:35,error:.3,confidence:.97}
 });
 const samples=spin?[]:Array.from({length:36},(_,i)=>[i%6*210+95,Math.floor(i/6)*110+35,.82+i*.01]);
 return {version:'rift.camera/1',source:{...source},model:spin?'rotation':'perspective',lens:spin?'fixed':'auto',frames,samples,reference:10}
}
function pinhole(frame,[x,y,z]){
 const [u,v,w]=[0,3,6].map((j,i)=>x*frame.r[j]+y*frame.r[j+1]+z*frame.r[j+2]+frame.t[i]);
 return [720+frame.f*u/w,450+frame.f*v/w]
}
function base(){
 const c=camera(),world=[[-.48,-.29,1.3],[.56,-.29,1.83],[.56,.32,1.83],[-.48,.32,1.3]];
 const frames=c.frames.map(f=>{
  const corners=world.map(x=>pinhole(f,x));
  return {frame:f.frame,corners,matrix:A.matrix(corners),held:false,occluded:false,confidence:1}
 });
 const b=A.imported({version:'rift.anchor/1',mode:'plane',engine:'lk',source:c.source,frames,reference:10,manual:[]},8,210,80);
 return {...b,v:2,refined:true,layout:A.defaults(false)}
}
const ratio=Math.hypot(1.04,.53)/.61;
const wall=b=>S.wall(b,10,b.tracks.plane.frames[2].corners,ratio,2.1);
const air=(b=null,spin=false)=>S.air(b,8,camera(spin),[655,317],82,2.1);

test('标尺与取样区独立，墙上矩形按平面单位旋转、缩放、移动和换字',()=>{
 const b=base(),p=wall(b),original=structuredClone(p);
 const offset=S.withParams(p,{angle:27,center:[.94,.37],height:.26});
 assert.ok(A.valid(offset,asset));
 for(const v of camera().frames){
  for(const aspect of [.68,2.1,3.2]){
   const pose=A.sample(offset,v.frame,aspect);
   native.forEach(([i,j],index)=>{
    const a=27*Math.PI/180;
    const u=(.94+.13*(i*aspect*Math.cos(a)-j*Math.sin(a)))/ratio;
    const h=.37+.13*(i*aspect*Math.sin(a)+j*Math.cos(a));
    close(pose.corners[index],pinhole(v,[-.48+1.04*u,-.29+.61*h,1.3+.53*u]))
   })
  }
  const at=[580,452],m=S.move(offset,v.frame,at);
  close(A.project(A.sample(m,v.frame).matrix,.5,.5),at)
 }
 assert.deepEqual(p,original);
 const shifted=A.place(b,10,{corners:[[540,340],[832,306],[852,440],[528,458]]});
 const ruler=original.wall.ruler;
 const corrected=S.wall(shifted,10,ruler,ratio,2.1);
 for(let frame=8;frame<14;frame++)close(A.sample(p,frame).corners.flat(),A.sample(corrected,frame).corners.flat());
 assert.equal(A.sample(S.withParams(p,{center:[.05,.2]}),8).extrapolated,true);
 assert.ok(!S.wall(b,10,ruler.slice().reverse(),ratio,2));
 assert.ok(!S.wall(b,10,ruler,0,2));
 assert.ok(!S.wall(b,8,[[500,50],[560,50],[500,60],[560,60]],1,2));
 assert.ok(!S.wall(b,14,ruler,ratio,2));
 assert.ok(!S.wall(b,10,ruler,1,NaN))
});

test('悬空字按参考射线和相对深度重投影，任意帧反投影后不偏移',()=>{
 for(const spin of [true,false])for(const depth of spin?[1]:[.66,1.65]){
  const b=S.withParams(air(null,spin),{depth});
  assert.ok(A.valid(b,asset));
  for(const v of b.air.camera.frames){
   const pose=A.sample(b,v.frame);
   native.forEach(([i,j],index)=>{
    const xyz=[(-65+41*2.1*i)*depth/830,(-133+41*j)*depth/830,depth];
    close(pose.corners[index],pinhole(v,xyz))
   });
   const m=S.move(b,v.frame,[470,297]);
   close(A.project(A.sample(m,v.frame).matrix,.5,.5),[470,297]);
   const facing=A.sample(S.withParams(b,{facing:true}),v.frame);
   close(A.project(facing.matrix,.5,.5),A.project(pose.matrix,.5,.5));
   close([facing.corners[0][1],facing.corners[0][0]],[facing.corners[1][1],facing.corners[3][0]])
  }
  assert.ok(!A.sample(b,7)&&!A.sample(b,14)&&!A.sample(b,8.3))
 }
 const near=air(),far=S.withParams(near,{depth:2});
 close(A.sample(near,10).corners.flat(),A.sample(far,10).corners.flat());
 assert.ok(Math.abs(A.sample(near,12).corners[0][0]-A.sample(far,12).corners[0][0])>20)
});

test('双模式工程独立保存，旧轨迹原样保留，可导出可复现的 v1 四角',()=>{
 const old=base(),both=air(wall(old));
 assert.ok(A.valid(both,asset));
 assert.deepEqual(both.base,base());
 for(const mode of ['pin','plane']){
  const active={...both,mode},baked=A.exported(active);
  assert.ok(A.validTrack(baked,asset));
  const back=A.fromFile(baked,8,210,80);
  for(const {frame} of baked.frames)close(A.sample(active,frame).corners.flat(),A.sample(back,frame).corners.flat())
 }
 const onlyAir=air(),next=S.wall({...onlyAir,base:old},10,wall(old).wall.ruler,ratio,2.1);
 assert.ok(A.valid(next,asset));assert.deepEqual(next.air,onlyAir.air);
 assert.deepEqual(both.base,old)
});

test('拒收错误相机、翻面、极点、重号、错误同源范围与遮挡',()=>{
 for(const change of [
  c=>c.reference++,c=>c.frames.pop(),c=>c.frames[1].frame++,c=>c.frames[0].f=Infinity,
  c=>c.frames[0].t[1]=NaN,c=>c.frames[0].r=c.frames[0].r.map(v=>-v),c=>c.frames[0].confidence=-1,
  c=>c.frames[1].r[0]+=.01,c=>c.lens='fixed',c=>c.samples[0][2]=0,c=>c.samples[1][0]=-2,
  c=>c.frames.forEach(v=>v.t=[0,0,0]),c=>c.source.fps=30,c=>c.frames[1].score=1,c=>c.frames[3].points=0,
  c=>c.version='rift.camera/2',c=>c.source.width=720
 ]){
  const b=air(wall(base()));change(b.air.camera);assert.ok(!A.valid(b,asset),String(change))
 }
 const b=air(wall(base())),entry={frame:10,polygon:[[2,4],[99,10],[22,112]]};
 assert.ok(A.valid({...b,cover:[entry]},asset));
 for(const cover of [[entry,entry],[{...entry,frame:14}],[{...entry,polygon:entry.polygon.slice(1)}],
  [{...entry,polygon:[[1,-1],[0,5],[3,6]]}]]){
   assert.ok(!A.valid({...b,cover},asset))
 }
 for(const facing of [true,false]){
  const x=S.withParams(b,{facing,depth:.051});
  assert.ok(!A.sample(x,12));assert.ok(!A.valid(x,asset))
 }
 assert.ok(!A.valid({...b,asset:9},asset));
 assert.ok(!A.valid(S.withParams(air(null,true),{depth:2}),asset));
 assert.ok(!A.valid({...air(),mode:'plane'},asset));
 assert.ok(!S.valid({...b,v:4},asset));
 assert.ok(!A.valid({...b,wall:{...b.wall,frame:14}},asset))
});
