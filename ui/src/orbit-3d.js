// A closed band in X/Z. Widths and spacing are lengths measured on the
// band, so lettering keeps its width through asymmetric bends.
const Orbit3D=(()=>{
 const fields={
  arc:['铺开角度',1,360,360],power:['方圆程度',1,8,2],thickness:['字厚',0,120,12],
  height:['字高 %',10,500,100],wave:['起伏高度',-1000,1000,0],waves:['波峰数',1,12,2]
 };
 const create=()=>({v:1,...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v[3]])),
  radii:Array(8).fill(1),readBack:false,side:'#485b78'});
 function valid(q){
  return !!q&&q.v===1&&Object.keys(q).every(k=>Object.hasOwn(create(),k))&&
   typeof q.readBack==='boolean'&&typeof q.side==='string'&&/^#[a-f0-9]{6}$/i.test(q.side)&&
   Array.isArray(q.radii)&&q.radii.length===8&&q.radii.every(r=>Number.isFinite(r)&&r>=.2&&r<=2)&&
   Object.entries(fields).every(([k,[,lo,hi]])=>Number.isFinite(q[k])&&q[k]>=lo&&q[k]<=hi)&&Number.isInteger(q.waves)
 }
 const rad=v=>v*Math.PI/180,wrap=(v,n)=>((v%n)+n)%n;
 function point(o,degrees){
  const q=o.orbit3D,t=wrap(degrees,360)/45,i=Math.floor(t);
  const a=rad(degrees),x=Math.cos(a),z=Math.sin(a);
  const d=(1-Math.cos((t-i)*Math.PI))/2;
  const r=q.radii[i]*(1-d)+q.radii[(i+1)%8]*d;
  const k=r/Math.pow(Math.pow(Math.abs(x),q.power)+Math.pow(Math.abs(z),q.power),1/q.power);
  return [o.radiusX*k*x,q.wave*Math.sin(a*q.waves),o.radiusY*k*z]
 }
 function band(o,widths,time,project){
  const q=o.orbit3D,N=720,points=[],length=new Float64Array(N+1);
  const sin=Math.sin(rad(o.tilt)),cos=Math.cos(rad(o.tilt));
  for(let i=0;i<=N;i++){
   const p=point(o,i*360/N);points.push(p);
   if(i){const a=points[i-1];length[i]=length[i-1]+Math.hypot(p[0]-a[0],p[2]-a[2])}
  }
  const total=length[N],angle=wrap(o.angle+o.direction*o.speed*time/30,360)*N/360;
  const k=Math.floor(angle),origin=length[k]+(angle-k)*(length[k+1]-length[k]);
  const advance=total*q.arc/360/Math.max(1,widths.reduce((sum,w)=>sum+w,0));
  let cursor=-(widths[0]||0)/2;
  const distances=widths.map((w,i)=>{
   const s=origin-(cursor+w/2)*advance-i*o.spacing;
   cursor+=w;return s
  });
  function section(distance){
   const s=wrap(distance,total);
   let lo=0,hi=N;
   while(hi-lo>1){const m=(lo+hi)>>1;if(length[m]<=s)lo=m;else hi=m}
   const a=points[lo],b=points[hi],u=(s-length[lo])/(length[hi]-length[lo]);
   const dx=b[0]-a[0],dz=b[2]-a[2],d=Math.hypot(dx,dz)||1;
   return {x:a[0]+u*dx,y:a[1]+u*(b[1]-a[1]),z:a[2]+u*dz,nx:dz/d,nz:-dx/d}
  }
  // Extrusion is normal to the band. Tilt and XYZ rotations affect the
  // complete solid, not just individual character centres.
  function sample(s,x,y,depth){
   const p=section(s-x),v=p.y+y,z=p.z+p.nz*depth;
   return project(o,[p.x+p.nx*depth,v*cos+z*sin,z*cos-v*sin])
  }
  function glyph(i,rot,scale,lift){
   const c=o.chars[i],s=distances[i]-(c?.x||0),y=lift+(c?.y||0),z=c?.z||0;
   const C=Math.cos(rad(rot)),S=Math.sin(rad(rot)),h=q.height/100;
   const center=sample(s,0,y,z);
   const rev=q.readBack&&center.z<0?-1:1;
   return (u,v,extrusion=0)=>sample(s,scale*(u*rev*C-v*h*S),y+scale*(u*rev*S+v*h*C),z+extrusion*scale)
  }
  return {total,distances,section,glyph,sample}
 }
 return {fields,create,valid,point,band}
})();
if(typeof module!=='undefined')module.exports=Orbit3D;
