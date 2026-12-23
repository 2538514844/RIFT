// Convert each grayscale image to alpha once. Both preview and export reuse this mask.
const Composite=(()=>{
 const masks=new WeakMap(),surfaces=new WeakMap(),centres=new WeakMap();
 let builds=0;
 function alpha(img){
  if(masks.has(img))return masks.get(img);
  const w=img.naturalWidth,h=img.naturalHeight;
  const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(img,0,0);
  const frame=ctx.getImageData(0,0,w,h),data=frame.data;
  let l=w,r=-1,t=h,b=-1;
  for(let i=0;i<data.length;i+=4){
   const gray=(54*data[i]+183*data[i+1]+19*data[i+2])/256;
   data[i+3]=Math.round(data[i+3]*gray/255);
   if(data[i+3]>=128){
    const x=(i/4)%w,y=Math.floor(i/4/w);
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y)
   }
  }
  if(r>=0)centres.set(img,[(l+r+1)/(2*w),(t+b+1)/(2*h)]);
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
 const regions=new WeakMap(),soft=new WeakMap(),supports=new WeakMap();
 // Keep partially transparent image pixels at their original opacity. Only
 // their support participates in the convolution, not the opacity twice.
 function support(img){
  if(!img.naturalWidth)return img;
  if(supports.has(img))return supports.get(img)||img;
  const w=img.naturalWidth,h=img.naturalHeight;
  const c=new OffscreenCanvas(w,h),ctx=c.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(img,0,0);
  const frame=ctx.getImageData(0,0,w,h),a=frame.data;
  let changed=false;
  for(let i=3;i<a.length;i+=4)if(a[i]&&a[i]<255){changed=true;a[i]=255}
  if(changed)ctx.putImageData(frame,0,0);
  supports.set(img,changed?c:null);return changed?c:img
 }
 function writeRegion(region,data){
  if(region.alpha!==undefined)VideoMatte.alphaInto(region,data.data,4,3);
  else for(let i=0;i<region.runs.length;i+=2){
   const start=region.runs[i],length=region.runs[i+1];
   data.data.fill(255,start*4,(start+length)*4)
  }
 }
 function requirePlane(ctx){
  if(!ctx||ctx.isContextLost())throw Error('抠像画布不可用，请释放内存后重试')
 }
 function regionImage(region){
  const cached=regions.get(region);
  if(cached&&!cached.getContext('2d').isContextLost())return cached;
  const c=new OffscreenCanvas(region.w,region.h),ctx=c.getContext('2d',{willReadFrequently:true});
  requirePlane(ctx);
  const data=ctx.createImageData(c.width,c.height);
  writeRegion(region,data);ctx.putImageData(data,0,0);requirePlane(ctx);
  regions.set(region,c);return c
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
 function stencil(matte,mask,box,assets,project,source){
  const {w,h}=box,scale=source?.scale??matte.canvas.width/1920;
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
   // Blur the final silhouette, including cut-outs, inverted areas and
   // intersections with the picture. Clipping *after* blurring a larger
   // shape left hard seams wherever the source ended before the mask.
   if(source){
    matte.save();
    if(mask.invert){
     matte.save();matte.resetTransform();matte.globalCompositeOperation='source-out';
     matte.fillStyle='#fff';matte.fillRect(0,0,matte.canvas.width,matte.canvas.height);matte.restore()
    }
    matte.globalCompositeOperation='destination-in';
    drawPicture(matte,support(source.img),{...source.rect,opacity:100});
    matte.restore()
   }
   let surface=soft.get(matte);
   const {width,height}=matte.canvas;
   if(!surface||surface.width!==width||surface.height!==height){
    surface=new OffscreenCanvas(width,height);soft.set(matte,surface)
   }
   const out=surface.getContext('2d',source?.draft?{willReadFrequently:true}:undefined);
   out.clearRect(0,0,width,height);
   out.filter='blur('+mask.feather*scale+'px)';
   out.drawImage(matte.canvas,0,0);out.filter='none';
   matte.save();matte.resetTransform();matte.clearRect(0,0,width,height);matte.drawImage(surface,0,0);matte.restore()
  }
 }
 // A raster matte belongs to the source samples. Filtering F and A separately
 // gives filter(F)*filter(A) instead of filter(F*A), leaking hidden RGB.
 // Canvas stores premultiplied RGBA. Keep it that way through every transform.
 function aligned(mask,box,rect,w,h){
  return mask.region&&mask.region.w===w&&mask.region.h===h&&
   !mask.expand&&!mask.feather&&!mask.points?.length&&!mask.strokes?.length&&mask.kind==='polygon'&&
   box.x===rect.x&&box.y===rect.y&&box.rot===rect.rot&&!!box.flipX===!!rect.flipX&&!!box.flipY===!!rect.flipY&&
   Math.abs(box.w-rect.w)<1e-8&&Math.abs(box.h-rect.h)<1e-8
 }
 // For live playback, composite only the occupied part of a sparse V1
 // matte. Keep every soft pixel in native coordinates until RGB * alpha
 // has been computed. Stills and exports use the full-frame path below.
 const previewTiles=new WeakMap();
 function sparsePreview(ctx,img,rect,{w,h,alpha}){
  if(!alpha)return;
  let l=w,t=h,r=0,b=0;
  if(!VideoMatte.walk(alpha,w*h,(a,z)=>{
   const first=Math.floor(a/w),last=Math.floor((z-1)/w);
   // A run that wraps around also spans the full width of the tile.
   l=Math.min(l,first===last?a%w:0);r=Math.max(r,first===last?(z-1)%w+1:w);
   t=Math.min(t,first);b=Math.max(b,last+1)
  }))throw Error('原片透明度数据损坏');
  const width=r-l,height=b-t;
  let tile=previewTiles.get(ctx);
  if(!tile||tile.ctx.canvas.width!==w||tile.ctx.canvas.height!==h||tile.ctx.isContextLost()){
   const source=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
   requirePlane(source);
   tile={ctx:source};
   previewTiles.set(ctx,tile)
  }
  if(!tile.data||tile.data.width<width||tile.data.height<height){
   const tw=Math.min(w,Math.ceil(width/128)*128),th=Math.min(h,Math.ceil(height/128)*128);
   tile.data=tile.ctx.createImageData(tw,th)
  }
  const src=tile.ctx,data=tile.data,bytes=data.data,stride=data.width;
  bytes.fill(0,0,height*stride*4);
  VideoMatte.walk(alpha,w*h,(a,z,values,offset)=>{
   let dest=(a%w-l+(Math.floor(a/w)-t)*stride)*4+3;
   for(let i=a;i<z;i++,dest+=4)bytes[dest]=values?values[offset+i-a]:255
  });
  // Preserve the full native sampling grid during the final transform.
  // Drawing a translated subrectangle directly changes fractional rounding.
  src.clearRect(0,0,w,h);
  src.putImageData(data,l,t,0,0,width,height);
  src.save();src.beginPath();src.rect(l,t,width,height);src.clip();
  src.globalCompositeOperation='source-in';
  src.drawImage(img,l,t,width,height,l,t,width,height);
  src.restore();
  requirePlane(src);
  drawPicture(ctx,src.canvas,rect)
 }
 const nativeLayers=new WeakMap();
 function premultiply(ctx,img,rect,masks,assets,project,flash){
  const w=img.naturalWidth||img.width,h=img.naturalHeight||img.height;
  let pair=nativeLayers.get(ctx);
  if(!pair||pair.color.canvas.width!==w||pair.color.canvas.height!==h||
     pair.color.isContextLost()||pair.matte.isContextLost()){
   const plane=()=>new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
   pair={color:plane(),matte:plane()};
   requirePlane(pair.color);requirePlane(pair.matte);
   nativeLayers.set(ctx,pair)
  }
  const {color,matte}=pair;
  color.globalCompositeOperation='copy';color.drawImage(img,0,0,w,h);
  const sx=w/rect.w,sy=h/rect.h,flip=!!rect.flipX!==!!rect.flipY;
  const local={x:0,y:0,w:rect.w,h:rect.h,rot:0,opacity:100};
  for(const {mask,box,background} of masks){
   matte.resetTransform();matte.clearRect(0,0,w,h);
   if(aligned(mask,box,rect,w,h)){
    // A track produces a new sparse region object on every read. Do not
    // create one canvas per video frame or depend on when it is collected.
    const data=pair.data??=matte.createImageData(w,h);
    data.data.fill(0);writeRegion(mask.region,data);
    matte.putImageData(data,0,0)
   }
   else{
    // Cancel picture motion in scene units, including mirrored axes. Keep
    // source-mask offsets, independent motion, expansion and feather in pixels.
    const relative={...box,...Geometry.local(rect,box.x,box.y),rot:(flip?-1:1)*(box.rot-rect.rot),
     flipX:!!box.flipX!==!!rect.flipX,flipY:!!box.flipY!==!!rect.flipY};
    matte.setTransform(sx,0,0,sy,w/2,h/2);
    stencil(matte,mask,relative,assets,project,{img,rect:local,scale:sx,draft:true})
   }
   requirePlane(matte);
   color.globalCompositeOperation=mask.invert&&!mask.feather?'destination-out':'destination-in';
   color.drawImage(matte.canvas,0,0);
   if(background){
    color.globalCompositeOperation='destination-over';color.fillStyle=flash.color;color.fillRect(0,0,w,h)
   }
  }
  requirePlane(color);color.globalCompositeOperation='source-over';
  return color.canvas
 }
 // A single, reusable layer pair per renderer. Destination-in needs a full-frame
 // transparent mask so that even pixels outside the transformed bounds are cleared.
 const buffers=new WeakMap();
 const raster=mask=>!!(mask.region||mask.kind==='image'||mask.strokes?.length);
 function paint(ctx,img,rect,masks,assets,project,flash){
  if(!masks.length)return drawPicture(ctx,img,rect);
  if(ctx.canvas.width===640&&masks.length===1&&liveVideoFrames.has(img)){
   const {mask,box,background}=masks[0];
   if(!background&&!mask.invert&&typeof mask.region?.alpha==='string'&&aligned(mask,box,rect,img.width,img.height))
    return sparsePreview(ctx,img,rect,mask.region)
  }
  if(masks.some(({mask})=>raster(mask))){
   const texture=premultiply(ctx,img,rect,masks,assets,project,flash);
   return drawPicture(ctx,texture,rect)
  }
  const {width:w,height:h}=ctx.canvas;
  let pair=buffers.get(ctx);
  if(!pair||pair.content.canvas.width!==w||pair.content.canvas.height!==h){
   // The small interactive layer is read back for morphology. Keep its
   // colour, alpha and blur on the same backend to avoid a round trip.
   pair={content:new OffscreenCanvas(w,h).getContext('2d',w<1920?{willReadFrequently:true}:undefined),mattes:new Map()};
   buffers.set(ctx,pair)
  }
  const {content,mattes}=pair;
  function reset(c,ratio=1){
   c.resetTransform();c.clearRect(0,0,w,h);
   const m=ctx.getTransform();
   c.setTransform(m.a*ratio,m.b*ratio,m.c*ratio,m.d*ratio,m.e*ratio,m.f*ratio);
   c.imageSmoothingEnabled=true;c.imageSmoothingQuality=w<1920?'low':'high'
  }
  reset(content);
  drawPicture(content,img,{...rect,opacity:100});
  for(const {mask,box,background} of masks){
   // For wide feathers sample the matte at >= 4 samples per sigma.
   // Colour is always kept at scene resolution. Limit cached planes per layer.
   const sigma=mask.feather*w/1920;
   const div=sigma>=16&&w>=3840?4:sigma>=8&&w>=1920?2:1;
   // Keep the original rasterizer for full-size vector edges. Chromium
   // rounds coverage differently on canvases forced into readback mode.
   const read=w<1920||!!(mask.expand&&(mask.kind==='image'||mask.region||mask.strokes?.length));
   const key=read?-div:div;
   if(!mattes.has(key)){
    if(mattes.size>=2)mattes.delete(mattes.keys().next().value);
    const canvas=new OffscreenCanvas(w/div,h/div);
    mattes.set(key,canvas.getContext('2d',read?{willReadFrequently:true}:undefined))
   }
   const matte=mattes.get(key);
   reset(matte,1/div);
   stencil(matte,mask,box,assets,project,{img,rect,draft:w<1920});
   content.save();content.resetTransform();
   content.globalCompositeOperation=mask.invert&&!mask.feather?'destination-out':'destination-in';
   content.drawImage(matte.canvas,0,0,w,h);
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
 function centre(img){alpha(img);return centres.get(img)||[.5,.5]}
 return {paint,picture,stencil,morphology,alpha,centre,get builds(){return builds}}
})();
