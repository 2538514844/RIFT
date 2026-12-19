// A point may carry [frame, value, {mode, in, out, linked}]. Time handles are
// fractions of their adjacent span. Value handles are offsets in property units.
const Curves=(()=>{
 const modes={linear:'线性',hold:'保持',in:'缓入',out:'缓出',smooth:'缓入缓出',over:'过冲',back:'回弹',bezier:'贝塞尔'};
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
 const mix=(a,b,t)=>a+(b-a)*t;
 const lerp=(a,b,t)=>[mix(a[0],b[0],t),mix(a[1],b[1],t)];
 const presets={
  linear:[1/3,1/3,2/3,2/3],smooth:[1/3,0,2/3,1],
  in:[.42,0,1,1],out:[0,0,.58,1],over:[.25,.84,.48,1.56],back:[.32,-.65,.62,1.68]
 };
 function valid(p,range){
  if(p.length===2)return true;
  const meta=p[2];
  return p.length===3&&!!meta&&typeof meta==='object'&&!Array.isArray(meta)&&
   Object.entries(meta).every(([k,v])=>{
    if(k==='mode')return typeof v==='string'&&Object.hasOwn(modes,v);
    if(k==='linked')return typeof v==='boolean';
    return (k==='in'||k==='out')&&Array.isArray(v)&&v.length===2&&v.every(Number.isFinite)&&v[0]>=0&&v[0]<=1&&Math.abs(v[1])<=range+1e-8
   })
 }
 function controls(a,b,ease,lo,hi){
  const mode=a[2]?.mode||ease,delta=b[1]-a[1],dt=b[0]-a[0];
  const [u,p,v,q]=presets[mode]||presets.smooth;
  const custom=mode==='bezier';
  const [x,y]=custom&&a[2]?.out||[u,p*delta];
  const [z,w]=custom&&b[2]?.in||[1-v,(q-1)*delta];
  return [[a[0],a[1]],[a[0]+x*dt,clamp(a[1]+y,lo,hi)],[b[0]-z*dt,clamp(b[1]+w,lo,hi)],[b[0],b[1]]]
 }
 // Solve Bx(t) for a monotone cubic, including flat tangents and crossed handles.
 function parameter(c,f){
  const x=(f-c[0][0])/(c[3][0]-c[0][0]);
  if(x<=0||x>=1)return clamp(x,0,1);
  const u=(c[1][0]-c[0][0])/(c[3][0]-c[0][0]),v=(c[2][0]-c[0][0])/(c[3][0]-c[0][0]);
  let l=0,h=1,t=x;
  for(let i=0;i<48;i++){
   const s=1-t,d=3*s*t*(s*u+t*v)+t*t*t-x;
   if(d===0)return t;
   if(d<0)l=t;else h=t;
   t=(l+h)/2
  }
  return t
 }
 function split(c,t){
  const p=lerp(c[0],c[1],t),q=lerp(c[1],c[2],t),r=lerp(c[2],c[3],t);
  const s=lerp(p,q,t),u=lerp(q,r,t),m=lerp(s,u,t);
  return [[c[0],p,s,m],[m,u,r,c[3]]]
 }
 function sample(points,f,ease,initial,lo,hi){
  if(!points?.length)return initial;
  if(f<=points[0][0])return points[0][1];
  if(f>=points.at(-1)[0])return points.at(-1)[1];
  let i=0,j=points.length-1;
  while(j-i>1){const m=(i+j)>>1;if(points[m][0]<=f)i=m;else j=m}
  const a=points[i],b=points[j],mode=a[2]?.mode||ease;
  if(f===a[0]||mode==='hold')return a[1];
  const t=(f-a[0])/(b[0]-a[0]);
  if(mode==='linear'||mode==='smooth')return mix(a[1],b[1],mode==='linear'?t:t*t*(3-2*t));
  const c=controls(a,b,ease,lo,hi),u=parameter(c,f),v=1-u;
  return clamp(v*v*v*a[1]+3*v*u*(v*c[1][1]+u*c[2][1])+u*u*u*b[1],lo,hi)
 }
 function meta(p){return p[2]??={}}
 function set(points,i,mode){
  const a=points[i],b=points[i+1];
  meta(a).mode=mode;
  if(mode!=='bezier'){delete a[2].out;if(b?.[2])delete b[2].in}
 }
 // Write both controls when converting a preset to manual editing.
 function assign(a,b,c){
  const d=b[0]-a[0];
  Object.assign(meta(a),{mode:'bezier',out:[clamp((c[1][0]-a[0])/d,0,1),c[1][1]-a[1]]});
  meta(b).in=[clamp((b[0]-c[2][0])/d,0,1),c[2][1]-b[1]]
 }
 function handle(points,i,side,time,value,ease,lo,hi){
  const pivot=points[i],right=side==='out';
  const write=(out,x,y)=>{
   const j=out?i:i-1,a=points[j],b=points[j+1];
   if(!a||!b)return;
   const c=controls(a,b,ease,lo,hi);
   c[out?1:2]=[clamp(x,a[0],b[0]),clamp(y,lo,hi)];
   assign(a,b,c)
  };
  write(right,time,value);
  if(pivot[2]?.linked){
   const h=pivot[2][side],dt=h[0]*Math.abs(points[i+(right?1:-1)][0]-pivot[0]);
   const other=points[i+(right?-1:1)];
   if(!other)return;
   const dx=Math.min(Math.abs(other[0]-pivot[0]),dt);
   const ratio=dt?dx/dt:1;
   write(!right,pivot[0]+(right?-dx:dx),pivot[1]-h[1]*ratio)
  }
 }
 // Rebase a time interval without re-easing its end points. Only boundary segments
 // need subdivision. Full interior segments retain their original modes.
 function slice(points,start,d,ease,initial,lo,hi){
  if(!points?.length)return [];
  const end=start+d-1;
  const times=points.filter(p=>p[0]>=start&&p[0]<=end).map(p=>p[0]);
  if(start>points[0][0]&&times[0]!==start)times.unshift(start);
  if(end<points.at(-1)[0]&&times.at(-1)!==end)times.push(end);
  let i=0;
  const result=[];
  for(const time of times){
   while(points[i+1]?.[0]<=time)i++;
   const p=points[i],prior=result.at(-1);
   const next=p[0]===time?structuredClone(p):[time,sample(points,time,ease,initial,lo,hi)];
   if(prior){
    const j=time===p[0]?i-1:i,a=points[j],b=points[j+1];
    if(a&&b&&(prior[0]!==a[0]||time!==b[0])){
     const mode=a[2]?.mode||ease;
     if(mode==='hold'||mode==='linear')meta(prior).mode=mode;
     else{
      let c=controls(a,b,ease,lo,hi);
      if(time<b[0])c=split(c,parameter(c,time))[0];
      if(prior[0]>a[0])c=split(c,parameter(c,prior[0]))[1];
      assign(prior,next,c)
     }
    }
   }
   result.push(next)
  }
  for(const p of result)p[0]-=start;
  return result
 }
 // Move a selection by a common amount. Neighbours constrain the entire set.
 function move(points,selected,dt,dv,d,lo,hi){
  const indices=new Set(selected);
  let minT=-d,maxT=d,minV=lo-hi,maxV=hi-lo;
  for(const i of indices){
   const [t,v]=points[i];
   if(!indices.has(i-1))minT=Math.max(minT,(points[i-1]?.[0]??-1)+1-t);
   if(!indices.has(i+1))maxT=Math.min(maxT,(points[i+1]?.[0]??d)-1-t);
   minV=Math.max(minV,lo-v);maxV=Math.min(maxV,hi-v)
  }
  dt=clamp(Math.round(dt),minT,maxT);dv=clamp(Math.round(dv*10)/10,minV,maxV);
  return points.map((p,i)=>indices.has(i)?[p[0]+dt,clamp(p[1]+dv,lo,hi),...p.slice(2)]:p)
 }
 return {move,modes,controls,sample,valid,set,assign,handle,slice}
})();
if(typeof module!=='undefined')module.exports=Curves;
