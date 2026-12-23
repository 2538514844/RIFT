// The same isolated, transparent layer goes through preview and export.
// Guides are drawn separately by AnchorUI and never enter this path.
const AnchorRender=(()=>{
 const binding=p=>(Tracks.isTitle(p.lane)||Tracks.isOverlay(p.lane))&&p.source.anchor25;
 function current(project,t,assets,b,aspect){
  const {c,local}=locate(project,t);
  return Anchor25.frame(b,c,local,assets[c.asset],aspect)
 }
 function toScene(box,s,[x,y]){
  return Geometry.point(box,(x/s.width-.5)*box.w,(y/s.height-.5)*box.h)
 }
 function fromScene(box,s,x,y){
  const p=Geometry.local(box,x,y);
  return [(.5+p.x/box.w)*s.width,(.5+p.y/box.h)*s.height]
 }
 function subject(p,main,n,assets,t){
  const c=p.source,m=c.mask;
  return Tracks.isOverlay(p.lane)&&!c.anchor25&&c.asset===main.asset&&m?.follow==='clip'&&
   !m.invert&&VideoMatte.isTrack(m.track)&&TimeMap.frame(c,t-p.start,assets[c.asset])===n
 }
 function sequence(order,project,t,assets){
  if(!order.some(binding))return order;
  const {c,local}=locate(project,t),a=assets[c.asset];
  if(a.kind!=='video')return order;
  const n=TimeMap.frame(c,local,a);
  // Preserve the stack among anchored layers. A matching live foreground
  // is painted just once, with its own matte, colour corrections and FX.
  const fg=order.find(p=>subject(p,c,n,assets,t));
  if(!fg)return order;
  const keep=order.filter(p=>!binding(p)),at=keep.indexOf(fg);
  keep.splice(at,0,...order.filter(binding));
  return keep
 }
 function centered(p){
  const c={...p.source};
  delete c.anchor25;
  if(Tracks.isTitle(p.lane))c.titlePose={...c.titlePose,x:0,y:0,anchorX:0,anchorY:0};
  else{
   c.inheritMotion=false;
   if(c.pose)c.pose={...c.pose,x:0,y:0,anchorX:0,anchorY:0};
   else c.box={...Geometry.pip,...c.box,x:50,y:50,anchorX:0,anchorY:0}
  }
  return {...p,source:c}
 }
 function bounds(ctx,p,assets){
  const c=p.source;
  return Tracks.isTitle(p.lane)?titleBox(ctx,c):Geometry.overlay(assets[c.asset],c)
 }
 // The placement rectangle measures the text, not its shadow. Extend the
 // texture in plane coordinates, keeping the same projection for the ink.
 function padded(p,pose,rect){
  if(!Tracks.isTitle(p.lane))return [pose,rect];
  const o=p.source.typography,blur=o?(o.shadowAlpha?o.shadowBlur:0):22.5;
  const pad=2*blur+(o?.stroke||0)*rect.scale/100+2;
  const angle=Geometry.radians(rect.rot),c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle));
  const w=Math.max(rect.w,c*rect.w+s*rect.h)+2*(pad+(o?.shadowAlpha?Math.abs(o.shadowX):0));
  const h=Math.max(rect.h,s*rect.w+c*rect.h)+2*(pad+(o?.shadowAlpha?Math.abs(o.shadowY):0));
  const u=(w/rect.w-1)/2,v=(h/rect.h-1)/2;
  if(pose.back!==undefined){
   const m=pose.matrix;
   const padded=m.map((a,i)=>i%3===0?a*(1+2*u):i%3===1?a*(1+2*v):a-u*m[i-2]-v*m[i-1]);
   const face=Anchor25.spatial.card.projected(padded,pose.back);
   return face?[face,{w,h}]:[pose,rect]
  }
  const corners=[[-u,-v],[1+u,-v],[1+u,1+v],[-u,1+v]].map(pt=>Anchor25.project(pose.matrix,...pt));
  const matrix=Anchor25.matrix(corners);
  return matrix?[{corners,matrix},{w,h}]:[pose,rect]
 }
 function draw(ctx,project,t,assets,override,p,scratch,paint){
  const b=binding(p),size=b.v===3&&bounds(ctx,p,assets);
  const pose=current(project,t,assets,b,size?size.w/size.h:undefined);
  if(!pose)return;
  const box=mainBox(project,t,assets,override),s=Anchor25.active(b).source;
  const tmp=scratch.take(),content=centered(p),k=ctx.canvas.width/1920;
  try{
   paint(tmp,content);
   if(pose.position){
    const pt=toScene(box,s,pose.position);
    const scale=pose.scale/100*box.w/Geometry.base(assets[b.asset],false).w;
    ctx.save();ctx.translate((960+pt.x)*k,(540+pt.y)*k);
    ctx.rotate(Geometry.radians(box.rot));
    ctx.scale(box.flipX?-scale:scale,box.flipY?-scale:scale);
    ctx.rotate(Geometry.radians(pose.rotation));
    // A changing subpixel scale can make thin strokes jump on the
    // 360p grid. Filter only the floating layer, never the source video.
    if(k<1)ctx.imageSmoothingQuality='high';
    ctx.drawImage(tmp.canvas,-960*k,-540*k);ctx.restore()
   }else{
    const rect=bounds(tmp,content,assets);
    if(b.v===3)warp(ctx,tmp,box,s,...padded(content,pose,rect),AnchorExposure.plan(b,pose,size.w/size.h));
    else warp(ctx,tmp,box,s,pose,rect)
   }
  }finally{scratch.release(tmp)}
 }
 // Inverse project only the visible bounding box. Interpolate premultiplied
 // channels so antialiased edges never pick up black from transparent pixels.
 function warp(ctx,src,box,s,pose,rect,plan){
  const {width:w,height:h}=ctx.canvas,k=w/1920;
  let exposure;
  if(plan){
   const o=toScene(box,s,[0,0]),u=toScene(box,s,[1,0]),v=toScene(box,s,[0,1]);
   exposure=AnchorExposure.field(plan,[
    (u.x-o.x)*k,(v.x-o.x)*k,(o.x+960)*k,
    (u.y-o.y)*k,(v.y-o.y)*k,(o.y+540)*k,0,0,1])
  }
  const pad=exposure?.pad||0;
  const q=pose.corners.map(p=>toScene(box,s,p)),xs=q.map(p=>(p.x+960)*k),ys=q.map(p=>(p.y+540)*k);
  // Retain the offscreen texels that can contribute at a picture edge.
  const l=Math.max(-pad,Math.floor(Math.min(...xs))-pad),r=Math.min(w+pad,Math.ceil(Math.max(...xs))+pad);
  const top=Math.max(-pad,Math.floor(Math.min(...ys))-pad),bottom=Math.min(h+pad,Math.ceil(Math.max(...ys))+pad);
  if(r<=l||bottom<=top)return;
  const [a,b,c,d,e,f,g,j,m]=pose.matrix;
  const inv=[e*m-f*j,c*j-b*m,b*f-c*e,f*g-d*m,a*m-c*g,c*d-a*f,d*j-e*g,b*g-a*j,a*e-b*d];
  const det=a*inv[0]+b*inv[3]+c*inv[6];
  const native=(x,y)=>fromScene(box,s,(x+.5)/k-960,(y+.5)/k-540);
  const [ox,oy]=native(l,top),[ux,uy]=native(l+1,top),[vx,vy]=native(l,top+1);
  const mul=(x,y,bias)=>[0,3,6].map(i=>inv[i]*x+inv[i+1]*y+inv[i+2]*bias);
  const origin=mul(ox,oy,1),dx=mul(ux-ox,uy-oy,0),dy=mul(vx-ox,vy-oy,0);
  const tw=Math.max(1,rect.w*k),th=Math.max(1,rect.h*k);
  const sw=Math.min(w,Math.ceil(tw/2)*2+2),sh=Math.min(h,Math.ceil(th/2)*2+2);
  const data=src.getImageData((w-sw)/2,(h-sh)/2,sw,sh).data;
  const out=ctx.createImageData(r-l,bottom-top),dst=out.data;
  for(let y=0;y<out.height;y++){
   let X=origin[0]+dy[0]*y,Y=origin[1]+dy[1]*y,Z=origin[2]+dy[2]*y;
   for(let x=0;x<out.width;x++,X+=dx[0],Y+=dx[1],Z+=dx[2]){
    if(pose.clipped&&!(det/Z>=1e-7))continue;
    const u=X/Z,v=Y/Z;
    if(!(u>=0&&v>=0&&u<1&&v<1))continue;
    const sx=(u-.5)*tw+sw/2-.5,sy=(v-.5)*th+sh/2-.5;
    if(sx<0||sy<0||sx>=sw-1||sy>=sh-1)continue;
    const ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy;
    const p=(iy*sw+ix)*4,z=p+sw*4,index=(y*out.width+x)*4;
    const A=data[p+3]*(1-fx)*(1-fy),B=data[p+7]*fx*(1-fy),C=data[z+3]*(1-fx)*fy,D=data[z+7]*fx*fy;
    const alpha=A+B+C+D;
    dst[index+3]=alpha;
    if(alpha)for(let i=0;i<3;i++)dst[index+i]=(A*data[p+i]+B*data[p+4+i]+C*data[z+i]+D*data[z+4+i])/alpha
   }
  }
  if(exposure)AnchorExposure.filter(out,l,top,exposure);
  ctx.putImageData(out,l,top)
 }
 // Holdouts belong to the original frame. Apply them after the layer's glow.
 function cover(ctx,project,t,assets,override,p){
  const b=binding(p);
  if(!b?.cover?.length)return;
  const {c,local}=locate(project,t);
  if(c.asset!==b.asset)return;
  const n=TimeMap.frame(c,local,assets[c.asset]),mask=b.cover.find(item=>item.frame===n);
  if(!mask)return;
  const box=mainBox(project,t,assets,override),s=Anchor25.active(b).source;
  const k=ctx.canvas.width/1920;
  ctx.save();ctx.setTransform(k,0,0,k,960*k,540*k);
  ctx.globalCompositeOperation='destination-out';ctx.fillStyle='#000';ctx.beginPath();
  mask.polygon.forEach((pt,i)=>{
   const {x,y}=toScene(box,s,pt);
   if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y)
  });
  ctx.closePath();ctx.fill();ctx.restore()
 }
 // A native-coordinate placement preview of the isolated title before the
 // foreground and stack effects. Use the encoder's actual glyphs and warp.
 function titleGuide(p,project,t,assets,s){
  if(!Tracks.isTitle(p.lane))return null;
  const layer=()=>new OffscreenCanvas(1920,1080).getContext('2d',{willReadFrequently:true});
  const src=layer(),dst=layer(),content=centered(p);
  if(content.source.typography)TypeRender.draw(src,content,t,project,assets,null);
  else drawTitles(src,[content]);
  const rect=bounds(src,content,assets),box={x:0,y:0,w:1920,h:1080,rot:0};
  return (pose,b)=>{
   dst.clearRect(0,0,1920,1080);
   warp(dst,src,box,s,...padded(content,pose,rect),AnchorExposure.plan(b,pose,rect.w/rect.h));
   return dst.canvas
  }
 }
 return {binding,current,toScene,fromScene,subject,sequence,bounds,draw,cover,titleGuide}
})();
