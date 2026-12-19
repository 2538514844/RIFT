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
 function picture(ctx,project,frame,assets,img){
  if(!project.flashes?.length||project.hide.fx)return img;
  const fx=Layers.resolve(project,Tracks.starts(project).map).find(p=>p.start<=frame&&frame<p.start+p.d);
  if(!fx)return img;
  const asset=project.masks.find(m=>m.id===fx.maskId).asset;
  return masked(ctx,img,assets[asset].img,fx.color)
 }
 function bounds(surface,img,clip){
  const {width:w,height:h}=surface,b=Layers.box(clip);
  const ratio=Math.min(w/img.width,h/img.height)*b.size/100;
  const ow=img.width*ratio,oh=img.height*ratio;
  return {x:(w-ow)*b.x/100,y:(h-oh)*b.y/100,w:ow,h:oh}
 }
 function overlay(ctx,img,clip){
  const r=bounds(ctx.canvas,img,clip);
  ctx.save();ctx.globalAlpha=Layers.box(clip).opacity/100;
  ctx.drawImage(img,r.x,r.y,r.w,r.h);ctx.restore()
 }
 return {picture,overlay,bounds,alpha,get builds(){return builds}}
})();
