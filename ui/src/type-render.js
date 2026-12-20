// Depth-sorted glyphs and projective planes. Orbit halves bracket the bound
// picture in the same layer stack, so the real mask determines occlusion.
const TypeRender=(()=>{
 function sequence(project,items,until){
  const ring=new Map(),skip=new Set(),out=[];
  for(const p of items.values()){
   if(!Tracks.isTitle(p.lane))continue;
   const o=p.source.typography;
   if(o?.layout!=='orbit'||!o.subject||!items.has(o.subject)||items.get(o.subject).source.adjustment)continue;
   if(!ring.has(o.subject))ring.set(o.subject,[]);
   ring.get(o.subject).push(p);skip.add(p.lane)
  }
  for(const id of SceneFX.order(project)){
   if(id===until)break;
   if(skip.has(id)||!items.has(id))continue;
   const around=ring.get(id)||[];
   out.push(...around.map(p=>({...p,half:'back'})),items.get(id),...around.map(p=>({...p,half:'front'})))
  }
  return out
 }
 function centre(o,project,frame,assets,override){
  if(!project||o.layout!=='orbit'||!o.subject)return {x:0,y:0};
  const main=o.subject==='v';
  const located=locate(project,frame);
  const p=main?{lane:'v',source:located.c,start:located.start}:Tracks.active(project,o.subject,frame);
  if(!p||p.source.adjustment)return {x:0,y:0};
  const m=pictureMask(p,frame,assets);
  const b=m?maskBox(project,frame,assets,p,m,override):main?mainBox(project,frame,assets,override):overlayBox(project,frame,assets,p,override);
  let u=.5,v=.5;
  if(m?.points?.length&&!m.invert){
   const x=m.points.map(p=>p[0]),y=m.points.map(p=>p[1]);
   u=(Math.min(...x)+Math.max(...x))/2;v=(Math.min(...y)+Math.max(...y))/2
  }else if(m?.region&&!m.invert){
   const {w,h}=m.region,runs=VideoMatte.visibleRuns(m.region);
   let x=w,y=h,X=0,Y=0;
   for(let i=0;i<runs.length;i+=2){
    const l=runs[i],r=l+runs[i+1]-1;
    const top=Math.floor(l/w),bottom=Math.floor(r/w);
    x=Math.min(x,top===bottom?l%w:0);X=Math.max(X,top===bottom?r%w:w-1);
    y=Math.min(y,top);Y=Math.max(Y,bottom)
   }
   if(runs.length){u=(x+X+1)/(2*w);v=(y+Y+1)/(2*h)}
  }else if(o.orbit3D&&m?.kind==='image'&&!m.invert){
   const entry=project.masks.find(q=>q.id===m.maskId);
   if(assets[entry?.asset]?.img)[u,v]=Composite.centre(assets[entry.asset].img)
  }else if(o.orbit3D&&m?.kind==='polygon'&&m.strokes&&!m.invert){
   let x=Infinity,y=Infinity,X=-Infinity,Y=-Infinity;
   for(const s of m.strokes)if(!s.erase)for(const [a,b] of s.points){
    x=Math.min(x,a);y=Math.min(y,b);X=Math.max(X,a);Y=Math.max(Y,b)
   }
   if(Number.isFinite(x)){u=(x+X)/2;v=(y+Y)/2}
  }
  let pos=Geometry.point(b,(u-.5)*b.w,(v-.5)*b.h);
  for(const e of p.source.mix?.effects||[]){
   if(!e.enabled)continue;
   const local=frame-p.start,values=SceneFX.values(e,local);
   if(['camera','shake','impact'].includes(e.kind)){
    const [a,d,x,y]=Trajectory.motion(e.kind,values,local+(e.offset||0));
    pos={x:a*pos.x-d*pos.y+x,y:d*pos.x+a*pos.y+y}
   }
   if(e.kind==='space')pos=Typography.project(values,[pos.x,pos.y,0])
  }
  return pos
 }
 function box(ctx,source,project,frame,assets,override,bounds=true){
  const o=source.typography;
  ctx.save();ctx.font=Typography.font(o);
  const textWidth=Typography.glyphs(source.title).reduce((sum,g)=>sum+ctx.measureText(g).width+o.spacing,0)-o.spacing;
  ctx.restore();
  const rect=Geometry.title(source,Math.max(1,textWidth)),scale=rect.scale/100;
  const pos=centre(o,project,frame,assets,override);
  const ring=o.layout==='orbit';
  if(bounds&&ring&&o.orbit3D){
   const band=Typography.band(o,[1],0),q=o.orbit3D;
   const height=(o.size*.65+o.stroke)*q.height/100;
   let x=1,y=1;
   for(let j=0;j<96;j++)for(const v of [-height,height])for(const z of [-q.thickness/2,q.thickness/2]){
    const pt=band.sample(band.total*j/96,0,v,z);
    if(pt.visible){x=Math.max(x,Math.abs(pt.x));y=Math.max(y,Math.abs(pt.y))}
   }
   return {...rect,x:rect.x+pos.x,y:rect.y+pos.y,w:2*x*scale,h:2*y*scale}
  }
  return {...rect,x:rect.x+pos.x,y:rect.y+pos.y,w:scale*(ring?2*o.radiusX+o.size:Math.max(o.size,textWidth)),
   h:scale*(ring?2*o.radiusY*Math.abs(Math.sin(Geometry.radians(o.tilt)))+o.size:o.size*1.25)}
 }
 function draw(ctx,p,frame,project,assets,override){
  const {source}=p,o=source.typography,rect=box(ctx,source,project,frame,assets,override,false);
  const scale=ctx.canvas.width/1920;
  ctx.save();ctx.setTransform(scale,0,0,scale,ctx.canvas.width/2,ctx.canvas.height/2);
  positionLayer(ctx,rect);ctx.scale(rect.scale/100,rect.scale/100);
  ctx.font=Typography.font(o);
  const chars=Typography.glyphs(source.title),widths=chars.map(ch=>ctx.measureText(ch).width);
  const band=Typography.band(o,widths,frame-p.start);
  const poses=Typography.layout(o,widths,frame-p.start,band);
  if(band){ctx.restore();return OrbitRender.draw(ctx,p,o,rect,chars,poses,band)}
  ctx.fillStyle=rect.color||'#fcfaf7';ctx.strokeStyle=o.strokeColor;ctx.lineWidth=o.stroke*2;
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.lineJoin='round';
  for(const q of poses){
   if(p.half&&(p.half==='front')!==q.front)continue;
   ctx.save();ctx.translate(q.x,q.y);ctx.transform(...q.axes,0,0);
   ctx.rotate(Geometry.radians(q.rot));ctx.scale(q.scale,q.scale);ctx.globalAlpha*=q.opacity;
   if(o.shadowAlpha){
    ctx.shadowColor=o.shadowColor+Math.round(o.shadowAlpha*2.55).toString(16).padStart(2,'0');
    ctx.shadowBlur=o.shadowBlur*scale;ctx.shadowOffsetX=o.shadowX*scale;ctx.shadowOffsetY=o.shadowY*scale
   }
   if(o.stroke){ctx.strokeText(chars[q.i],0,0);ctx.shadowColor='transparent'}
   ctx.fillText(chars[q.i],0,0);ctx.restore()
  }
  ctx.restore()
 }
 // Intersect each eye ray with the transformed plane and bilinearly sample
 // texture coordinates. This avoids affine triangle seams at steep tilts.
 function plane(ctx,v){
  if(!v.rx&&!v.ry&&!v.rz&&!v.depth)return;
  const w=ctx.canvas.width,h=ctx.canvas.height,k=w/1920;
  const {rotate}=Typography,rot=p=>rotate(p,v.rx,v.ry,v.rz);
  const [a,b,c]=rot([1,0,0]),[d,e,f]=rot([0,1,0]),[nx,ny,nz]=rot([0,0,1]);
  const [x0,y0,z0]=rot([-v.ax,-v.ay,-v.az]);
  const ox=x0+v.ax,oy=y0+v.ay,oz=z0+v.az+v.depth,eye=v.perspective;
  const normal=nx*ox+ny*oy+nz*(oz-eye);
  const data=ctx.getImageData(0,0,w,h).data,out=ctx.createImageData(w,h),dst=out.data;
  for(let j=0;j<h;j++)for(let i=0;i<w;i++){
   const x=(i+.5-w/2)/k,y=(j+.5-h/2)/k;
   const distance=normal/(nx*x+ny*y-nz*eye);
   if(!(distance>.04&&distance<100))continue;
   const X=distance*x-ox,Y=distance*y-oy,Z=eye*(1-distance)-oz;
   const u=(X*a+Y*b+Z*c)*k+w/2-.5,r=(X*d+Y*e+Z*f)*k+h/2-.5;
   if(u<-.5||r<-.5||u>=w-.5||r>=h-.5)continue;
   const l=Math.max(0,Math.floor(u)),t=Math.max(0,Math.floor(r)),fx=Math.max(0,u-l),fy=Math.max(0,r-t);
   const p=(t*w+l)*4,q=l===w-1?p:p+4,s=t===h-1?p:p+w*4,z=t===h-1?q:q+w*4;
   const A=data[p+3]*(1-fx)*(1-fy),B=data[q+3]*fx*(1-fy),C=data[s+3]*(1-fx)*fy,D=data[z+3]*fx*fy;
   const alpha=A+B+C+D,index=(j*w+i)*4;
   dst[index+3]=alpha;
   if(alpha>0)for(let b=0;b<3;b++)dst[index+b]=(A*data[p+b]+B*data[q+b]+C*data[s+b]+D*data[z+b])/alpha
  }
  ctx.putImageData(out,0,0)
 }
 return {draw,plane,centre,box,sequence}
})();
