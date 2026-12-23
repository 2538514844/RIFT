// A floating card in reference camera coordinates. +X right, +Y down,
// +Z away. A single local-to-world transform is shared by all source frames.
const SpaceCard=(()=>{
 const correction=typeof module!=='undefined'?require('./anchor-correction.js'):AnchorCorrection;
 const rad=Math.PI/180;
 const unit=[[0,0],[1,0],[1,1],[0,1]];
 const defaults=()=>({v:1,pitch:0,yaw:0,wide:1,pivot:[.5,.5],lock:true});
 const finite=Number.isFinite;
 const reference=p=>p.camera.frames[p.camera.reference-p.camera.source.start];
 const at=(p,n,fixAt=n)=>correction.camera(p.camera.frames[n-p.camera.source.start],correction.at(p.lensFix,fixAt));
 const add=(a,b,k=1)=>[a[0]+k*b[0],a[1]+k*b[1],a[2]+k*b[2]];
 const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
 function rotate(r,[x,y,z]){
  return [r[0]*x+r[1]*y+r[2]*z,r[3]*x+r[4]*y+r[5]*z,r[6]*x+r[7]*y+r[8]*z]
 }
 function fixed(p){return {...p,facing:false,card:p.card||defaults()}}
 function position(p){
  const {width,height}=p.camera.source,k=p.depth/reference(p).f;
  return [(p.center[0]-width/2)*k,(p.center[1]-height/2)*k,p.depth]
 }
 const worldHeight=p=>p.height*p.depth/reference(p).f;
 function place(p,[x,y,z],h=worldHeight(p)){
  const {width,height}=p.camera.source,f=reference(p).f;
  if(![x,y,z,h].every(finite)||z<=0||h<=0)return null;
  // Rotation-only solves have no scale. Keep their conventional Z of one.
  const depth=p.camera.model==='rotation'?1:z;
  return {...p,center:[width/2+f*x/z,height/2+f*y/z],depth,height:h*f/z}
 }
 // Intrinsic Y-X-Z rotation, including roll around the actual card normal.
 function axes(p){
  const {yaw,pitch}=p.card||defaults(),cy=Math.cos(rad*yaw),sy=Math.sin(rad*yaw);
  const cx=Math.cos(rad*pitch),sx=Math.sin(rad*pitch),cz=Math.cos(rad*p.angle),sz=Math.sin(rad*p.angle);
  const x=[cy,0,-sy],y=[sy*sx,cx,cy*sx],z=[sy*cx,-sx,cy*cx];
  return {right:x.map((v,i)=>v*cz+y[i]*sz),down:y.map((v,i)=>v*cz-x[i]*sz),normal:z,
   // The three ring axes are the derivatives of this rotation order.
   rings:[x,[0,1,0],z]}
 }
 function geometry(p,aspect=p.aspect){
  const {right,down,normal}=axes(p),{pivot,wide}=p.card||defaults(),h=worldHeight(p);
  const origin=position(p),u=right.map(v=>v*h*aspect*wide),v=down.map(v=>v*h);
  const corner=add(add(origin,u,-pivot[0]),v,-pivot[1]);
  return {origin,normal,corner,u,v,point:(x,y)=>add(add(corner,u,x),v,y)}
 }
 function pivot(p,uv,aspect=p.aspect){
  const center=geometry(p,aspect).point(...uv),next=place(p,center);
  return next&&{...next,card:{...p.card,pivot:uv.slice()}}
 }
 function cameraPoint(p,n,point){
  const frame=at(p,n);
  return frame&&add(rotate(frame.r,point),frame.t)
 }
 function screen(p,n,point){
  const q=cameraPoint(p,n,point);
  if(!q||q[2]<=1e-8)return;
  const {width,height}=p.camera.source,k=at(p,n).f/q[2];
  return [q[0]*k+width/2,q[1]*k+height/2]
 }
 // Clip in homogeneous coordinates before the perspective divide. Keep
 // the original UV mapping, including when the first corner is behind us.
 function projected(matrix,back){
  const near=1e-7;
  const points=unit.map(([x,y])=>[0,3,6].map(i=>matrix[i]*x+matrix[i+1]*y+matrix[i+2]));
  const clipped=points.some(p=>p[2]<near),corners=[];
  for(let i=0;i<4;i++){
   const a=points[i],b=points[(i+1)%4];
   if(a[2]>=near)corners.push([a[0]/a[2],a[1]/a[2]]);
   if((a[2]<near)===(b[2]<near))continue;
   const t=(near-a[2])/(b[2]-a[2]);
   corners.push([(a[0]+t*(b[0]-a[0]))/near,(a[1]+t*(b[1]-a[1]))/near])
  }
  if(corners.length<3||!corners.every(q=>q.every(finite)))return;
  return {matrix:clipped?matrix:matrix.map(x=>x/matrix[8]),corners,back,clipped}
 }
 // Build K[R|t] times the fixed plane directly. This preserves signed
 // foreshortening and back faces without fitting a quad at a grazing angle.
 function sample(p,n,aspect,fixAt=n){
  const frame=at(p,n,fixAt);
  if(!frame)return;
  const {corner,u,v,normal}=geometry(p,aspect),{width,height}=p.camera.source;
  const a=rotate(frame.r,u),b=rotate(frame.r,v),c=add(rotate(frame.r,corner),frame.t);
  const side=dot(rotate(frame.r,normal),c);
  if(Math.abs(side)<1e-12)return;
  const m=[];
  for(let i=0;i<2;i++)for(const pt of [a,b,c])m.push(pt[i]*frame.f+pt[2]*(i?height:width)/2);
  const face=projected([...m,a[2],b[2],c[2]],side<0);
  if(!face)return;
  return {frame:n,...face,confidence:frame.confidence,held:false,hold:false,occluded:false,
   edited:false,extrapolated:false,reason:frame.confidence<.7?'相机参照偏弱':''}
 }
 // A one-shot placement suggestion only. The orientation is the mean
 // direction from the shot's camera centres toward the fixed world pivot.
 function suggest(p){
  const o=position(p),sum=[0,0,0];
  for(const frame of p.camera.frames){
   const {r,t}=frame;
   const ray=o.map((v,i)=>v+r[i]*t[0]+r[3+i]*t[1]+r[6+i]*t[2]);
   const length=Math.hypot(...ray);
   if(length>1e-8&&dot(ray,r.slice(6))>0)
    for(let i=0;i<3;i++)sum[i]+=frame.confidence*ray[i]/length
  }
  const [x,y,z]=sum;
  if(Math.hypot(...sum)<1e-8)return;
  return {yaw:Math.atan2(x,z)/rad,pitch:Math.atan2(-y,Math.hypot(x,z))/rad}
 }
 return {defaults,fixed,position,place,worldHeight,axes,geometry,pivot,screen,cameraPoint,projected,sample,suggest}
})();
if(typeof module!=='undefined')module.exports=SpaceCard;
