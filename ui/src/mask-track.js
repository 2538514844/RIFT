// Source-space tracking. A similarity matrix [a,b,x,y] maps reference
// pixels to another native frame, independently of camera/keyframe edits.
const MaskTrack=(()=>{
 const G=typeof module!=='undefined'?require('./geometry.js'):Geometry;
 const contours=typeof module!=='undefined'?require('./video-matte.js'):VideoMatte;
 const identity=[1,0,0,0];
 const sq=x=>x*x;
 function valid(track){
  if(contours.isTrack(track))return contours.valid(track);
  return !!track&&track.v===1&&Object.keys(track).every(k=>k==='v'||k==='samples')&&
   Array.isArray(track.samples)&&track.samples.length>0&&track.samples.length<=36000&&
   track.samples.every((a,i)=>Array.isArray(a)&&a.length===5&&a.every(Number.isFinite)&&
    Number.isInteger(a[0])&&a[0]>=0&&a[0]<36000&&(!i||a[0]>track.samples[i-1][0])&&
    Math.abs(a[1])<=12&&Math.abs(a[2])<=12&&a[3]>=.05&&a[3]<=12&&Math.abs(a[4])<=180)
 }
 function at(track,frame){
  if(!track||contours.isTrack(track))return [frame,0,0,1,0];
  const s=track.samples;
  if(frame<=s[0][0])return s[0];
  if(frame>=s.at(-1)[0])return s.at(-1);
  let i=0,j=s.length-1;
  while(j-i>1){
   const k=(i+j)>>1;
   if(s[k][0]<=frame)i=k;else j=k
  }
  const a=s[i],b=s[j],u=(frame-a[0])/(b[0]-a[0]);
  const pose=a.map((v,k)=>v+u*(k===4?(b[k]-v+540)%360-180:b[k]-v));
  if(pose[4]>180)pose[4]-=360;
  if(pose[4]<-180)pose[4]+=360;
  return pose
 }
 function apply(rect,[,dx,dy,k,deg]){
  const sign=!!rect.flipX===!!rect.flipY?1:-1;
  return {...rect,...G.point(rect,dx*rect.w,dy*rect.h),w:rect.w*k,h:rect.h*k,rot:rect.rot+deg*sign}
 }
 // Compose the match with any existing motion at the user's starting frame.
 function encode(frame,[a,b,x,y],w,h,[,dx,dy,s,r]=[0,0,0,1,0]){
  const u=(dx+.5)*w,v=(dy+.5)*h;
  const round=v=>Math.round(v*1e6)/1e6;
  return [frame,round((a*u-b*v+x)/w-.5),round((b*u+a*v+y)/h-.5),round(s*Math.hypot(a,b)),
   round((r+Math.atan2(b,a)*180/Math.PI+540)%360-180)]
 }
 function select(src,alpha,w,h){
  // Rank corner responses inside the actual mask. Reserve spatially distinct
  // anchors so that a single textured arm does not dominate the estimate.
  const luma=new Uint8Array(w*h),points=[];
  for(let i=0;i<luma.length;i++)luma[i]=(54*src[4*i]+183*src[4*i+1]+19*src[4*i+2])>>8;
  for(let y=5;y<h-5;y++)for(let x=5;x<w-5;x++){
   const k=y*w+x;
   if(alpha[k]<128)continue;
   let xx=0,yy=0,xy=0;
   for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
    const j=k+v*w+u,X=luma[j+1]-luma[j-1],Y=luma[j+w]-luma[j-w];
    xx+=X*X;yy+=Y*Y;xy+=X*Y
   }
   const score=(xx*yy-xy*xy)/(xx+yy+1);
   if(score>120)points.push({x,y,score})
  }
  points.sort((p,q)=>q.score-p.score);
  const out=[],dist=Math.max(5,Math.min(w,h)/32);
  for(const p of points){
   if(out.some(q=>sq(q.x-p.x)+sq(q.y-p.y)<sq(dist)))continue;
   out.push(p);if(out.length>=56)break
  }
  return out
 }
 function consensus(matches,motion,positionOnly){
  if(matches.length<3)return null;
  let best=-1,good;
  const target=Math.hypot(motion[0],motion[1]);
  function vote(a,b,tx,ty){
   const size=Math.hypot(a,b)/target;
   if(size<.8||size>1.25||(motion[0]*a+motion[1]*b)/(size*target*target)<.93)return;
   let total=0;
   for(const {x,y,u,v} of matches){
    const d=sq(a*x-b*y+tx-u)+sq(b*x+a*y+ty-v);
    if(d<9)total+=1-d/12
   }
   if(total<=best)return;
   best=total;good=[a,b,tx,ty]
  }
  for(let i=0;i<matches.length;i++){
   const p=matches[i];
   vote(motion[0],motion[1],p.u-motion[0]*p.x+motion[1]*p.y,p.v-motion[1]*p.x-motion[0]*p.y);
   if(positionOnly)continue;
   for(let j=0;j<i;j++){
    const q=matches[j],x=p.x-q.x,y=p.y-q.y,u=p.u-q.u,v=p.v-q.v;
    const d=x*x+y*y;if(d<100)continue;
    const a=(u*x+v*y)/d,b=(v*x-u*y)/d;
    vote(a,b,p.u-a*p.x+b*p.y,p.v-b*p.x-a*p.y)
   }
  }
  const [a,b,tx,ty]=good;
  const group=matches.filter(p=>sq(a*p.x-b*p.y+tx-p.u)+sq(b*p.x+a*p.y+ty-p.v)<9);
  if(group.length<3||group.length<matches.length*.38)return null;
  const mean=k=>group.reduce((v,p)=>v+p[k],0)/group.length;
  const x=mean('x'),y=mean('y'),u=mean('u'),v=mean('v');
  let A=0,B=0,D=0;
  for(const p of group){
   const i=p.x-x,j=p.y-y;
   A+=i*(p.u-u)+j*(p.v-v);B+=i*(p.v-v)-j*(p.u-u);D+=i*i+j*j
  }
  const f=positionOnly||D<64?1:A/D,g=positionOnly||D<64?0:B/D;
  return {matrix:[f,g,u-f*x+g*y,v-g*x-f*y],inliers:group.length}
 }
 function tracker(src,alpha,w,h,positionOnly=false){
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<16||h<16||w*h>1024*1024||src.length!==4*w*h||alpha.length!==w*h)
   throw Error('跟踪画面无效');
  const anchors=select(src,alpha,w,h);
  if(anchors.length<3)throw Error('蒙版内可跟踪的细节不足，请扩大选区或换一帧');
  let last=identity,dx=0,dy=0;
  function step(next){
   if(next.length!==src.length)throw Error('跟踪画面尺寸不一致');
   const [a,b,tx,ty]=last,coarse=[],fine=[];
   for(let j=-4;j<=4;j+=2)for(let i=-4;i<=4;i+=2){
    const shift=[(j*w+i)*4,(Math.round(i*b+j*a)*w+Math.round(i*a-j*b))*4];
    fine.push(shift);if(i%4===0||j%4===0)coarse.push(shift)
   }
   const margin=1+Math.ceil((Math.abs(a)+Math.abs(b))*4),matches=[];
   for(const {x,y} of anchors){
    const center=(y*w+x)*4,px=Math.round(a*x-b*y+tx+dx),py=Math.round(b*x+a*y+ty+dy);
    let best=Infinity,bx=px,by=py;
    function cost(X,Y,offsets){
     if(X<margin||Y<margin||X>=w-margin||Y>=h-margin)return Infinity;
     const c=(Y*w+X)*4;
     let e=0;
     for(let i=0;i<offsets.length;i++){
      const l=center+offsets[i][0],r=c+offsets[i][1];
      e+=Math.abs(src[l]-next[r])+Math.abs(src[l+1]-next[r+1])+Math.abs(src[l+2]-next[r+2])
     }
     return e/(3*offsets.length)
    }
    function search(X,Y,radius,stride,offsets){
     for(let v=Y-radius;v<=Y+radius;v+=stride)for(let u=X-radius;u<=X+radius;u+=stride){
      const e=cost(u,v,offsets)+.012*(sq(u-px)+sq(v-py));
      if(e<best){best=e;bx=u;by=v}
     }
    }
    search(px,py,24,3,coarse);
    best=Infinity;search(bx,by,3,1,fine);
    const error=cost(bx,by,fine);
    if(!(error<28))continue;
    const sub=(i,j)=>{
     const l=cost(bx-i,by-j,fine),r=cost(bx+i,by+j,fine);
     return Number.isFinite(l+r)?Math.max(-.5,Math.min(.5,(l-r)/(2*Math.max(.01,l+r-2*error)))):0
    };
    matches.push({x,y,u:bx+sub(1,0),v:by+sub(0,1)})
   }
   const fit=consensus(matches,last,positionOnly);
   if(!fit||fit.inliers<anchors.length*.23)return null;
   const [c,d,X,Y]=fit.matrix;
   const scale=Math.hypot(c,d);
   if(scale<.15||scale>6)return null;
   dx=G.clamp(X-tx+(c-a)*w/2-(d-b)*h/2,[-18,18]);
   dy=G.clamp(Y-ty+(d-b)*w/2+(c-a)*h/2,[-18,18]);
   last=fit.matrix;
   return {...fit,confidence:fit.inliers/anchors.length}
  }
  return {step,count:anchors.length}
 }
 return {valid,at,apply,encode,tracker}
})();
if(typeof module!=='undefined')module.exports=MaskTrack;
