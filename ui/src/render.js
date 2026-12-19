function motionAt(project,frame){
 const fx=project.parts?.length && Tracks.active(project,'fx',frame);
 return fx?{c:fx.source,start:fx.start,local:frame-fx.start}:locate(project,frame)
}
const titleAt=(project,frame)=>Tracks.active(project,'t',frame)?.source.title||'';

// Only the preview may supply a draft motion or request the original picture.
function drawFrame(ctx,project,frame,assets,override,plain=false){
 const {width:w,height:h}=ctx.canvas, {hide}=project;
 const {c}=locate(project,frame), im=assets[c.asset].img;
 ctx.save();
 ctx.fillStyle='#090b0d';
 ctx.fillRect(0,0,w,h);
 if(im.naturalWidth&&!hide.v){
  ctx.save();
  const ratio=Math.max(w/im.naturalWidth,h/im.naturalHeight),x=im.naturalWidth*ratio,y=im.naturalHeight*ratio;
  if(!plain&&!hide.fx){
   const {c:motion,local}=motionAt(project,frame), src=override||motion;
   const sc=at(src,'scale',local)/100;
   ctx.translate(w/2+at(src,'x',local)*w/1920,h/2+at(src,'y',local)*h/1080);
   ctx.rotate(at(src,'rot',local)*Math.PI/180);
   ctx.scale(sc,sc);
   ctx.translate(-w/2,-h/2);
   ctx.globalAlpha=at(src,'opacity',local)/100
  }
  ctx.drawImage(im,(w-x)/2,(h-y)*(c.asset===5?.68:.51),x,y);
  ctx.restore()
 }
 const title=!plain&&!hide.t&&titleAt(project,frame);
 if(title){
  ctx.font='600 '+w*60/1280+'px Arial, sans-serif';
  ctx.fillStyle='#fcfaf7';
  ctx.shadowBlur=15*w/1280;
  ctx.shadowColor='#000a';
  ctx.textAlign='center';
  ctx.fillText(title,w/2,h*.53,w*.83)
 }
 ctx.restore()
}
