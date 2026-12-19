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
   matte.save();positionLayer(matte,box);
   if(mask.feather)matte.filter='blur('+mask.feather*w/1920+'px)';
   if(mask.kind==='image'){
    const a=assets[project.masks.find(m=>m.id===mask.maskId).asset];
    matte.drawImage(alpha(a.img),-box.w/2,-box.h/2,box.w,box.h)
   }else if(mask.kind==='ellipse'){
    matte.beginPath();matte.ellipse(0,0,box.w/2,box.h/2,0,0,Math.PI*2);matte.fill()
   }else matte.fillRect(-box.w/2,-box.h/2,box.w,box.h);
   matte.restore();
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
 return {paint,picture,alpha,get builds(){return builds}}
})();
