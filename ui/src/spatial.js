// Geometric placements use native source coordinates. The original binding
// stays untouched, including any legacy pin or manual corrections.
function createSpatial(A){
 const card=typeof module!=='undefined'?require('./space-card.js'):SpaceCard;
 const correction=typeof module!=='undefined'?require('./anchor-correction.js'):AnchorCorrection;
 const finite=Number.isFinite,int=Number.isSafeInteger;
 const keys=(o,s)=>!!o&&typeof o==='object'&&!Array.isArray(o)&&
  Object.keys(o).length===s.split(' ').length&&s.split(' ').every(k=>Object.hasOwn(o,k));
 const vec=(a,n)=>Array.isArray(a)&&a.length===n&&a.every(finite);
 const point=p=>vec(p,2);
 const bounded=(p,s)=>point(p)&&p[0]>=0&&p[0]<=s.width&&p[1]>=0&&p[1]<=s.height;
 const within=(n,min,max)=>finite(n)&&n>=min&&n<=max;
 const corners=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]];
 const sameSource=(a,b)=>['width','height','fps','start','end'].every(k=>a[k]===b[k]);
 const identity=[1,0,0,0,1,0,0,0,1];
 function validCamera(c,a){
  if(!keys(c,'version source reference lens model frames samples')||c.version!=='rift.camera/1'||
   !['auto','fixed'].includes(c.lens)||!['perspective','rotation'].includes(c.model))return false;
  const {source:s,reference,frames,samples}=c,spin=c.model==='rotation';
  if(!keys(s,'width height fps start end')||!Object.values(s).every(int)||s.width<1||s.height<1||
   s.width*s.height>4096*2160||![30,60].includes(s.fps)||s.start<0||!int(reference)||reference<s.start||reference>=s.end||
   !Array.isArray(frames)||frames.length!==s.end-s.start||frames.length>600||frames.length<(spin?2:4)||
   !Array.isArray(samples)||samples.length>1200||(spin?samples.length!==0||c.lens!=='fixed':samples.length<12)||
   !samples.every(p=>vec(p,3)&&bounded(p.slice(0,2),s)&&within(p[2],.05,50)))return false;
  if(a&&(a.kind!=='video'||s.fps!==(a.fps||30)||s.end>A.count(a)||
   a.width!==undefined&&(s.width!==a.width||s.height!==a.height)))return false;
  const ref=frames[reference-s.start];
  if(!vec(ref?.r,9)||ref.r.some((v,i)=>Math.abs(v-identity[i])>1e-6)||
     !vec(ref.t,3)||ref.t.some(v=>Math.abs(v)>1e-6))return false;
  return frames.every((v,i)=>{
   if(!keys(v,'frame r t f points error confidence')||v.frame!==s.start+i||
    !vec(v.r,9)||!vec(v.t,3)||!within(v.f,s.width*.045,s.width*10)||
    c.lens==='fixed'&&Math.abs(v.f-ref.f)>1e-5||!int(v.points)||!within(v.points,12,1200)||
    !within(v.error,0,Math.max(s.width,s.height))||!within(v.confidence,0,1)||
    v.t.some(x=>Math.abs(x)>(spin?1e-8:100)))return false;
   const r=v.r;
   for(let j=0;j<3;j++)for(let k=j;k<3;k++){
    let sum=0;
    for(let p=0;p<3;p++)sum+=r[j*3+p]*r[k*3+p];
    if(Math.abs(sum-(j===k?1:0))>1e-5)return false
   }
   return r[0]*(r[4]*r[8]-r[5]*r[7])+r[1]*(r[5]*r[6]-r[3]*r[8])+r[2]*(r[3]*r[7]-r[4]*r[6])>.9999
  })&&(spin||frames.some(v=>Math.hypot(...v.t)>1e-6))
 }
 function rectangle(p,aspect=p.aspect){
  const [x,y]=p.center,r=p.angle*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
  return corners.map(([u,v])=>[x+p.height*(aspect*u*c-v*s),y+p.height*(aspect*u*s+v*c)])
 }
 function transform(m,p){return A.project(m,...p)}
 function inverse(m,p){return A.uv(m,p)}
 const track=(b,mode)=>mode==='plane'?b.base?.tracks.plane:b.air?.camera;
 const active=b=>track(b,b.mode);
 const parameter=b=>b.mode==='plane'?b.wall:b.air;
 const base=b=>b?.v===3?b.base:b||null;
 const foundation=(old,asset,mode)=>old?.v===3?{...old,mode}:
  {v:3,asset,base:base(old),mode,wall:null,air:null,cover:[]};
 function wallMatrix(b,n){
  // The ruler is independent of both sampling region and artwork. Convert
  // the four measured corners once to tracked-plane coordinates.
  const ref=A.sample({...b.base,mode:'plane'},b.wall.frame);
  const next=A.sample({...b.base,mode:'plane'},n);
  if(!ref||!next)return null;
  const q=b.wall.ruler.map(p=>transform(next.matrix,inverse(ref.matrix,p)));
  const m=A.matrix(q);
  if(!m)return null;
  // Convert the known-width rectangle from unit-square coordinates to wall units.
  return m.map((v,i)=>i%3===0?v/b.wall.ratio:v)
 }
 function wall(old,n,ruler,ratio,aspect,preserve=false){
  const original=base(old);
  if(!original||!int(n)||!A.matrix(ruler)||!within(ratio,.02,50)||!within(aspect,.001,1000)||
   !ruler.every(p=>bounded(p,original.tracks.plane.source))||!A.sample({...original,mode:'plane'},n))return null;
  const b=foundation(old,original.asset,'plane');
  b.wall={ruler,frame:n,ratio,aspect,center:[ratio/2,.5],height:Math.min(.8,.8*ratio/aspect),angle:0};
  if(old?.wall?.blur!==undefined)b.wall.blur=old.wall.blur;
  if(old?.wall?.fix)b.wall.fix=old.wall.fix;
  if(old?.wall||preserve){
   const prev=old?.wall?projected({...old,mode:'plane'},n):A.sample({...original,mode:'plane'},n);
   const m=wallMatrix(b,n);
   if(prev?.corners&&m){
    const points=prev.corners.map(pt=>inverse(m,pt));
    const h=(points[2][1]+points[3][1]-points[0][1]-points[1][1])/2;
    if(h>0&&points.every(point))Object.assign(b.wall,{center:A.center(points),height:h})
   }
  }
  return b
 }
 function air(old,asset,camera,center,height,aspect){
  const b=foundation(old,asset,'pin');
  b.air={camera,center,height,aspect,angle:0,depth:1,facing:false};
  return b
 }
 function airMatrix(p,n){
  const {camera:c,depth}=p,{source:s}=c,r=c.frames[c.reference-s.start];
  const v=correction.camera(c.frames[n-s.start],correction.at(p.lensFix,n));
  if(!v)return null;
  const x=s.width/2,y=s.height/2,k=depth/r.f;
  // Transform [x,y,1] on a fixed reference-depth plane into the new camera.
  // Do not normalize by a possibly negative homogeneous constant.
  const m=[];
  for(let i=0;i<3;i++){
   const a=v.r[i*3]*k,b=v.r[i*3+1]*k;
   m.push(a,b,v.r[i*3+2]*depth+v.t[i]-x*a-y*b)
  }
  for(let i=0;i<6;i++)m[i]=m[i]*v.f+m[6+i%3]*(i<3?x:y);
  return m
 }
 function map(b,n){return b.mode==='pin'?airMatrix(b.air,n):wallMatrix(b,n)}
 function projected(b,n,aspect,fixAt=n){
  const t=active(b);
  if(!t||!int(n)||n<t.source.start||n>=t.source.end)return;
  if(b.mode==='pin'&&b.air.card)return card.sample(b.air,n,aspect,fixAt);
  const p=parameter(b),m=map(b,n),wall=b.mode==='plane';
  if(!m)return;
  let q;
  if(!wall&&p.facing){
   const z=m[6]*p.center[0]+m[7]*p.center[1]+m[8];
   if(!(z>1e-8))return;
   const f=t.frames[n-t.source.start].f,f0=t.frames[t.reference-t.source.start].f;
   q=rectangle({...p,center:transform(m,p.center),height:p.height*p.depth*f/(z*f0)},aspect)
  }else q=rectangle(p,aspect).map(pt=>transform(m,pt));
  const matrix=A.matrix(q);
  if(!matrix)return;
  const obs=wall?A.sample({...b.base,mode:'plane'},n):t.frames[n-t.source.start];
  const outside=wall&&q.some(pt=>inverse(t.frames[n-t.source.start].matrix,pt).some(v=>v<-.01||v>1.01));
  return {frame:n,corners:q,matrix,confidence:obs.confidence,held:!!obs.held,hold:!!obs.hold,
   occluded:!!obs.occluded,edited:!!obs.edited,extrapolated:outside,
   reason:obs.reason||(obs.confidence<.7?'相机参照偏弱':'')}
 }
 function fixes(b,n){
  const p=parameter(b);
  return [correction.at(p.fix,n,b.mode==='plane'?b.base.tracks.breaks:undefined),correction.at(p.lensFix,n)]
 }
 function sample(b,n,aspect,fixAt=n){
  const pose=projected(b,n,aspect,fixAt);
  if(!pose)return;
  const p=parameter(b);
  if(!p.fix&&!p.lensFix)return pose;
  return correction.apply(pose,active(b).source,transform(pose.matrix,p.card?.pivot||[.5,.5]),...fixes(b,fixAt))
 }
 function withParams(b,changes){
  const key=b.mode==='plane'?'wall':'air';
  return {...b,[key]:{...b[key],...changes}}
 }
 const ratio=(x,y)=>Math.max(x/y,y/x);
 const sides=q=>q.map(([x,y],i)=>[q[(i+1)%4][0]-x,q[(i+1)%4][1]-y]);
 const lengths=v=>v.map(e=>Math.hypot(...e));
 const taper=d=>Math.max(ratio(d[0],d[2]),ratio(d[1],d[3]));
 // Inspect the fixed plane across the shot. These are placement aids only.
 // Never animate the size, orientation or perspective to meet a threshold.
 function distortion(b){
  const wall=b.mode==='plane',fixed=wall?b:withParams(b,{facing:false});
  const p=parameter(fixed),aspect=p.aspect*(p.card?.wide??1),t=active(fixed),{width,height}=t.source;
  let worst;
  for(const {frame} of t.frames){
   const pose=sample(fixed,frame);
   if(!pose){
    if(p.card)continue;
    return {frame,risk:true,invalid:true}
   }
   if(pose.clipped)continue;
   const q=pose.corners;
   if([0,1].some(i=>q.every(pt=>pt[i]<0)||q.every(pt=>pt[i]>(i?height:width))))continue;
   const v=sides(q),d=lengths(v),edge=taper(d);
   const stretch=ratio((d[0]+d[2])/(d[1]+d[3]),aspect);
   const skew=Math.max(...v.map(([x,y],i)=>{
    const j=(i+1)%4;
    return Math.abs(x*v[j][0]+y*v[j][1])/(d[i]*d[j])
   }));
   // For a wall the oblique angle is intentional. For free type also
   // flag 25% taper, 20% stretch or 12° shear in fixed orientation.
   const score=wall?(edge-1)/.5:Math.max((edge-1)/.25,(stretch-1)/.2,skew/Math.sin(Math.PI/15));
   if(!worst||score>worst.score)worst={frame,taper:edge,stretch,skew,score,risk:score>1}
  }
  return worst
 }
 // A single uniform reduction in wall coordinates brings opposite sides
 // closer in apparent length while keeping vanishing points and position.
 function fitWall(b){
  if(b.mode!=='plane')return;
  const matrices=active(b).frames.map(p=>sample(b,p.frame)?.matrix);
  if(matrices.some(m=>!m))return;
  function fits(scale){
   const pts=corners.map(([u,v])=>[.5+scale*u,.5+scale*v]);
   return matrices.every(m=>taper(lengths(sides(pts.map(pt=>transform(m,pt)))))<=1.5)
  }
  if(fits(1))return 1;
  let low=0,high=1;
  for(let i=0;i<12;i++){
   const k=(low+high)/2;
   if(fits(k))low=k;else high=k
  }
  return low
 }
 function move(b,n,pt){
  const m=map(b,n);
  if(!m)return null;
  const center=inverse(m,correction.undoCenter(pt,active(b).source,...fixes(b,n)));
  if(!point(center)||!point(transform(m,center)))return null;
  return withParams(b,{center})
 }
 function valid(b,asset){
  if(!keys(b,'v asset mode base wall air cover')||b.v!==3||!int(b.asset)||b.asset<0||!['pin','plane'].includes(b.mode)||
     !asset||!parameter(b)||!Array.isArray(b.cover))return false;
  const {base,wall,air}=b;
  if(base!==null&&(![1,2].includes(base?.v)||base.asset!==b.asset||!A.valid(base,asset)))return false;
  const fields=(p,names,s)=>{
   if(!p)return false;
   if(Object.hasOwn(p,'fix')){
    if(!correction.valid(p.fix,s))return false;
    names+=' fix'
   }
   if(Object.hasOwn(p,'lensFix')){
    if(p!==air||!p.card||!correction.valid(p.lensFix,s,true))return false;
    names+=' lensFix'
   }
   return keys(p,names)||(keys(p,names+' blur')&&within(p.blur,0,200))
  };
  const geometry=p=>point(p.center)&&p.center.every(x=>Math.abs(x)<1e6)&&within(p.angle,-360,360)&&
    within(p.height,1e-5,1e6)&&within(p.aspect,.001,1000);
  if(wall!==null){
   if(!base||!fields(wall,'frame ruler ratio aspect center height angle',base.tracks.plane.source)||!int(wall.frame)||
    !geometry(wall)||!within(wall.ratio,.02,50)||!A.matrix(wall.ruler)||
    !wall.ruler.every(pt=>bounded(pt,base.tracks.plane.source))||
    !A.sample({...base,mode:'plane'},wall.frame))return false
  }
  if(air!==null){
   const hasCard=!!air&&Object.hasOwn(air,'card');
   if(!fields(air,'camera center height aspect angle depth facing'+(hasCard?' card':''),air?.camera?.source)||!geometry(air)||
    !validCamera(air.camera,asset)||!within(air.depth,.05,50)||typeof air.facing!=='boolean'||
    air.camera.model==='rotation'&&air.depth!==1||
    base&&!sameSource(base.tracks.plane.source,air.camera.source))return false
   if(hasCard){
    const c=air.card;
    if(air.facing||!keys(c,'v pitch yaw wide pivot lock')||c.v!==1||typeof c.lock!=='boolean'||
     !within(c.pitch,-360,360)||!within(c.yaw,-360,360)||!within(c.wide,.0001,10000)||
     !point(c.pivot)||!c.pivot.every(x=>within(x,-100,100)))return false
   }
  }
  const {source:s}=active(b);
  if(b.cover.length>s.end-s.start||!b.cover.every((item,i)=>keys(item,'frame polygon')&&
   int(item.frame)&&item.frame>=(i?b.cover[i-1].frame+1:s.start)&&item.frame<s.end&&
   Array.isArray(item.polygon)&&within(item.polygon.length,3,100)&&item.polygon.every(pt=>bounded(pt,s))))return false;
  for(const mode of ['pin','plane']){
   const target={...b,mode};
   if(!parameter(target))continue;
   // Visibility is per frame. A rigid card can turn edge-on or leave the
   // camera frustum without invalidating its transform or the project.
   if(mode==='pin'&&air?.card)continue;
   for(let n=s.start;n<s.end;n++)if(!sample(target,n))return false
  }
  return true
 }
 function exportTrack(b){
  const t=active(b);
  const frames=[];
  for(const {frame} of t.frames){
   const pose=sample(b,frame);
   if(!pose||pose.clipped||pose.back||!A.matrix(pose.corners))return null;
   const {corners,matrix,held,occluded,confidence}=pose;
   frames.push({frame,corners,matrix,held,occluded,confidence})
  }
  return {version:'rift.anchor/1',mode:'plane',engine:t.engine||'lk',source:t.source,
   reference:t.reference,frames,manual:[]}
 }
 return {valid,validCamera,sameSource,active,parameter,base,wall,air,wallMatrix,airMatrix,map,card,correction,fixes,
  sample,move,withParams,distortion,fitWall,rectangle,exportTrack}
}
if(typeof module!=='undefined')module.exports=createSpatial;
