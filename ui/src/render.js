function motionAt(project,frame){
 const fx=project.parts?.length && Tracks.active(project,'fx',frame);
 return fx?{c:fx.source,start:fx.start,local:frame-fx.start}:locate(project,frame)
}
const titleAt=(project,frame,lane='t')=>Tracks.active(project,lane,frame)?.source.title||'';
function motionValues(c,local){
 return {x:at(c,'x',local),y:at(c,'y',local),scale:at(c,'scale',local),rot:at(c,'rot',local),opacity:at(c,'opacity',local)}
}
function mainBox(project,frame,assets,override,plain=false){
 const clip=locate(project,frame).c;
 const {c,local}=motionAt(project,frame);
 const move=project.hide.fx||plain?Geometry.defaults:motionValues(override||c,local);
 return Geometry.picture(assets[clip.asset],clip,move,plain)
}
const titleFont='600 90px Arial, sans-serif';
function titleBox(ctx,source){
 if(source.typography)return TypeRender.box(ctx,source);
 ctx.save();ctx.font=titleFont;
 const width=ctx.measureText(source.title).width;
 ctx.restore();
 return Geometry.title(source,width)
}
function positionLayer(ctx,rect){
 ctx.translate(rect.x,rect.y);
 ctx.rotate(Geometry.radians(rect.rot));
 ctx.scale(rect.flipX?-1:1,rect.flipY?-1:1);
 ctx.globalAlpha=rect.opacity/100
}
function drawPicture(ctx,source,rect){
 ctx.save();positionLayer(ctx,rect);
 // On the 2x scene, replicate each exactly aligned source pixel in its
 // four subpixels. Bilinear upsampling here blurs the edge a second time
 // when the scene resolves to the original grid.
 const m=ctx.getTransform(),w=source.naturalWidth||source.width,h=source.naturalHeight||source.height;
 if(ctx.canvas.width===Geometry.width*2&&!m.b&&!m.c&&Math.abs(m.a)*rect.w===2*w&&Math.abs(m.d)*rect.h===2*h&&
    (m.e-w)%2===0&&(m.f-h)%2===0)ctx.imageSmoothingEnabled=false;
 ctx.drawImage(source,-rect.w/2,-rect.h/2,rect.w,rect.h);
 ctx.restore()
}

function overlayBox(project,frame,assets,p,override){
 const a=assets[p.source.asset];
 if(!p.source.inheritMotion||project.hide.fx)return Geometry.overlay(a,p.source);
 const {c,local}=motionAt(project,frame);
 return Geometry.picture(a,p.source,motionValues(override?.id===c.id?override:c,local))
}
function pictureMask(p,frame,assets){
 const mask=MaskModel.sample(p.source.mask,frame-p.start);
 if(!VideoMatte.isTrack(mask?.track)||mask.follow!=='clip')return mask;
 const a=assets[p.source.asset],n=a.kind==='image'?0:TimeMap.frame(p.source,frame-p.start,a);
 return {...mask,points:[],strokes:[],region:VideoMatte.region(mask.track,n)}
}
// Apply sparse, bounded foreground color corrections only to the layer.
// The mask, source asset and text occlusion remain independent of RGB.
const paintBuffers=new WeakMap();
function cleanedSource(ctx,img,mask,n){
 const t=mask?.track,r=t?.refine;
 if(!r?.enabled||!r.strength||mask.invert||mask.follow!=='clip')return img;
 const detail=MatteRecipe.frame(r,n);
 if(!detail?.tint||detail.mute||!detail.layers.some((p,i)=>r.visible[i]&&(p.base||p.auto||p.value)))return img;
 const roi=MatteRecipe.tintBounds(detail.tint,t.w,t.h);
 if(!roi)return img;
 let out=paintBuffers.get(ctx);
 if(!out||out.canvas.width!==t.w||out.canvas.height!==t.h){
  out=new OffscreenCanvas(t.w,t.h).getContext('2d',{willReadFrequently:true});paintBuffers.set(ctx,out)
 }
 out.globalCompositeOperation='copy';out.drawImage(img,0,0,t.w,t.h);
 const colors=out.getImageData(roi.x,roi.y,roi.width,roi.height);
 MatteRecipe.tintPixels(colors.data,detail.tint,r.strength,roi,MatteRecipe.colorLocks(r,detail));
 out.putImageData(colors,roi.x,roi.y);
 return out.canvas
}
function maskBox(project,frame,assets,p,mask,override){
 const main=p.lane==='v',a=assets[p.source.asset];
 const rect=main?mainBox(project,frame,assets,override):overlayBox(project,frame,assets,p,override);
 const base=main?Geometry.picture(a,p.source):rect;
 let movement;
 if(Number.isInteger(mask.follow)&&!project.hide.fx){
  const motion=Tracks.find(project,{lane:'fx',id:mask.follow})?.source;
  if(motion){
   const t=clamp(frame-p.start+(mask.offset||0),0,motion.d-1);
   movement=motionValues(override?.id===motion.id?override:motion,t)
  }
 }
 let parent=MaskModel.basis(mask,rect,base,movement);
 if(mask.track?.v===1&&mask.follow==='clip'&&a.kind==='video')
  parent=MaskTrack.apply(parent,MaskTrack.at(mask.track,TimeMap.frame(p.source,frame-p.start,a)));
 return MaskModel.box(mask,parent)
}
function paintLayer(ctx,project,frame,assets,override,p,img,rect,plain=false){
 const effects=[];
 let source=img,flash;
 if(!plain){
  if(p.lane==='v'&&project.flashes?.length&&!project.hide.fx){
   flash=Layers.resolve(project,Tracks.starts(project).map).find(q=>q.start<=frame&&frame<q.start+q.d);
   if(flash?.mask){
    const mask=MaskModel.sample(flash.mask,frame-flash.start);
    effects.push({mask,box:maskBox(project,frame,assets,p,mask,override),background:true})
   }
   else if(flash)source=Composite.picture(ctx,project,frame,assets,img)
  }
  const m=pictureMask(p,frame,assets);
  if(m?.track?.refine){
   const a=assets[p.source.asset];
   source=cleanedSource(ctx,source,m,a.kind==='image'?0:TimeMap.frame(p.source,frame-p.start,a))
  }
  if(m)effects.push({mask:m,box:maskBox(project,frame,assets,p,m,override)})
 }
 Composite.paint(ctx,source,rect,effects,assets,project,flash)
}

// Both paths compose the same full-resolution image. Supersample rotated edges
// before downscaling, never by stretching a lower-resolution preview.
const renderSurfaces=new WeakMap(),gestureSurfaces=new WeakMap();
function drawFrame(ctx,project,frame,assets,override,plain=false,decoded={},gesture=false){
 const visible=type=>plain?[]:LaneModel.list(project,type).filter(lane=>!project.hide[lane])
  .map(lane=>Tracks.active(project,lane,frame)).filter(Boolean);
 const overlays=visible('video'),titles=visible('text');
 const main=locate(project,frame).c;
 const rotated=!plain&&(
  !project.hide.v&&((mainBox(project,frame,assets,override).rot%90)||main.mask||
    project.flashes?.some(e=>e.mask&&e.clipId===main.id))||
  overlays.some(p=>!p.source.adjustment&&(p.source.mask||overlayBox(project,frame,assets,p,override).rot%90))||
  titles.some(p=>p.source.titlePose?.rot%90)
 );
 // A pointer draft uses its own small surface. Never evict the full-size
 // renderer (and its caches) or send draft frames to the encoder.
 const factor=gesture?1/3:rotated?2:1,cache=gesture?gestureSurfaces:renderSurfaces;
 let surface=cache.get(ctx);
 if(!surface||surface.width!==1920*factor){
  surface=new OffscreenCanvas(1920*factor,1080*factor);
  cache.set(ctx,surface)
 }
 const scene=surface.getContext('2d',gesture?{alpha:false,willReadFrequently:true}:{alpha:false});
 scene.imageSmoothingEnabled=true;scene.imageSmoothingQuality=gesture?'low':'high';
 if(!plain&&StackRender.needed(project,main,overlays,titles))
  StackRender.compose(scene,project,frame,assets,override,decoded,overlays,titles);
 else drawScene(scene,project,frame,assets,override,plain,decoded,overlays,titles);
 ctx.save();
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality=gesture?'low':'high';
 ctx.drawImage(surface,0,0,ctx.canvas.width,ctx.canvas.height);
 ctx.restore()
}
function drawScene(ctx,project,frame,assets,override,plain,decoded,overlays,titles){
 const {width:w,height:h}=ctx.canvas,{hide}=project;
 const {c,start}=locate(project,frame),im=decoded.main||assets[c.asset].img;
 ctx.save();
 ctx.fillStyle='#090b0d';ctx.fillRect(0,0,w,h);
 ctx.translate(w/2,h/2);ctx.scale(w/1920,h/1080);
 if(!hide.v&&im&&(im.width||im.naturalWidth)){
  const rect=mainBox(project,frame,assets,override,plain);
  paintLayer(ctx,project,frame,assets,override,{lane:'v',source:c,start},im,rect,plain)
 }
 for(const overlay of overlays){
  const asset=assets[overlay.source.asset],img=decoded[overlay.lane]||asset.img;
  if(img?.width)paintLayer(ctx,project,frame,assets,override,overlay,img,overlayBox(project,frame,assets,overlay,override))
 }
 ctx.restore();
 if(titles.length)drawTitles(ctx,titles)
}
// Isolate text and blurred shadows from video compositing. Rasterize at the full scene
// resolution and reuse only the last matching title stack for each surface.
const titleLayers=new WeakMap();
function drawTitles(scene,titles){
 const {width:w,height:h}=scene.canvas;
 const key=JSON.stringify(titles.map(({source})=>[source.title,source.titlePose]));
 let layer=titleLayers.get(scene);
 if(!layer){
  const surface=new OffscreenCanvas(w,h);
  layer={ctx:surface.getContext('2d',{willReadFrequently:true})};
  titleLayers.set(scene,layer)
 }
 const {ctx}=layer;
 if(key!==layer.key){
  ctx.clearRect(0,0,w,h);
  ctx.save();ctx.translate(w/2,h/2);ctx.scale(w/1920,h/1080);
  for(const title of titles){
   const rect=titleBox(ctx,title.source);
   ctx.save();positionLayer(ctx,rect);
   ctx.scale(rect.scale/100,rect.scale/100);
   ctx.font=titleFont;ctx.fillStyle=rect.color||'#fcfaf7';
   ctx.shadowBlur=15*w/1280;
   ctx.shadowColor='#000a';ctx.textAlign='center';
   ctx.fillText(title.source.title,0,32.4,1920*.83);
   ctx.restore()
  }
  ctx.restore();layer.key=key
 }
 scene.drawImage(ctx.canvas,0,0)
}
