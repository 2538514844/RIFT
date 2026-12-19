// Convert each grayscale image to alpha once. Both preview and export reuse this mask.
const Composite=(()=>{
 const masks=new WeakMap(),surfaces=new WeakMap();
 let builds=0;
 function alpha(img){
  if(masks.has(img))return masks.get(img);
  const w=img.naturalWidth,h=img.naturalHeight;
  const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(img,0,0);
  const frame=ctx.getImageData(0,0,w,h),data=frame.data;
  for(let i=0;i<data.length;i+=4){
   const gray=(54*data[i]+183*data[i+1]+19*data[i+2])/256;
   data[i+3]=Math.round(data[i+3]*gray/255)
  }
  ctx.putImageData(frame,0,0);masks.set(img,canvas);builds++;
  return canvas
 }
 function masked(ctx,img,mask,color){
  const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;
  let surface=surfaces.get(ctx);
  if(!surface||surface.width!==w||surface.height!==h){
   surface=new OffscreenCanvas(w,h);surfaces.set(ctx,surface)
  }
  const layer=surface.getContext('2d');
  layer.globalCompositeOperation='copy';layer.drawImage(img,0,0,w,h);
  layer.globalCompositeOperation='destination-in';layer.drawImage(alpha(mask),0,0,w,h);
  layer.globalCompositeOperation='destination-over';layer.fillStyle=color;layer.fillRect(0,0,w,h);
  layer.globalCompositeOperation='source-over';
  return surface
 }
 const regions=new WeakMap(),soft=new WeakMap();
 function regionImage(region){
  if(regions.has(region))return regions.get(region);
  const c=new OffscreenCanvas(region.w,region.h),ctx=c.getContext('2d');
  const data=ctx.createImageData(c.width,c.height);
  for(let i=0;i<region.runs.length;i+=2){
   const start=region.runs[i],length=region.runs[i+1];
   data.data.fill(255,start*4,(start+length)*4)
  }
  ctx.putImageData(data,0,0);regions.set(region,c);return c
 }
 // Separable sliding extrema for image and brush alpha. Each pixel enters
 // and leaves the deque at most once per pass regardless of radius.
 function morphology(ctx,radius){
  const w=ctx.canvas.width,h=ctx.canvas.height,r=Math.round(Math.abs(radius));
  if(!r)return;
  const frame=ctx.getImageData(0,0,w,h),data=frame.data,mid=new Uint8Array(w*h);
  const queue=new Int32Array(Math.max(w,h)),expand=radius>0;
  function pass(src,dest,width,height,first){
   const gap=first?4:w,step=first?4*w:1;
   for(let j=0;j<height;j++){
    const offset=j*step+(first?3:0);
    let head=0,tail=0;
    for(let i=0;i<width+r;i++){
     if(head<tail&&queue[head]<i-2*r)head++;
     if(i<width){
      const v=src[offset+i*gap];
      while(head<tail){
       const prior=src[offset+queue[tail-1]*gap];
       if(expand?prior>v:prior<v)break;
       tail--
      }
      queue[tail++]=i
     }
     if(i>=r){
      const k=i-r;
      const val=!expand&&(k<r||i>=width)?0:src[offset+queue[head]*gap];
      dest[first?j*w+k:(k*w+j)*4+3]=val
     }
    }
   }
  }
  pass(data,mid,w,h,true);pass(mid,data,h,w,false);
  ctx.putImageData(frame,0,0)
 }
 function stencil(matte,mask,box,assets,project){
  const {w,h}=box,scale=matte.canvas.width/1920;
  matte.save();positionLayer(matte,box);
  matte.fillStyle=matte.strokeStyle='#fff';
  const point=([x,y])=>[(x-.5)*w,(y-.5)*h];
  function path(points){
   matte.beginPath();matte.moveTo(...point(points[0]));
   for(let i=1;i<points.length;i++)matte.lineTo(...point(points[i]))
  }
  const vector=mask.kind!=='image'&&!mask.strokes?.length&&!mask.region;
  if(mask.kind==='image'){
   const a=assets[project.masks.find(m=>m.id===mask.maskId).asset];
   matte.drawImage(alpha(a.img),-w/2,-h/2,w,h)
  }else{
   matte.beginPath();
   if(mask.kind==='ellipse')matte.ellipse(0,0,w/2,h/2,0,0,Math.PI*2);
   else if(mask.kind==='polygon'){
    if(mask.points.length>=3){path(mask.points);matte.closePath()}
   }else matte.rect(-w/2,-h/2,w,h);
   matte.fill();
   if(vector&&mask.expand){
    matte.save();
    matte.globalCompositeOperation=mask.expand<0?'destination-out':'source-over';
    matte.lineWidth=2*Math.abs(mask.expand);matte.lineJoin='round';matte.stroke();
    matte.restore()
   }
  }
  if(mask.region)matte.drawImage(regionImage(mask.region),-w/2,-h/2,w,h);
  for(const s of mask.strokes||[]){
   matte.globalCompositeOperation=s.erase?'destination-out':'source-over';
   matte.lineJoin=matte.lineCap='round';matte.lineWidth=s.size*w/1920;
   if(s.points.length===1){
    matte.beginPath();matte.arc(...point(s.points[0]),matte.lineWidth/2,0,2*Math.PI);matte.fill()
   }else{path(s.points);matte.stroke()}
  }
  matte.restore();
  if(!vector&&mask.expand)morphology(matte,mask.expand*scale);
  if(mask.feather){
   let surface=soft.get(matte);
   const {width,height}=matte.canvas;
   if(!surface||surface.width!==width||surface.height!==height){
    surface=new OffscreenCanvas(width,height);soft.set(matte,surface)
   }
   const out=surface.getContext('2d');
   out.clearRect(0,0,width,height);
   out.filter='blur('+mask.feather*scale+'px)';
   out.drawImage(matte.canvas,0,0);out.filter='none';
   matte.save();matte.resetTransform();matte.clearRect(0,0,width,height);matte.drawImage(surface,0,0);matte.restore()
  }
 }
 // A single, reusable layer pair per renderer. Destination-in needs a full-frame
 // transparent mask so that even pixels outside the transformed bounds are cleared.
 const buffers=new WeakMap();
 function paint(ctx,img,rect,masks,assets,project,flash){
  if(!masks.length)return drawPicture(ctx,img,rect);
  const {width:w,height:h}=ctx.canvas;
  let pair=buffers.get(ctx);
  if(!pair){
   pair=Array.from({length:2},()=>new OffscreenCanvas(w,h).getContext('2d'));
   buffers.set(ctx,pair)
  }
  const [content,matte]=pair;
  function reset(c){
   c.resetTransform();c.clearRect(0,0,w,h);c.setTransform(ctx.getTransform());
   c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high'
  }
  reset(content);
  drawPicture(content,img,{...rect,opacity:100});
  for(const {mask,box,background} of masks){
   reset(matte);
   stencil(matte,mask,box,assets,project);
   content.save();content.resetTransform();
   content.globalCompositeOperation=mask.invert?'destination-out':'destination-in';
   content.drawImage(matte.canvas,0,0);
   content.restore();
   if(background){
    content.save();positionLayer(content,{...rect,opacity:100});
    content.globalCompositeOperation='destination-over';
    content.fillStyle=flash.color;content.fillRect(-rect.w/2,-rect.h/2,rect.w,rect.h);
    content.restore()
   }
  }
  ctx.save();ctx.resetTransform();ctx.globalAlpha=rect.opacity/100;
  ctx.drawImage(content.canvas,0,0);ctx.restore()
 }
 function picture(ctx,project,frame,assets,img){
  if(!project.flashes?.length||project.hide.fx)return img;
  const fx=Layers.resolve(project,Tracks.starts(project).map).find(p=>p.start<=frame&&frame<p.start+p.d);
  if(!fx)return img;
  const asset=project.masks.find(m=>m.id===fx.maskId).asset;
  return masked(ctx,img,assets[asset].img,fx.color)
 }
 return {paint,picture,stencil,morphology,alpha,get builds(){return builds}}
})();
