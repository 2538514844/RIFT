// Transform samples are combined in premultiplied colour. Mirror tiles
// cover only the inverse-projected viewport for the current sample.
const MotionRender=(()=>{
 const T=Trajectory;
 const transforms=new Set(['camera','shake','impact']);
 const blurs=new Set(['motion','direction','radial','zoomBlur']);
 const lenses=new Set(['rgb','warp','fisheye']);
 function stamp(ctx,img,m,mirror){
  if(T.equal(m,T.identity)){ctx.drawImage(img,0,0);return}
  const w=ctx.canvas.width,h=ctx.canvas.height,k=w/1920;
  const [a,b,x,y]=m;
  ctx.save();ctx.translate(w/2,h/2);ctx.transform(a,b,-b,a,k*x,k*y);
  let minX=0,maxX=0,minY=0,maxY=0;
  if(mirror){
   const [c,d,u,v]=T.inverse(m);
   minX=minY=Infinity;maxX=maxY=-Infinity;
   for(const px of [-960,960])for(const py of [-540,540]){
    const i=Math.floor((c*px-d*py+u)/1920+.5);
    const j=Math.floor((d*px+c*py+v)/1080+.5);
    minX=Math.min(minX,i);maxX=Math.max(maxX,i);minY=Math.min(minY,j);maxY=Math.max(maxY,j)
   }
  }
  // Combining multiple extreme zoom-outs can expose hundreds of periods.
  // Fold a double-width, double-height tile in this case.
  if((maxX-minX+1)*(maxY-minY+1)>36){
   const tile=new OffscreenCanvas(2*w,2*h),g=tile.getContext('2d');
   g.drawImage(img,0,0);g.translate(2*w,0);g.scale(-1,1);g.drawImage(img,0,0);
   g.translate(0,2*h);g.scale(1,-1);g.drawImage(img,0,0);g.translate(2*w,0);g.scale(-1,1);g.drawImage(img,0,0);
   ctx.translate(-w/2,-h/2);ctx.fillStyle=ctx.createPattern(tile,'repeat');
   ctx.fillRect(minX*w,minY*h,(maxX-minX+1)*w,(maxY-minY+1)*h)
  }else for(let j=minY;j<=maxY;j++)for(let i=minX;i<=maxX;i++){
   ctx.save();ctx.translate(i*w,j*h);ctx.scale(i%2?-1:1,j%2?-1:1);
   ctx.drawImage(img,-w/2,-h/2);ctx.restore()
  }
  ctx.restore()
 }
 function accumulate(ctx,matrices,mirror,scratch){
  const first=matrices[0];
  if(matrices.every(m=>T.equal(m,first))){
   if(T.equal(first,T.identity))return;
   matrices=[first]
  }
  const tmp=scratch.take();
  try{
   tmp.globalCompositeOperation='lighter';
   let previous=0;
   for(let i=0;i<matrices.length;i++){
    const total=Math.round((i+1)*255/matrices.length);
    tmp.globalAlpha=(total-previous)/255;previous=total;
    stamp(tmp,ctx.canvas,matrices[i],mirror)
   }
   StackRender.replace(ctx,tmp.canvas)
  }finally{scratch.release(tmp)}
 }
 function distort(ctx,kind,v){
  const w=ctx.canvas.width,h=ctx.canvas.height;
  const pixels=ctx.getImageData(0,0,w,h);
  const bytes=T.lens(pixels.data,w,h,kind,v);
  ctx.putImageData(new ImageData(bytes,w,h),0,0)
 }
 function echo(ctx,p,e,frame,scratch,read){
  const taps=SceneFX.taps(e,p,frame);
  if(!taps.length)return;
  const past=scratch.take(),scale=ctx.canvas.width/1920;
  try{
   for(const tap of taps.slice().reverse()){
    past.clearRect(0,0,past.canvas.width,past.canvas.height);
    read(past,frame-tap.lag);
    ctx.save();ctx.globalAlpha=tap.weight;
    ctx.drawImage(past.canvas,tap.x*scale,tap.y*scale);ctx.restore()
   }
  }finally{scratch.release(past)}
 }
 function run(ctx,p,frame,scratch,baseMatrix,process,read,limit,skipEcho){
  const list=SceneFX.read(p).effects,local=frame-p.start;
  const previous=[];
  let pending=false,mirror=false;
  // Defer adjacent camera transforms. Motion blur then samples the original
  // image once per timestamp, without cropping it at the centre pose first.
  function path(t){
   let m=baseMatrix(t);
   for(const e of previous){
    const time=t-p.start;
    m=T.multiply(T.motion(e.kind,SceneFX.values(e,time),time+(e.offset||0)),m)
   }
   return m
  }
  let applied=baseMatrix(frame);
  function flush(){
   if(!pending)return;
   const now=path(frame);
   accumulate(ctx,[T.multiply(now,T.inverse(applied))],mirror,scratch);
   applied=now;pending=false
  }
  for(let i=0;i<Math.min(list.length,limit);i++){
   const e=list[i];if(!e.enabled)continue;
   const v=SceneFX.values(e,local);
   if(transforms.has(e.kind)){previous.push(e);pending=true;mirror=!!v.mirror;continue}
   if(e.kind==='motion'){
    const times=T.shutter(frame,p.start,p.start+p.d,v),inverse=T.inverse(applied);
    accumulate(ctx,times.map(t=>T.multiply(path(t),inverse)),v.mirror,scratch);
    applied=path(frame);pending=false;continue
   }
   flush();
   if(blurs.has(e.kind))accumulate(ctx,T.blur(e.kind,v),v.mirror,scratch);
   else if(lenses.has(e.kind))distort(ctx,e.kind,v);
   else if(e.kind==='echo'){
    if(!skipEcho)echo(ctx,p,e,frame,scratch,(dst,t)=>read(dst,t,i))
   }else process(ctx,e.kind,v,scratch)
  }
  flush()
 }
 return {run,stamp,accumulate}
})();
