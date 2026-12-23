const test=require('node:test');
const assert=require('node:assert/strict');
const A=require('../ui/src/anchor.js'),S=A.spatial,E=require('../ui/src/anchor-exposure.js');
const id=[1,0,0,0,1,0,0,0,1],asset={width:1920,height:1080,fps:60,frames:50,nativeFrames:100,kind:'video'};
const close=(a,b,eps=1e-6)=>assert.ok(Math.abs(a-b)<eps,a+' ≠ '+b);
function camera(xs=[0,0,24,24,72,72,72,72]){
 const source={width:1920,height:1080,fps:60,start:8,end:8+xs.length};
 const frames=xs.map((x,i)=>({frame:i+8,r:id.slice(),t:[x/750,0,0],f:750,points:24,error:.4,confidence:.94}));
 const samples=Array.from({length:24},(_,i)=>[i*45,303,1]);
 return {version:'rift.camera/1',source,lens:'auto',model:'perspective',frames,samples,reference:8}
}
const air=c=>S.air(null,8,c||camera(),[930,520],120,2);
const motion=(b=air(),blur=65)=>S.withParams(b,{blur});
const at=(b,n)=>E.plan(b,A.sample(b,n),2);
function wall(){
 const c=camera();
 const frames=c.frames.map(({frame,t:[x]})=>{
  const corners=[[600,310],[1250,424],[1250,555],[600,745]].map(([u,v])=>[u+x*750,v]);
  return {frame,corners,matrix:A.matrix(corners),confidence:.94,held:false,occluded:false}
 });
 const track={version:'rift.anchor/1',mode:'plane',engine:'lk',reference:8,source:c.source,manual:[],frames};
 const old=A.fromFile(track,8,240,120);
 return S.wall(old,8,frames[0].corners,2,2)
}
test('旧工程、双模式字段和关闭模糊都保持几何，禁止错误强度和多余字段',()=>{
 const base=wall(),old=air();
 assert.ok(A.valid(base,asset)&&A.valid(old,asset));
 for(const b of [base,old]){
  const initial=structuredClone(b);
  assert.equal(at(b,10),undefined);assert.equal(at(motion(b,0),10),undefined);
  for(const n of [-1,201,'40',null,NaN,Infinity,{},false])assert.ok(!A.valid(motion(b,n),asset));
  assert.ok(!A.valid(S.withParams(b,{extra:0}),asset));
  for(const n of [0,15.5,200]){
   const x=motion(b,n);
   assert.ok(A.valid(x,asset));
   assert.deepEqual(A.exported(x),A.exported(b));
   assert.deepEqual(A.sample(x,10),A.sample(b,10))
  }
  assert.deepEqual(b,initial)
 }
 const b=motion(base,120),p=S.wall(b,8,b.wall.ruler,2,2);
 assert.equal(p.wall.blur,120);
 const dual=motion(S.air(p,8,camera(),[900,510],120,2),35);
 assert.ok(A.valid(dual,asset));assert.equal(dual.air.blur,35);assert.equal(dual.wall.blur,120);
 assert.equal(at(base.base,10),undefined)
});
test('使用源帧速度，单个重帧沿用曝光，长停顿、断点、丢失、跳切均不拖影',()=>{
 const b=motion(),before=structuredClone(b);
 for(const n of [7,8,9,13,14,15,16])assert.equal(at(b,n),undefined);
 for(const n of [10,11])assert.equal(at(b,n).other.frame,9);
 assert.equal(at(b,12).other.frame,11);
 const moving=motion(air(camera([0,35,70,100])));
 assert.equal(at(moving,8).other.frame,9);
 assert.equal(at(moving,11).other.frame,10);
 const order=[12,9,11,10,9,11,10,12].map(i=>at(b,i));
 assert.deepEqual(order[2],order[5]);assert.deepEqual(order[3],order[6]);
 assert.deepEqual(b,before);
 for(const weak of [9,10]){
  const bad=structuredClone(b);
  bad.air.camera.frames[weak-8].confidence=.2;
  assert.equal(at(bad,10),undefined)
 }
 assert.equal(at(motion(air(camera([0,0,900,910]))),10),undefined);
 const x=motion(wall());
 assert.ok(at(x,10));x.base.tracks.breaks=[10];
 assert.ok(A.valid(x,asset));
 assert.equal(at(x,10),undefined);assert.equal(at(x,11),undefined);
 assert.equal(E.plan(b,{...A.sample(b,10),held:true}),undefined);
 assert.equal(E.plan(b,{...A.sample(b,10),hold:true}),undefined)
});
function spot(field){
 const w=51,h=51,data=new Uint8ClampedArray(w*h*4),p=25*w+25;
 data.set([218,109,34,255],p*4);
 E.filter({data,width:w,height:h},900,500,field);
 let total=0,x=0,y=0,xx=0,yy=0,xy=0,radius=0;
 for(let i=0;i<w*h;i++){
  const a=data[i*4+3],u=i%w-25,v=Math.floor(i/w)-25;
  if(!a)continue;
  assert.deepEqual([...data.slice(i*4,i*4+3)],[218,109,34]);
  x+=u*a;y+=v*a;total+=a;xx+=u*u*a;yy+=v*v*a;xy+=u*v*a;radius=Math.max(radius,Math.hypot(u,v))
 }
 close(x/total,0,.02);close(y/total,0,.02);close(total,255,9);
 return {xx,yy,xy,radius,total}
}
test('透明层对称曝光，笔画中心、能量和颜色保留，旋转、镜像、缩放及强度可预测',()=>{
 const plan=at(motion(),10),field=E.field(plan,id),plain=spot(),normal=spot(field);
 assert.equal(plain.radius,0);
 assert.ok(normal.xx>0&&normal.yy===0&&normal.radius<=field.pad);
 const flipped=spot(E.field(plan,[-1,0,1920,0,1,0,0,0,1]));
 assert.deepEqual(flipped,normal);
 const rot=spot(E.field(plan,[0,-1,1560,1,0,-450,0,0,1]));
 close(rot.yy,normal.xx);assert.equal(rot.xx,0);
 const c=Math.SQRT1_2,diag=spot(E.field(plan,[c,-c,560,c,c,-450,0,0,1]));
 assert.ok(diag.xy>0);close(diag.xx,diag.yy);
 assert.ok(spot(E.field(plan,[.5,0,400,0,.5,200,0,0,1])).radius<normal.radius);
 assert.ok(spot(E.field(at(motion(air(),180),10),id)).radius>normal.radius);
 assert.equal(E.field(plan,new Array(9).fill(0)),undefined);
 assert.equal(E.field(undefined,id),undefined);
 assert.equal(E.field(plan,id.map(()=>NaN)),undefined)
});
test('逐点投影速度跟随旋转与推拉，在当前画布上仍对应同一字面位置',()=>{
 const c=camera(),s=Math.sin(.14),v=Math.cos(.14);
 Object.assign(c.frames[2],{r:[v,0,s,0,1,0,-s,0,v],f:900});
 const b=motion(air(c));assert.ok(A.valid(b,asset));
 const plan=at(b,10);
 for(const view of [id,[-.6,0,1024,0,.6,30,0,0,1],[0,-1,520,-1,0,600,0,0,1]]){
  const field=E.field(plan,view);
  const check=(p,u,v)=>A.project(view,...A.project(p.matrix,u,v));
  for(const [u,v] of [[0,0],[.25,.4],[1,1],[.5,.5],[.3,.8]]){
   const q=A.project(field.m,...check(plan.pose,u,v)),target=check(plan.other,u,v);
   close(q[0],target[0]);close(q[1],target[1])
  }
 }
});
test('只在摆放时评估整段固定朝向，轻微镜头不触发，广角急转保留用户选择',()=>{
 const c=camera(),p=air(c);
 assert.equal(S.distortion(p).risk,false);
 const t=.64,s=Math.sin(t),d=Math.cos(t);
 c.frames[4].r=[d,0,s,0,1,0,-s,0,d];
 const fixed=S.withParams(p,{center:[870,530],height:182}),facing=S.withParams(fixed,{facing:true});
 const before=structuredClone(fixed),risk=S.distortion(fixed);
 assert.equal(risk.risk,true);assert.equal(risk.frame,12);assert.deepEqual(S.distortion(facing),risk);
 for(const {frame} of c.frames){
  const pose=A.sample(facing,frame),a=A.project(pose.matrix,.5,.5),b=A.project(A.sample(fixed,frame).matrix,.5,.5);
  close(a[0],b[0]);close(a[1],b[1]);
  const [[x,y],[right],[,bottom]]=pose.corners;close((right-x)/(bottom-y),2)
 }
 assert.deepEqual(fixed,before);assert.equal(S.fitWall(facing),undefined)
});
test('沿原平面一次等比缩小，两边长度趋近，落点、消失点与整段几何不游移',()=>{
 const b=motion(wall()),old=structuredClone(b);
 assert.ok(S.distortion(b).risk);
 const k=S.fitWall(b);assert.ok(k>0&&k<1);
 const next=S.withParams(b,{height:b.wall.height*k});
 assert.ok(A.valid(next,asset));assert.equal(S.fitWall(next),1);
 assert.ok(S.distortion(next).taper<=1.5);assert.equal(next.wall.blur,b.wall.blur);
 for(const {frame} of A.active(b).frames){
  for(const u of [0,.25,.5,.75,1])for(const v of [0,.25,.5,.75,1]){
   const after=A.project(A.sample(next,frame).matrix,u,v);
   const before=A.project(A.sample(b,frame).matrix,.5+k*(u-.5),.5+k*(v-.5));
   close(after[0],before[0]);close(after[1],before[1])
  }
 }
 assert.deepEqual(b,old)
});
