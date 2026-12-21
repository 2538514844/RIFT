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
 const difference=(s,p,k)=>(p[k]-s[0])**2+(p[k+1]-s[1])**2+(p[k+2]-s[2])**2;
 function distance(list,p,k){
  let best=Infinity;
  for(const s of list)best=Math.min(best,difference(s,p,k));
  return Math.sqrt(best/3)
 }
 // Background starts on the transparent exterior. Foreground starts
 // at the user's stroke, even inside a completely missing component.
 function connected(t,src,roi,pixels,options,guard){
  const {w,h}=t,{mask,x0,x1,y0,y1}=roi;
  const {samples=[],foreground=[],tolerance=24}=options;
  const recover=options.tool==='recover';
  const keep=recover?foreground:samples,veto=recover?samples:foreground;
  if(!keep.length)throw Error(recover?'请先用吸管采样前景色':'请先用吸管采样背景色');
  const fringe=new Uint8Array(src.length),seen=new Uint8Array(src.length);
  const queue=new Int32Array((x1-x0)*(y1-y0));
  let head=0,end=0;
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   const k=y*w+x;
   if(!mask[k]||guard?.[k])continue;
   const d=distance(keep,pixels,4*k);
   if(d>tolerance||distance(veto,pixels,4*k)<=d+Math.max(2,tolerance*.20))continue;
   fringe[k]=1;
   if(!recover&&src[k]<70){queue[end++]=k;seen[k]=1}
  }
  if(recover){
   // Seed only underneath the pointer path, not every matching color
   // inside its radius. Interpolate sparse pointer events on the grid.
   let [u,v]=options.points[0];
   for(const [x,y] of options.points){
    const steps=Math.max(1,Math.ceil(Math.hypot(x-u,y-v)));
    for(let i=1;i<=steps;i++){
     const px=Math.floor(u+(x-u)*i/steps),py=Math.floor(v+(y-v)*i/steps);
     if(px<0||py<0||px>=w||py>=h)continue;
     const k=py*w+px;
     if(fringe[k]&&!seen[k]){queue[end++]=k;seen[k]=1}
    }
    u=x;v=y
   }
  }
  // Permit a soft transition from the sampled exterior, never flood an
  // entire isolated area just because the user brushed within it.
  while(head<end){
   const k=queue[head++],x=k%w;
   function visit(j){
    if(!fringe[j]||seen[j])return;
    const gap=(pixels[k*4]-pixels[j*4])**2+(pixels[k*4+1]-pixels[j*4+1])**2+(pixels[k*4+2]-pixels[j*4+2])**2;
    if(gap>3*Math.max(10,tolerance)**2)return;
    seen[j]=1;queue[end++]=j
   }
   if(x>x0)visit(k-1);
   if(x<x1-1)visit(k+1);
   visit(k-w);visit(k+w)
  }
  return seen
 }
 // Independent rays through the immutable stroke halo. The estimates
 // must explain the input, with samples clear of the uncertain band.
 function endpoints(src,pixels,w,h,x,y,options){
  const radius=Math.min(24,Math.max(4,options.range||4));
  const i=y*w+x,raw=[pixels[i*4],pixels[i*4+1],pixels[i*4+2]];
  let best;
  for(const [u,v] of [[1,0],[0,1],[1,1],[1,-1]]){
   const sample=sign=>{
    const points=[];
    for(let d=radius;d>=Math.max(2,radius-3);d--){
     const a=x+sign*u*d,b=y+sign*v*d;
     if(a<0||b<0||a>=w||b>=h)continue;
     const k=b*w+a;
     if(src[k]<20||src[k]>235)points.push(k)
    }
    if(points.length<2)return;
    const selected=src[points[0]]>127;
    const valid=points.filter(k=>(src[k]>127)===selected);
    if(valid.length<2)return;
    // Use the nearest coherent pair, so an unrelated stripe on the
    // interior of the brush does not dilute the foreground sample.
    let rgb,noise=Infinity;
    for(let i=1;i<valid.length;i++){
     const a=valid[i-1]*4,b=valid[i]*4;
     const gap=Math.hypot(pixels[a]-pixels[b],pixels[a+1]-pixels[b+1],pixels[a+2]-pixels[b+2]);
     if(gap<=noise){noise=gap;rgb=[0,1,2].map(c=>(pixels[a+c]+pixels[b+c])*.5)}
    }
    return {selected,rgb,noise}
   };
   const a=sample(1),b=sample(-1);
   if(!a||!b||a.selected===b.selected)continue;
   const fg=a.selected?a:b,bg=a.selected?b:a;
   const span=fg.rgb.map((v,j)=>v-bg.rgb[j]),norm=span.reduce((s,v)=>s+v*v,0);
   if(norm<650)continue;
   const t=Math.max(0,Math.min(1,span.reduce((s,v,j)=>s+v*(raw[j]-bg.rgb[j]),0)/norm));
   const residual=raw.reduce((s,v,j)=>s+(v-bg.rgb[j]-span[j]*t)**2,0);
   const confidence=norm/(norm+4*residual+2*(fg.noise**2+bg.noise**2)+360);
   if(confidence<.63||best&&best.confidence>=confidence)continue;
   best={fg:fg.rgb,bg:bg.rgb,t,raw,confidence}
  }
  return best
 }
 function stroke(t,r,f,index,options,pixels){
  const {tool,points,radius,amount=100,range=3,samples=[],foreground=[],tolerance=24}=options;
  const {w,h}=t,part=R.layer(f,index),src=R.resolve(t,r,part);
  const roi=coverage(w,h,points,radius),{mask,x0,y0,x1,y1}=roi;
  const color=tool==='colorKeep'||tool==='colorOut';
  const palette=tool==='colorKeep'&&foreground.length?foreground:samples;
  if(color&&!palette.length)throw Error('请先用吸管采样，再涂抹需要调整的范围');
  const recover=tool==='recover';
  const smart=recover||['key','snap','purify'].includes(tool);
  let guard=smart&&part.guard&&R.decode(t,part.guard);
  if(recover){
   guard=guard||new Uint8Array(src.length);
   for(const [i,p] of f.layers.entries())if(i!==index){
    const other=R.resolve(t,r,p);
    for(let y=y0;y<y1;y++)for(let k=y*w+x0;k<y*w+x1;k++)if(other[k])guard[k]=255
   }
  }
  const linked=(recover||tool==='key')&&connected(t,src,roi,pixels,options,guard);
  const tint=tool==='purify'&&[0,1,2].map(()=>new Uint8Array(src.length));
  const ref=tool==='restore'?R.decode(t,part.base):null;
  const excluded=tool==='restore'&&part.excluded?R.decode(t,part.excluded):null;
  const field=['smooth','feather','expand','shrink'].includes(tool)?filter(src,w,h,roi,tool,range):null;
  const value=new Uint8Array(src.length);
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   const k=y*w+x,c=mask[k];
   if(!c)continue;
   if(color){
    const i=4*k;
    const d=distance(palette,pixels,i);
    if(d>tolerance||tool==='colorOut'&&distance(foreground,pixels,i)<=d+2){mask[k]=0;continue}
   }
   const old=src[k];
   if(smart&&(guard?.[k]||!linked&&distance(foreground,pixels,4*k)<=tolerance)){
    mask[k]=0;continue
   }
   let next=old;
   if(linked){
    if(!linked[k]||(recover?old===255:!old)){mask[k]=0;continue}
    next=recover?255:0
   }else if(tool==='snap'||tool==='purify'){
    const model=endpoints(src,pixels,w,h,x,y,options);
    if(!model){mask[k]=0;continue}
    const {confidence,t,fg,raw}=model;
    if(tool==='snap'){
     if(confidence>.78&&(t<.12||t>.88))next=t>.5?255:0;
     else if(confidence>.68&&Math.abs(t-old/255)<.42)next=t*255
    }else{
     if(!old||t<.05||t>.98||Math.abs(t-old/255)>.33||confidence<.72){mask[k]=0;continue}
     let changed=false;
     for(let j=0;j<3;j++){
      const shift=Math.round(Math.max(-127,Math.min(127,(fg[j]-raw[j])*amount*c/25500*confidence)));
      if(Math.abs(shift)>=2){tint[j][k]=shift+128;changed=true}
     }
     if(!changed){mask[k]=0;continue}
     mask[k]=255;value[k]=old;continue
    }
   }else if(field)next=field[k];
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
   ...(tint?{tint:tint.map(ch=>VM.packAlpha(ch))}:{}),
   originalRGB:recover||tool==='colorKeep'||tool==='restore'}
 }
 return {coverage,stroke,localEdge,filter}
})();
if(typeof module!=='undefined')module.exports=RefineBrush;
