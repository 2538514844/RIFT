// Local brush math. Coordinates and radii are native source pixels.
// All filters read an immutable input halo and write inside the stroke only.
const RefineBrush=(()=>{
 const R=typeof module==='undefined'?MatteRecipe:require('./refine.js');
 const VM=typeof module==='undefined'?VideoMatte:require('./video-matte.js');
 const clamp=v=>Math.min(255,Math.max(0,Math.round(v)));
 function coverage(w,h,points,radius){
  if(!points.length||!Number.isFinite(radius)||radius<.5||radius>512)throw Error('画笔尺寸无效');
  const mask=new Uint8Array(w*h);
  let x0=w,x1=0,y0=h,y1=0;
  function dab(x,y){
   const l=Math.max(0,Math.floor(x-radius)),r=Math.min(w,Math.ceil(x+radius));
   const u=Math.max(0,Math.floor(y-radius)),d=Math.min(h,Math.ceil(y+radius));
   x0=Math.min(x0,l);x1=Math.max(x1,r);y0=Math.min(y0,u);y1=Math.max(y1,d);
   for(let j=u;j<d;j++)for(let i=l;i<r;i++){
    const s=clamp(255*(radius+.5-Math.hypot(i+.5-x,j+.5-y)));
    if(s>mask[j*w+i])mask[j*w+i]=s
   }
  }
  let [a,b]=points[0];dab(a,b);
  for(const [x,y] of points.slice(1)){
   const count=Math.ceil(Math.hypot(x-a,y-b)/Math.max(.5,radius*.32));
   for(let i=1;i<=count;i++)dab(a+(x-a)*i/count,b+(y-b)*i/count);
   a=x;b=y
  }
  return {mask,x0,x1,y0,y1}
 }
 // Separable Gaussian and extrema. Extend reads past the brush footprint,
 // never seed the next stroke from a preview at reduced resolution.
 function filter(src,w,h,roi,tool,r){
  const {x0,y0,x1,y1}=roi,u=Math.max(0,y0-r),d=Math.min(h,y1+r);
  const a=new Float32Array((x1-x0)*(d-u)),b=new Uint8Array(src.length);
  const flat=tool==='expand'||tool==='shrink',hi=tool==='expand';
  const kernel=Array.from({length:2*r+1},(_,i)=>Math.exp(-2*((i-r)/r)**2));
  function line(n,max,start,stride,data){
   let sum=flat&&!hi?255:0,total=0;
   for(let k=Math.max(-n,-r);k<=Math.min(max-n-1,r);k++){
    const value=data[start+k*stride];
    if(flat)sum=hi?Math.max(sum,value):Math.min(sum,value);
    else{sum+=value*kernel[k+r];total+=kernel[k+r]}
   }
   return flat?sum:sum/total
  }
  const span=x1-x0;
  for(let y=u;y<d;y++)for(let x=x0;x<x1;x++)a[(y-u)*span+x-x0]=line(x,w,y*w+x,1,src);
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(roi.mask[y*w+x]){
   const value=line(y-u,d-u,(y-u)*span+x-x0,span,a);
   b[y*w+x]=clamp(tool==='smooth'?128+2.6*(value-128):value)
  }
  return b
 }
 function localEdge(src,pixels,w,h,x,y,r,restore){
  const k=y*w+x,origin=src[k],color=k*4;
  let mass=0,avg=0,fg=0,bg=0,fr=0,fgreen=0,fb=0,br=0,bgreen=0,bb=0;
  const radius=Math.min(14,Math.max(3,r)),step=radius>7?2:1;
  for(let j=Math.max(0,y-radius);j<=Math.min(h-1,y+radius);j+=step)
   for(let i=Math.max(0,x-radius);i<=Math.min(w-1,x+radius);i+=step){
    const t=j*w+i,alpha=src[t],p=4*t;
    const space=1/(3+(i-x)**2+(j-y)**2);
    const colorDiff=(pixels[p]-pixels[color])**2+(pixels[p+1]-pixels[color+1])**2+(pixels[p+2]-pixels[color+2])**2;
    const sim=space/(1+colorDiff/700);
    mass+=sim;avg+=alpha*sim;
    if(alpha>220){fg+=space;fr+=pixels[p]*space;fgreen+=pixels[p+1]*space;fb+=pixels[p+2]*space}
    if(alpha<35){bg+=space;br+=pixels[p]*space;bgreen+=pixels[p+1]*space;bb+=pixels[p+2]*space}
   }
  if(!fg||!bg)return origin;
  const dr=fr/fg-br/bg,dg=fgreen/fg-bgreen/bg,db=fb/fg-bb/bg;
  const x1=pixels[color]-br/bg,y1=pixels[color+1]-bgreen/bg,z1=pixels[color+2]-bb/bg;
  const contrast=dr*dr+dg*dg+db*db;
  const a=Math.max(0,Math.min(1,(dr*x1+dg*y1+db*z1)/Math.max(1,contrast)));
  const residual=(x1-dr*a)**2+(y1-dg*a)**2+(z1-db*a)**2;
  const confidence=contrast/(contrast+4*residual+320);
  const fitted=255*a*confidence+avg/Math.max(.0001,mass)*(1-confidence);
  return clamp(restore?Math.max(origin,fitted):fitted)
 }
 function stroke(t,r,f,index,options,pixels){
  const {tool,points,radius,amount=100,range=3,samples=[],tolerance=24}=options;
  const {w,h}=t,part=R.layer(f,index),src=R.resolve(t,r,part);
  const roi=coverage(w,h,points,radius),{mask,x0,y0,x1,y1}=roi;
  const color=tool==='colorKeep'||tool==='colorOut';
  if(color&&!samples.length)throw Error('请先用吸管采样，再涂抹需要调整的范围');
  const ref=tool==='restore'?R.decode(t,part.base):null;
  const excluded=tool==='restore'&&part.excluded?R.decode(t,part.excluded):null;
  const field=['smooth','feather','expand','shrink'].includes(tool)?filter(src,w,h,roi,tool,range):null;
  const value=new Uint8Array(src.length);
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   const k=y*w+x,c=mask[k];
   if(!c)continue;
   if(color){
    const i=4*k;
    const near=samples.some(s=>(pixels[i]-s[0])**2+(pixels[i+1]-s[1])**2+(pixels[i+2]-s[2])**2<=3*tolerance*tolerance);
    if(!near){mask[k]=0;continue}
   }
   const old=src[k];
   let next=old;
   if(field)next=field[k];
   else if(tool==='keep'||tool==='colorKeep')next=255;
   else if(tool==='erase'||tool==='colorOut')next=0;
   else if(tool==='restore')next=Math.max(ref[k],excluded?.[k]||0);
   else if(tool==='edge'||tool==='detail')next=localEdge(src,pixels,w,h,x,y,range,tool==='detail');
   else if(!['protect','release','reset','infer','recompute','transfer'].includes(tool))throw Error('未知画笔');
   value[k]=clamp(old+(next-old)*amount*c/25500);
   // Auto filters do not lock neighboring flat pixels they never touched.
   mask[k]=value[k]!==old||(tool==='restore'&&old>0)||['keep','erase','colorOut','colorKeep','protect','release','reset','infer','recompute','transfer'].includes(tool)?255:0
  }
  return {mask:VM.packAlpha(mask),value:VM.packAlpha(value),action:tool==='release'||tool==='reset'?tool:'paint',
   originalRGB:tool==='colorKeep'||tool==='restore'}
 }
 return {coverage,stroke,localEdge,filter}
})();
if(typeof module!=='undefined')module.exports=RefineBrush;
