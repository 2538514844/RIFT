// Similarity transforms in centred project pixels. [a,b,x,y] maps z to
// (a+ib)z + (x+iy). A trajectory may be evaluated at fractional frame times.
const Trajectory=(()=>{
 const identity=[1,0,0,0];
 const rad=d=>d*Math.PI/180;
 const equal=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<1e-8);
 function matrix(x=0,y=0,scale=1,angle=0,cx=0,cy=0){
  const a=scale*Math.cos(rad(angle)),b=scale*Math.sin(rad(angle));
  return [a,b,x+cx-cx*a+cy*b,y+cy-cx*b-cy*a]
 }
 const multiply=([a,b,x,y],[c,d,u,v])=>[a*c-b*d,a*d+b*c,a*u-b*v+x,b*u+a*v+y];
 function inverse([a,b,x,y]){
  const k=1/(a*a+b*b);
  return [a*k,-b*k,(-a*x-b*y)*k,(b*x-a*y)*k]
 }
 function noise(t,seed,channel){
  function value(i){
   let n=(Math.imul(i+17,1597334677)^Math.imul(seed+31,3812015801)^Math.imul(channel+79,1103515245))>>>0;
   n=Math.imul(n^(n>>>16),2246822507);n=Math.imul(n^(n>>>13),3266489909);
   return ((n^(n>>>16))>>>0)/2147483648-1
  }
  const i=Math.floor(t),u=t-i;
  return value(i)+(value(i+1)-value(i))*u*u*(3-2*u)
 }
 function motion(kind,v,time){
  if(kind==='camera')return matrix(v.x,v.y,v.scale/100,v.rot,v.cx,v.cy);
  if(time<0||time>=v.duration)return identity;
  if(kind==='shake'){
   const gain=(1-time/v.duration)**v.decay;
   const channel=i=>gain*noise(time*v.frequency/30,v.seed,i);
   return matrix(v.x*channel(0),v.y*channel(1),1,v.rot*channel(2))
  }
  const rise=Math.min(v.attack,v.duration-1);
  const t=(time-rise)/(v.duration-rise);
  // A fast approach followed by a decaying, damped return.
  const k=t<0?1-(1-time/rise)**3:(1-t)**2*((1-v.bounce/100)*Math.exp(-5*t)+v.bounce/100*Math.cos(3*Math.PI*t));
  return matrix(v.x*k,v.y*k,Math.max(.15,1+v.zoom*k/100),v.rot*k)
 }
 function shutter(frame,start,end,v){
  const span=v.shutter/360*v.strength/100;
  const times=[];
  for(let i=0;i<v.samples;i++)times.push(Math.max(start,Math.min(end-1,frame+((i+.5)/v.samples-.5)*span)));
  return times
 }
 function blur(kind,v){
  const list=[];
  for(let i=0;i<v.samples;i++){
   const u=i/(v.samples-1),s=u-.5;
   if(kind==='direction')list.push(matrix(s*v.distance*Math.cos(rad(v.angle)),s*v.distance*Math.sin(rad(v.angle))));
   if(kind==='radial')list.push(matrix(0,0,1,s*v.angle,v.cx,v.cy));
   if(kind==='zoomBlur')list.push(matrix(0,0,1+u*v.distance/100,0,v.cx,v.cy))
  }
  return list
 }
 const mirror=(x,n)=>{
  const v=((x%(2*n))+2*n)%(2*n);
  return v<n?v:2*n-v-1
 };
 // Inverse mapping with premultiplied-alpha bilinear resampling. Outside
 // the specified lens radius pixels remain byte-for-byte unchanged.
 function lens(pixels,w,h,kind,v){
  const k=w/1920,src=pixels,out=new Uint8ClampedArray(src);
  const cx=w/2+(v.cx||0)*k,cy=h/2+(v.cy||0)*k,r=v.radius*k;
  const bound=(x,max)=>v.mirror?mirror(x,max):Math.max(0,Math.min(max-1,x));
  if(kind==='rgb'){
   const dx=Math.round(v.distance*k*Math.cos(rad(v.angle))),dy=Math.round(v.distance*k*Math.sin(rad(v.angle)));
   if(!dx&&!dy)return out;
   for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(y*w+x)*4;
    const red=(bound(y-dy,h)*w+bound(x-dx,w))*4,blue=(bound(y+dy,h)*w+bound(x+dx,w))*4;
    const alpha=Math.max(src[red+3],src[i+3],src[blue+3]);
    if(!alpha)continue;
    out[i]=src[red]*src[red+3]/alpha;out[i+1]=src[i+1]*src[i+3]/alpha;
    out[i+2]=src[blue+2]*src[blue+3]/alpha;out[i+3]=alpha
   }
   return out
  }
  const x0=Math.max(0,Math.floor(cx-r)),x1=Math.min(w,Math.ceil(cx+r));
  const y0=Math.max(0,Math.floor(cy-r)),y1=Math.min(h,Math.ceil(cy+r));
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
   const dx=x-cx,dy=y-cy,d2=(dx*dx+dy*dy)/(r*r);
   if(d2>=1)continue;
   const falloff=(1-d2)**2;
   let u,b;
   if(kind==='fisheye'){
    const f=1-.009*v.power*falloff;
    u=cx+dx*f;b=cy+dy*f
   }else{
    const angle=rad(v.twist)*falloff,a=Math.cos(angle),s=Math.sin(angle);
    u=cx+a*dx+s*dy-v.x*k*falloff;b=cy-s*dx+a*dy-v.y*k*falloff
   }
   const l=Math.floor(u),t=Math.floor(b),fx=u-l,fy=b-t;
   const left=bound(l,w),right=bound(l+1,w),top=bound(t,h)*w,bottom=bound(t+1,h)*w;
   const q=(top+left)*4,s=(top+right)*4,o=(bottom+left)*4,j=(bottom+right)*4;
   const A=src[q+3]*(1-fx)*(1-fy),B=src[s+3]*fx*(1-fy),C=src[o+3]*(1-fx)*fy,D=src[j+3]*fx*fy;
   const alpha=A+B+C+D,i=(y*w+x)*4;
   out[i+3]=alpha;
   for(let c=0;c<3;c++)out[i+c]=alpha?(src[q+c]*A+src[s+c]*B+src[o+c]*C+src[j+c]*D)/alpha:0
  }
  return out
 }
 return {identity,equal,matrix,multiply,inverse,noise,motion,shutter,blur,lens,mirror}
})();
if(typeof module!=='undefined')module.exports=Trajectory;
