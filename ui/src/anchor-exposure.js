// Center the exposure on the displayed pose. Directions come from native
// adjacent frames, never the last frame the player happened to draw.
const AnchorExposure=(()=>{
 const A=typeof module!=='undefined'?require('./anchor.js'):Anchor25;
 const distance=(p,q)=>Math.hypot(p[0]-q[0],p[1]-q[1]);
 const peak=(p,q)=>Math.max(...p.corners.map((pt,i)=>distance(pt,q.corners[i])));
 const safe=p=>p&&!p.clipped&&!p.hold&&!p.held&&p.confidence>=.3;
 function plan(b,pose,aspect){
  if(b?.v!==3||!safe(pose))return;
  const strength=A.spatial.parameter(b).blur;
  if(!(Number.isFinite(strength)&&strength>0&&strength<=200))return;
  const s=A.active(b).source,n=pose.frame,size=Math.max(s.width,s.height);
  const breaks=b.mode==='plane'?b.base.tracks.breaks:null;
  function adjacent(frame){
   if(frame<s.start||frame>=s.end||breaks?.includes(Math.max(frame,n)))return;
   // Measure the underlying camera motion in the current correction.
   // A one-frame repair must not add a trail to its untouched neighbour.
   const p=A.spatial.sample(b,frame,aspect,n);
   if(safe(p)&&!!p.back===!!pose.back&&peak(p,pose)<size*.32)return p
  }
  // Backwards differences follow the exposure visible on a recorded frame.
  // A forward sample is safe only at the start of the tracked shot.
  let other=adjacent(n===s.start?n+1:n-1);
  if(!other)return;
  const still=size/3840;
  if(peak(other,pose)<still){
   // A single duplicated source frame between moves must keep the same
   // exposure as its twin. A stationary interval has no trail.
   if(n<=s.start+1||breaks?.includes(n-1))return;
   const next=adjacent(n+1);
   if(!next||peak(next,pose)<still)return;
   other=adjacent(n-2);
   if(!other||peak(other,pose)<still)return
  }
  const c=pose.corners;
  const height=(distance(c[0],c[3])+distance(c[1],c[2]))*.5;
  // Keep thin verticals legible even when a rapid turn crosses several
  // character widths in a single exposure.
  const cap=Math.min(size*.015,height*.125)*Math.sqrt(strength/65);
  const shutter=.42*strength/100;
  if(Math.min(cap,peak(other,pose)*shutter)<size/3200)return;
  return {other,pose,shutter,cap}
 }
 function multiply(a,b){
  return a.map((_,i)=>{
   const r=i-i%3,j=i%3;
   return a[r]*b[j]+a[r+1]*b[j+3]+a[r+2]*b[j+6]
  })
 }
 function adjugate([a,b,c,d,e,f,g,h,j]){
  return [e*j-f*h,c*h-b*j,b*f-c*e,f*g-d*j,a*j-c*g,c*d-a*f,d*h-e*g,b*g-a*h,a*e-b*d]
 }
 // nativeToPixel is the current picture's affine transform. Apply it to
 // both exposures, so a reframing/flip does not change the source shutter.
 function field(plan,nativeToPixel){
  if(!plan)return;
  const {pose,other,cap,shutter}=plan;
  const a=multiply(nativeToPixel,pose.matrix),b=multiply(nativeToPixel,other.matrix);
  const inv=adjugate(a),det=a[0]*inv[0]+a[1]*inv[3]+a[2]*inv[6];
  if(!Number.isFinite(det)||Math.abs(det)<1e-12)return;
  // A mirrored picture has a negative determinant. Keep the homogeneous
  // divisor positive at the visible face, independent of that reflection.
  const m=multiply(b,inv).map(v=>v/det);
  const scale=Math.hypot(nativeToPixel[0],nativeToPixel[3]);
  const limit=Math.min(cap*scale,96);
  if(!Number.isFinite(limit)||limit<.6||!m.every(Number.isFinite))return;
  return {m,shutter,limit,pad:Math.ceil(limit/2)+1}
 }
 // A per-pixel projective velocity field follows turning and scaling too.
 // Integrate premultiplied colour symmetrically to avoid a positional lag.
 function filter(image,left,top,exposure){
  if(!exposure)return;
  const {width:w,height:h,data:out}=image,{m,shutter,limit}=exposure;
  const src=out.slice(),cap2=limit*limit;
  const a=m[0],b=m[1],c=m[2],d=m[3],e=m[4],f=m[5],g=m[6],j=m[7],k=m[8];
  for(let y=0;y<h;y++){
   const Y=y+top+.5,x0=left+.5;
   let u=a*x0+b*Y+c,v=d*x0+e*Y+f,z=g*x0+j*Y+k;
   for(let x=0;x<w;x++,u+=a,v+=d,z+=g){
    if(!(z>1e-10))continue;
    let dx=(x+x0-u/z)*shutter,dy=(Y-v/z)*shutter;
    const len2=dx*dx+dy*dy;
    if(!(len2>.36))continue;
    const factor=1/Math.sqrt(1+len2/cap2);
    dx*=factor;dy*=factor;
    const radius=.5*Math.max(Math.abs(dx),Math.abs(dy));
    const count=Math.min(24,Math.max(1,Math.ceil(radius)));
    const sx=dx/(2*count+1),sy=dy/(2*count+1);
    // Retain a quarter of the instantaneous exposure at the centre.
    // Both terms use premultiplied colour, including translucent edges.
    const i=(y*w+x)*4,core=src[i+3]*(2*count+1)/3;
    let alpha=core,red=core*src[i],green=core*src[i+1],blue=core*src[i+2];
    for(let tap=-count;tap<=count;tap++){
     const px=x+tap*sx,py=y+tap*sy;
     if(px<=-1||py<=-1||px>=w||py>=h)continue;
     const ix=Math.floor(px),iy=Math.floor(py),fx=px-ix,fy=py-iy;
     const p=(iy*w+ix)*4,q=p+w*4;
     const A=ix>=0&&iy>=0?src[p+3]*(1-fx)*(1-fy):0;
     const B=ix+1<w&&iy>=0?src[p+7]*fx*(1-fy):0;
     const C=ix>=0&&iy+1<h?src[q+3]*(1-fx)*fy:0;
     const D=ix+1<w&&iy+1<h?src[q+7]*fx*fy:0;
     if(A){red+=A*src[p];green+=A*src[p+1];blue+=A*src[p+2]}
     if(B){red+=B*src[p+4];green+=B*src[p+5];blue+=B*src[p+6]}
     if(C){red+=C*src[q];green+=C*src[q+1];blue+=C*src[q+2]}
     if(D){red+=D*src[q+4];green+=D*src[q+5];blue+=D*src[q+6]}
     alpha+=A+B+C+D
    }
    out[i+3]=alpha*.75/(2*count+1);
    if(alpha>0){out[i]=red/alpha;out[i+1]=green/alpha;out[i+2]=blue/alpha}
    else out[i]=out[i+1]=out[i+2]=0
   }
  }
 }
 return {plan,field,filter}
})();
if(typeof module!=='undefined')module.exports=AnchorExposure;
