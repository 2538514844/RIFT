// Isolate a layer after masking. All buffers are bounded by simultaneous use,
// not by the number of clips or effects in the project.
const StackRender=(()=>{
 const pools=new WeakMap();
 function pool(scene){
  if(pools.has(scene))return pools.get(scene);
  const {width:w,height:h}=scene.canvas,free=[];
  const scratch={
   take(){
    let ctx=free.pop();
    if(!ctx||ctx.isContextLost())ctx=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
    if(!ctx||ctx.isContextLost())throw Error('无法创建图层画布，请释放内存后重试');
    ctx.resetTransform();ctx.globalAlpha=1;ctx.filter='none';ctx.globalCompositeOperation='source-over';
    ctx.clearRect(0,0,w,h);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality=w<1920?'low':'high';
    return ctx
   },
   release(ctx){
    if(ctx.isContextLost())throw Error('图层画布中断，请释放内存后重试');
    if(free.length<7)free.push(ctx)
   }
  };
  pools.set(scene,scratch);return scratch
 }
 function needed(project,main,overlays,titles){
  // An inactive track must not add another rasterization to an untouched frame.
  return !!((project.stack&&(overlays.length||titles.length))||main.mix||
   overlays.some(p=>p.source.mix||p.source.adjustment||p.source.anchor25)||
   titles.some(p=>p.source.titleMix||p.source.typography||p.source.anchor25))
 }
 function replace(ctx,img){
  ctx.save();ctx.globalCompositeOperation='copy';ctx.drawImage(img,0,0);ctx.restore()
 }
 function paint(ctx,mode,img,opacity=1){
  ctx.save();ctx.globalCompositeOperation=mode;ctx.globalAlpha=opacity;ctx.drawImage(img,0,0);ctx.restore()
 }
 function tint(ctx,color,amount=1){
  ctx.save();ctx.globalCompositeOperation='source-atop';ctx.globalAlpha=amount;
  ctx.fillStyle=color;ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height);ctx.restore()
 }
 function effect(ctx,kind,v,scratch){
  const {width:w,height:h}=ctx.canvas,k=w/1920;
  if(kind==='fill')return tint(ctx,v.color,v.amount/100);
  if(kind==='bars'){
   ctx.save();ctx.fillStyle=v.color;ctx.globalAlpha=v.amount/100;
   ctx.beginPath();
   ctx.rect(0,0,w,h*v.top/100);ctx.rect(0,h*(1-v.bottom/100),w,h*v.bottom/100);
   ctx.rect(0,0,w*v.left/100,h);ctx.rect(w*(1-v.right/100),0,w*v.right/100,h);
   ctx.fill();ctx.restore();return
  }
  if(kind==='space')return TypeRender.plane(ctx,v);
  const tmp=scratch.take();
  try{
   if(kind==='grade'){
    tmp.filter='brightness('+v.brightness+'%) contrast('+v.contrast+'%) saturate('+v.saturation+'%) hue-rotate('+v.hue+'deg)';
    tmp.drawImage(ctx.canvas,0,0);tmp.filter='none';
    if(v.mix)tint(tmp,v.tint,v.mix/100);
    return replace(ctx,tmp.canvas)
   }
   if(kind==='outline'&&v.width>0){
    tmp.drawImage(ctx.canvas,0,0);
    Composite.morphology(tmp,v.width*k);
    tint(tmp,v.color);
    paint(ctx,'destination-over',tmp.canvas,v.amount/100)
   }else if((kind==='inner'||kind==='outer')&&v.radius>0){
    tmp.filter='blur('+v.radius*k+'px)';
    tmp.drawImage(ctx.canvas,0,0);tmp.filter='none';
    if(kind==='inner'){
     tmp.globalCompositeOperation='source-out';tmp.fillStyle=v.color;tmp.fillRect(0,0,w,h);
     paint(ctx,'source-atop',tmp.canvas,v.amount/100)
    }else{
     tint(tmp,v.color);paint(ctx,'destination-over',tmp.canvas,v.amount/100)
    }
   }
  }finally{scratch.release(tmp)}
 }
 function luma(ctx){
  const {width,height}=ctx.canvas,img=ctx.getImageData(0,0,width,height),a=img.data;
  for(let i=0;i<a.length;i+=4)a[i+3]=Math.round(a[i+3]*(54*a[i]+183*a[i+1]+19*a[i+2])/65280);
  ctx.putImageData(img,0,0)
 }
 // Keep at most one isolated, static cutout per renderer. The camera,
 // track matte, text, opacity and blend are composited again every frame.
 function reusable(p){
  const c=p.source;
  return !c.anchor25&&TimeMap.frozen(c)&&c.mask&&!c.inheritMotion&&!c.mask.frames&&
   c.mask.kind!=='image'&&!Number.isInteger(c.mask.follow)&&
   !c.mix?.effects.some(e=>e.enabled&&(['echo','shake','impact','motion'].includes(e.kind)||
    Object.values(e.keys).some(a=>a.length)))
 }
 function compose(scene,project,frame,assets,override,decoded,overlays,titles,until=null,shared=null){
  const scratch=shared||pool(scene),{width:w,height:h}=scene.canvas;
  const {c,start}=locate(project,frame);
  const entries=[{lane:'v',source:c,id:c.id,start,d:c.d},...overlays,...titles].filter(q=>!project.hide[q.lane]);
  const items=new Map(entries.map(q=>[q.lane,q])),hidden=new Set();
  for(const p of entries){
   const matte=SceneFX.read(p).matte;
   if(matte?.only)hidden.add(matte.lane)
  }
  function base(ctx,p,t,images,liveMotion){
   if(AnchorRender.binding(p))return AnchorRender.draw(ctx,project,t,assets,liveMotion,p,scratch,
    (tmp,content)=>base(tmp,content,t,images,liveMotion));
   if(p.source.adjustment){ctx.drawImage(scene.canvas,0,0);return}
   if(Tracks.isTitle(p.lane)){
    if(p.source.typography)return TypeRender.draw(ctx,p,t,project,assets,liveMotion);
    return drawTitles(ctx,[p])
   }
   const main=p.lane==='v',a=assets[p.source.asset],img=images[main?'main':p.lane]||a.img;
   if(!img?.width)return;
   const rect=main?mainBox(project,t,assets,liveMotion):overlayBox(project,t,assets,p,liveMotion);
   ctx.save();ctx.setTransform(w/1920,0,0,h/1080,w/2,h/2);
   paintLayer(ctx,project,t,assets,liveMotion,p,img,rect);ctx.restore()
  }
  function frameEntries(type,t){
   return LaneModel.list(project,type).filter(lane=>!project.hide[lane]).map(l=>Tracks.active(project,l,t)).filter(Boolean)
  }
  function isolated(ctx,p,t=frame,limit=Infinity,history=false){
   const earlier=t!==frame;
   let images=decoded;
   if(earlier){
    images={};
    const prefix='echo-'+(frame-t)+'-';
    for(const [key,value] of Object.entries(decoded))if(key.startsWith(prefix))images[key.slice(prefix.length)]=value
   }
   const current=earlier?null:override;
   if(earlier&&p.source.adjustment){
    compose(ctx,project,t,assets,null,images,frameEntries('video',t),frameEntries('text',t),p.lane,scratch)
   }else base(ctx,p,t,images,current);
   const mix=SceneFX.read(p);
   if(!mix.effects.length)return;
   const matrix=time=>{
    if(p.source.adjustment||Tracks.isTitle(p.lane))return Trajectory.identity;
    const rect=p.lane==='v'?mainBox(project,time,assets,current):overlayBox(project,time,assets,p,current);
    return Trajectory.matrix(rect.x,rect.y,rect.w/1920,rect.rot)
   };
   MotionRender.run(ctx,p,t,scratch,matrix,effect,(past,when,i)=>isolated(past,p,when,i,true),limit,history||!!until)
  }
  scene.save();scene.resetTransform();scene.fillStyle='#090b0d';scene.fillRect(0,0,w,h);
  const layer=scratch.take();
  let retained=false;
  try{
   for(const p of AnchorRender.sequence(TypeRender.sequence(project,items,until),project,frame,assets)){
    if(hidden.has(p.lane))continue;
    layer.clearRect(0,0,w,h);
    if(!shared&&!retained&&reusable(p)&&decoded[p.lane]){
     retained=true;
     const key=JSON.stringify(p.source),asset=assets[p.source.asset];
     const prior=scratch.still;
     if(prior?.key===key&&prior.assets.has(asset))layer.drawImage(prior.image,0,0);
     else{
      isolated(layer,p);
      const image=prior?.image||new OffscreenCanvas(w,h);
      const copy=image.getContext('2d',{willReadFrequently:true});
      replace(copy,layer.canvas);
      scratch.still={key,image,assets:new WeakSet([asset])}
     }
    }else isolated(layer,p);
    const mix=SceneFX.read(p),m=mix.matte;
    if(m){
     const matte=scratch.take(),source=items.get(m.lane);
     try{
      // Sample the other layer before its own track matte. No recursion.
      if(source&&!source.source.adjustment)isolated(matte,source);
      if(m.mode.startsWith('luma'))luma(matte);
      paint(layer,m.mode.endsWith('Inv')?'destination-out':'destination-in',matte.canvas)
     }finally{scratch.release(matte)}
    }
    AnchorRender.cover(layer,project,frame,assets,override,p);
    paint(scene,mix.blend||'source-over',layer.canvas,(mix.opacity??100)/100)
   }
  }finally{
   if(!shared&&!retained)scratch.still=null;
   scratch.release(layer);scene.restore()
  }
 }
 return {compose,needed,paint,replace,pool}
})();
