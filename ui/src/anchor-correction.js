// Sparse corrections are in native source frames. They never replace the
// solve, the tracked wall, or a card's immutable world transform.
const AnchorCorrection=(()=>{
 const fields=['dx','dy','scale','roll'],lensFields=[...fields,'pitch','yaw'];
 const names=lens=>lens?lensFields:fields;
 const zero=(lens=false)=>({dx:0,dy:0,scale:100,roll:0,...(lens?{pitch:0,yaw:0}:{})});
 const blank=(v,lens=false)=>names(lens).every(k=>v[k]===(k==='scale'?100:0));
 const between=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b;
 const exact=(o,keys)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
 function valid(track,s,lens=false){
  if(!s||!exact(track,['v','keys'])||track.v!==1||!Array.isArray(track.keys)||
   !track.keys.length||track.keys.length>s.end-s.start)return false;
  let previous=s.start-1;
  for(const k of track.keys){
   if(!exact(k,['frame','radius',...names(lens)])||!Number.isSafeInteger(k.frame)||
    k.frame<=previous||k.frame>=s.end||!Number.isSafeInteger(k.radius)||!between(k.radius,0,s.fps*2)||
    !between(k.dx,-4*s.width,4*s.width)||!between(k.dy,-4*s.height,4*s.height)||
    !between(k.scale,1,10000)||!between(k.roll,-360,360)||
    lens&&(!between(k.pitch,-360,360)||!between(k.yaw,-360,360)))return false;
   previous=k.frame
  }
  return true
 }
 function index(keys,n){
  let l=0,r=keys.length;
  while(l<r){
   const m=(l+r)>>1;
   if((keys[m].frame??keys[m])<n)l=m+1;else r=m
  }
  return l
 }
 function put(track,n,value){
  const keys=track?track.keys.slice():[],i=index(keys,n);
  keys.splice(i,keys[i]?.frame===n?1:0,...(value?[{...value,frame:n}]:[]));
  return keys.length?{v:1,keys}:undefined
 }
 function replace(p,name,track){
  const next={...p};
  if(track)next[name]=track;else delete next[name];
  return next
 }
 const weight=x=>x>=1?0:1-x*x*(3-2*x);
 // Exactly the requested number of frames on each side. The next one is
 // untouched. Interpolate deltas only, and never cross a tracking break.
 function at(track,n,breaks){
  if(!track)return;
  const keys=track.keys,i=index(keys,n);
  if(keys[i]?.frame===n)return keys[i];
  // Single-frame overrides must not shorten another key's falloff.
  let left=i-1,right=i;
  // At the supported 30/60 fps nothing more than 120 frames away can
  // contribute to a sample or shorten the opposite ramp.
  while(keys[left]?.radius===0&&n-keys[left].frame<=120)left--;
  while(keys[right]?.radius===0&&keys[right].frame-n<=120)right++;
  const a=keys[left],b=keys[right];
  const allowed=k=>k&&k.radius&&(!breaks?.length||
   index(breaks,k.frame+1)===index(breaks,n+1));
  const prev=allowed(a),next=allowed(b),gap=prev&&next?b.frame-a.frame:Infinity;
  const l=prev?weight((n-a.frame)/Math.min(a.radius+1,gap)):0;
  const r=next?weight((b.frame-n)/Math.min(b.radius+1,gap)):0;
  if(!l&&!r)return;
  const out=zero(Object.hasOwn(a||b,'yaw'));
  for(const k of Object.keys(out)){
   const start=out[k];
   out[k]+=(l?l*(a[k]-start):0)+(r?r*(b[k]-start):0)
  }
  return out
 }
 function camera(frame,key){
  if(!frame||!key||!key.pitch&&!key.yaw)return frame;
  // A single optical rotation acts on the whole camera, including t. The
  // world-space camera centre -R^T t is therefore invariant.
  const a=key.pitch*Math.PI/180,b=key.yaw*Math.PI/180;
  const x=Math.cos(a),y=Math.sin(a),u=Math.cos(b),v=Math.sin(b);
  const rows=[[u,v*y,v*x],[0,x,-y],[-v,u*y,u*x]];
  const times=([i,j,k],m,col,step)=>i*m[col]+j*m[col+step]+k*m[col+step*2];
  return {...frame,r:rows.flatMap(row=>[0,1,2].map(i=>times(row,frame.r,i,3))),
   t:rows.map(row=>times(row,frame.t,0,1))}
 }
 const middle=s=>[s.width/2,s.height/2];
 function affine(key,[x,y]){
  if(!key||blank(key))return;
  const angle=key.roll*Math.PI/180,a=key.scale*.01*Math.cos(angle),b=key.scale*.01*Math.sin(angle);
  return [a,b,x+key.dx-a*x+b*y,y+key.dy-b*x-a*y]
 }
 const point=(m,[x,y])=>m?[m[0]*x-m[1]*y+m[2],m[1]*x+m[0]*y+m[3]]:[x,y];
 function undoCenter(pt,s,local,lens){
  // A local rotation and uniform scale pivot around the layer itself.
  const x=pt[0]-(local?.dx||0),y=pt[1]-(local?.dy||0);
  const m=affine(lens,middle(s));
  if(!m)return [x,y];
  const [a,b,tx,ty]=m,d=a*a+b*b;
  return [(a*(x-tx)+b*(y-ty))/d,(a*(y-ty)-b*(x-tx))/d]
 }
 function transform(pose,m){
  if(!m)return pose;
  const [a,b,x,y]=m,v=pose.matrix,out=v.slice();
  for(let i=0;i<3;i++){
   out[i]=a*v[i]-b*v[i+3]+x*v[i+6];
   out[i+3]=b*v[i]+a*v[i+3]+y*v[i+6]
  }
  return {...pose,matrix:out,corners:pose.corners.map(pt=>point(m,pt))}
 }
 function apply(pose,s,pivot,local,lens){
  if(!pose||!local&&!lens)return pose;
  const group=affine(lens,middle(s));
  const origin=pivot?.every(Number.isFinite)?point(group,pivot):middle(s);
  const next=transform(transform(pose,group),affine(local,origin));
  return {...next,corrected:true,edited:!!pose.edited||local?.frame===pose.frame||lens?.frame===pose.frame}
 }
 return {names,zero,blank,valid,put,replace,at,camera,middle,affine,point,undoCenter,apply}
})();
if(typeof module!=='undefined')module.exports=AnchorCorrection;
