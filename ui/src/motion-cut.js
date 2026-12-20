// Use changes observed against a registered background, not the position
// of a particular subject or a game-specific colour palette.
const MotionCut=(()=>{
 const tracking=typeof module!=='undefined'?require('./mask-track.js'):MaskTrack;
 const cut=typeof module!=='undefined'?require('./local-cut.js'):LocalCut;
 function neighbours(count,fps,frame){
  const values=new Set();
  for(const t of [-.2,-.1,.1,.2,-.3,.3,-.05,.05]){
   const n=frame+Math.round(t*fps);
   if(n>=0&&n<count&&n!==frame)values.add(n);
   if(values.size===4)break
  }
  return [...values].sort((a,b)=>a-b)
 }
 function residual(src,other,w,h,edges){
  let track;
  try{track=tracking.tracker(src,edges,w,h).step(other)}catch{/* No background corners. */}
  // A few points on protruding limbs cannot establish camera motion.
  const [a,b,u,v]=track?.confidence>.33&&track.inliers>=9?track.matrix:[1,0,0,0];
  const delta=new Float32Array(w*h);
  let changes=0,strong=0,live=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const k=y*w+x,i=k*4;
   if(src[i+3]<16)continue;
   const X=Math.round(a*x-b*y+u),Y=Math.round(b*x+a*y+v);
   if(X<1||X>=w-1||Y<1||Y>=h-1||other[(Y*w+X)*4+3]<16)continue;
   // Allow one pixel of local misregistration and compression noise.
   let d=1e6;
   for(let j=Y-1;j<=Y+1;j++)for(let r=X-1;r<=X+1;r++){
    const q=(j*w+r)*4;
    d=Math.min(d,(src[i]-other[q])**2+(src[i+1]-other[q+1])**2+(src[i+2]-other[q+2])**2)
   }
   delta[k]=Math.max(0,Math.min(1,(Math.sqrt(d)-8)/38));
   live++;
   if(delta[k]>.2)changes++;
   if(delta[k]>.9)strong++
  }
  // Reject cuts, severe camera changes and incompatible frames.
  if(live>64&&changes<live*.58&&strong<live*.34)return delta
 }
 function smooth(input,out,r,w,h,vertical){
  const step=vertical?w:1,cols=vertical?w:h,rows=vertical?h:w;
  for(let j=0;j<cols;j++){
   let start=vertical?j:j*w,sum=0;
   for(let i=-r;i<rows;i++){
    if(i+r<rows)sum+=input[start+(i+r)*step];
    if(i>r)sum-=input[start+(i-r-1)*step];
    if(i>=0)out[start+i*step]=sum/(2*r+1)
   }
  }
 }
 function predict(data,w,h,near){
  const n=w*h;
  if(!Number.isInteger(w)||!Number.isInteger(h)||w<16||h<16||n>262144||
    data.length!==4*n||near.length<2||near.length>4||near.some(s=>s.length!==data.length))return;
  const edges=new Uint8Array(n),pred=new Float32Array(n);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const i=y*w+x;
   if((x<w*.23||x>w*.77||y<h*.12||y>h*.88)&&data[i*4+3]>128)edges[i]=255
  }
  const samples=near.map(other=>residual(data,other,w,h,edges)).filter(Boolean);
  if(samples.length<2)return;
  // The lower median suppresses trails on background newly uncovered by
  // a moving object. Keep a little weight for nearby low-contrast detail.
  let mass=0;
  for(let i=0;i<n;i++){
   let lo=1,second=1,hi=0;
   for(const s of samples){
    const v=s[i];
    if(v<lo){second=lo;lo=v}else if(v<second)second=v;
    if(v>hi)hi=v
   }
   mass+=pred[i]=.6*(samples.length>2?second:lo)+.25*lo+.15*hi
  }
  if(mass<n*.003||mass>n*.4)return;
  const field=new Float32Array(n),temp=new Float32Array(n);
  const r=Math.max(2,Math.round(Math.min(w,h)*.044));
  smooth(pred,temp,r,w,h,false);smooth(temp,field,r,w,h,true);
  // Flat clothing can move without changing colour at its centre. When
  // the outer strips share a smooth background, use their colour gradient
  // to extend motion evidence through a contiguous contrasting object.
  const extended=new Float32Array(n);
  smooth(field,temp,3*r,w,h,false);smooth(temp,extended,3*r,w,h,true);
  const clear=new Uint8Array(h);
  const contrast=(x,y)=>{
   const j=y*w*4,k=j+4*(w-1),i=j+4*x,t=x/(w-1);
   let d=0;
   for(let c=0;c<3;c++)d+=(data[i+c]-data[j+c]*(1-t)-data[k+c]*t)**2;
   return d
  };
  for(let y=0;y<h;y++){
   let count=0;
   for(let j=0;j<12;j++){
    const x=Math.floor(w*j/80);
    if(contrast(x,y)<120&&contrast(w-1-x,y)<120)count++
   }
   if(count>=10)clear[y]=1
  }
  const flat=clear.reduce((a,b)=>a+b,0)>h*.75;
  const map=new Uint8ClampedArray(320*320);
  for(let y=0;y<320;y++)for(let x=0;x<320;x++){
   const X=Math.floor((x+.5)*w/320),Y=Math.floor((y+.5)*h/320),i=Y*w+X;
   let value=(pred[i]*.32+field[i]*.68-.15)*550;
   if(flat&&clear[Y]&&extended[i]>.025&&contrast(X,Y)>1200)value=Math.max(value,extended[i]*3100);
   map[y*320+x]=value
  }
  if(!map.some(v=>v>=222))return;
  const result=cut.suggest(data,w,h,[0,0,1,1],map);
  const fraction=area(result)/n;
  if(fraction>=.009&&fraction<=.55)return result
 }
 const area=r=>r.runs.reduce((a,v,i)=>i%2?a+v:a,0);
 function rank(still,moving){
  if(!moving)return still?[{name:'整图',region:still}]:[];
  const subject={name:'运动',region:moving};
  if(!still)return [subject];
  const model={name:'整图',region:still};
  const alpha=cut.pixels(still),beta=cut.pixels(moving);
  let overlap=0;
  for(let i=0;i<alpha.length;i++)if(alpha[i]&&beta[i])overlap++;
  const s=area(still),m=area(moving);
  if(overlap>.87*(s+m-overlap))return [model];
  // Prefer the model on close calls. A substantially larger independent
  // motion usually means the saliency model found a small distraction.
  const distinct=overlap<.4*s;
  if(m>(distinct?1.16:1.8)*s&&m>alpha.length*.024&&s<alpha.length*.16)return [subject,model];
  return [model,subject]
 }
 return {neighbours,predict,rank}
})();
if(typeof module!=='undefined')module.exports=MotionCut;
