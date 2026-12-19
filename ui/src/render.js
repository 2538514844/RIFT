function motionAt(project,frame){
 const fx=project.parts?.length && Tracks.active(project,'fx',frame);
 return fx?{c:fx.source,start:fx.start,local:frame-fx.start}:locate(project,frame)
}
const titleAt=(project,frame)=>Tracks.active(project,'t',frame)?.source.title||'';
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
 ctx.drawImage(source,-rect.w/2,-rect.h/2,rect.w,rect.h);
 ctx.restore()
}

// Both paths compose the same full-resolution image. Supersample rotated edges
// before downscaling, never by stretching a lower-resolution preview.
const renderSurfaces=new WeakMap();
function drawFrame(ctx,project,frame,assets,override,plain=false,decoded={}){
 const rotated=!plain&&(
  (mainBox(project,frame,assets,override).rot%90)||
  Tracks.active(project,'ov',frame)?.source.box?.rot%90||
  Tracks.active(project,'t',frame)?.source.titlePose?.rot%90
 );
 const factor=rotated?2:1;
 let surface=renderSurfaces.get(ctx);
 if(!surface||surface.width!==1920*factor){
  surface=new OffscreenCanvas(1920*factor,1080*factor);
  renderSurfaces.set(ctx,surface)
 }
 const scene=surface.getContext('2d',{alpha:false});
 scene.imageSmoothingEnabled=true;scene.imageSmoothingQuality='high';
 drawScene(scene,project,frame,assets,override,plain,decoded);
 ctx.save();
 ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 ctx.drawImage(surface,0,0,ctx.canvas.width,ctx.canvas.height);
 ctx.restore()
}
function drawScene(ctx,project,frame,assets,override,plain,decoded){
 const {width:w,height:h}=ctx.canvas,{hide}=project;
 const {c}=locate(project,frame),im=decoded.main||assets[c.asset].img;
 ctx.save();
 ctx.fillStyle='#090b0d';ctx.fillRect(0,0,w,h);
 ctx.translate(w/2,h/2);ctx.scale(w/1920,h/1080);
 if(!hide.v&&im&&(im.width||im.naturalWidth)){
  const rect=mainBox(project,frame,assets,override,plain);
  const source=plain?im:Composite.picture(ctx,project,frame,assets,im);
  drawPicture(ctx,source,rect)
 }
 const overlay=!plain&&!hide.ov&&Tracks.active(project,'ov',frame);
 if(overlay){
  const asset=assets[overlay.source.asset],img=decoded.ov||asset.img;
  if(img?.width)drawPicture(ctx,img,Geometry.overlay(asset,overlay.source))
 }
 const title=!plain&&!hide.t&&Tracks.active(project,'t',frame);
 if(title){
  const rect=titleBox(ctx,title.source);
  ctx.save();positionLayer(ctx,rect);
  ctx.scale(rect.scale/100,rect.scale/100);
  ctx.font=titleFont;ctx.fillStyle=rect.color||'#fcfaf7';
  ctx.shadowBlur=15*w/1280;
  ctx.shadowColor='#000a';ctx.textAlign='center';
  ctx.fillText(title.source.title,0,32.4,1920*.83);
  ctx.restore()
 }
 ctx.restore()
}
