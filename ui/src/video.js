// A live composite reads the same RGB for the base picture and the foreground.
// Decode to a native-size CPU canvas once to avoid a GPU readback per layer.
// Stills and movie encoding always use the original CanvasSink.
const liveVideoFrames=new WeakSet();
function playbackSink(track,source,options){
 let fallback,ctx,sink;
 return {async *canvases(start){
  if(!fallback){
   let started=false;
   try{
    sink??=new Mediabunny.VideoSampleSink(track,{hardwareAcceleration:'prefer-software'});
    ctx??=new OffscreenCanvas(source.width,source.height).getContext('2d',{alpha:false,willReadFrequently:true});
    liveVideoFrames.add(ctx.canvas);
    for await(const sample of sink.samples(start)){
     const {timestamp}=sample;
     try{
      ctx.clearRect(0,0,source.width,source.height);
      sample.drawWithFit(ctx,{fit:'fill'})
     }finally{sample.close()}
     started=true;
     yield {timestamp,canvas:ctx.canvas}
    }
    if(started)return
   }catch(error){
    if(started)throw error
   }
   // Some systems only expose a hardware decoder for this profile.
   fallback=new Mediabunny.CanvasSink(track,options)
  }
  yield* fallback.canvases(start)
 }}
}
// One sequential decoder per visible layer. A jump restarts at the requested frame.
function createVideoReader(reduced,playback=false){
 let asset,input,sink,stream,index=-1,canvas;
 async function close(){
  const previous=stream,file=input;
  asset=input=sink=stream=canvas=null;index=-1;
  try{await previous?.return()}finally{file?.dispose()}
 }
 async function read(source,frame){
  if(!Number.isInteger(frame)||frame<0||frame>=TimeMap.count(source))throw Error('素材帧号越界');
  if(source!==asset){
   await close();
   input=MediaFiles.inputFor(source.file);
   const options={poolSize:2};
   // A reduced reader is opt-in. The editor and the encoder both request native frames.
   if(reduced&&(source.width>1280||source.height>720)){
    if(source.width/source.height>=16/9)options.width=1280;
    else options.height=720
   }
   const track=await input.getPrimaryVideoTrack();
   sink=playback&&!reduced&&source.codec==='avc'?playbackSink(track,source,options):new Mediabunny.CanvasSink(track,options);
   asset=source
  }
  if(frame===index)return canvas;
  if(!stream||frame<index||frame-index>5){
   await stream?.return();
   stream=sink.canvases(asset.origin+Math.max(0,frame-.08)/(asset.fps||FPS));
   index=frame-1
  }
  while(index<frame){
   const {value}=await stream.next();
   if(!value)throw Error('视频提前结束');
   const actual=Math.round((value.timestamp-asset.origin)*(asset.fps||FPS));
   if(actual<index+1)continue;
   if(actual!==index+1)throw Error('视频源缺少第 '+(index+1)+' 帧');
   const next=value.canvas;
   if(!next?.width||!next.height||next.getContext?.('2d')?.isContextLost?.())
    throw Error('视频解码画布不可用，请释放内存后重试');
   canvas=next;index=actual
  }
  return canvas
 }
 return {read,close}
}
function currentSources(project,frame,assets){
 const {c,local}=locate(project,frame),asset=assets[c.asset],out=[];
 if(!project.hide.v&&asset.kind==='video')out.push({slot:'main',asset,frame:TimeMap.frame(c,local,asset),
  native:!!(c.mask||project.flashes?.some(e=>e.clipId===c.id))});
 for(const lane of LaneModel.list(project,'video')){
  const overlay=!project.hide[lane]&&Tracks.active(project,lane,frame);
  if(!overlay||overlay.source.adjustment)continue;
  const source=assets[overlay.source.asset];
  if(source.kind==='video')out.push({slot:lane,asset:source,frame:TimeMap.frame(overlay.source,frame-overlay.start,source),
   native:!!overlay.source.mask})
 }
 return out
}
// Random access and range export use the same explicit historical requests.
// Reuse each video slot for a given lag across all consumers in the stack.
function videoSources(project,frame,assets){
 const out=currentSources(project,frame,assets);
 const {c,start}=locate(project,frame);
 const entries=[{lane:'v',source:c,start},...LaneModel.list(project,'video').map(l=>Tracks.active(project,l,frame))];
 const added=new Set();
 for(const p of entries){
  if(!p||project.hide[p.lane]||!p.source.mix)continue;
  for(const e of p.source.mix.effects){
   if(!e.enabled||e.kind!=='echo')continue;
   for(const {lag} of SceneFX.taps(e,p,frame)){
    for(const src of currentSources(project,frame-lag,assets)){
     // An upper layer may be used as a matte by a lower one. Include it
     // in adjustment-layer history even when it is hidden from the stack.
     if(!p.source.adjustment&&src.slot!==(p.lane==='v'?'main':p.lane))continue;
     const slot='echo-'+lag+'-'+src.slot;
     if(!added.has(slot)){out.push({...src,slot});added.add(slot)}
    }
   }
  }
 }
 return out
}
function createFrameReader(reduced=false,playback=false){
 const readers=new Map();
 async function read(sources){
  const decoded={};
  let problem;
  for(const [key,reader] of readers){
   if(sources.some(s=>s.slot===key))continue;
   readers.delete(key);
   try{await reader.close()}catch(e){problem??=e}
  }
  if(problem)throw problem;
  // Bound simultaneous decoder surfaces for multi-track echoes. Never
  // substitute a stale frame if the project exceeds the runtime budget.
  const seen=new Map();
  if(sources.some(s=>s.slot.startsWith('echo-'))){
   const frames=new Map();let pixels=0;
   for(const {asset,frame} of sources){
    if(!frames.has(asset))frames.set(asset,new Set());
    if(frames.get(asset).has(frame))continue;
    frames.get(asset).add(frame);
    pixels+=asset.width*asset.height
   }
   if(pixels>96000000)throw Error('同时取样超过 9600 万像素，请减少残影数或视频图层')
  }
  for(const {slot,asset,frame} of sources){
   if(seen.get(asset)?.has(frame)){decoded[slot]=seen.get(asset).get(frame);continue}
   if(!seen.has(asset))seen.set(asset,new Map());
   if(!readers.has(slot))readers.set(slot,createVideoReader(reduced,playback));
   decoded[slot]=await readers.get(slot).read(asset,frame);
   seen.get(asset).set(frame,decoded[slot])
  }
  return decoded
 }
 return {read,close:()=>read([])}
}
// Coalesce pointer moves. Still images render synchronously, including in the offline demo.
function createPreviewQueue(showError){
 const reader=createFrameReader(),live=createFrameReader(false,true);
 let next,task,revision=0,usingLive=false;
 // A slider can redraw the same video several dozen times. Share a small
 // CPU copy between the picture, its matte and duplicate cutouts, only
 // during an interactive pass. Decoder canvases are pooled and mutable.
 const drafts=[];
 function interactive(request,frames){
  if(!request.draft)return frames;
  const result={...frames};
  for(const {slot,asset,frame} of request.sources){
   const img=frames[slot];
   if(!img)continue;
   // A draft may share a decode with an unmasked layer or an echo. Never
   // shrink its RGB until all source mattes have been applied.
   const native=request.sources.some(s=>s.asset===asset&&s.frame===frame&&s.native);
   let copy=drafts.find(q=>q.asset===asset&&q.frame===frame&&q.native===native);
   if(!copy){
    const scale=native?1:Math.min(1,1280/img.width,720/img.height);
    const w=Math.max(1,Math.round(img.width*scale)),h=Math.max(1,Math.round(img.height*scale));
    let view;
    if(drafts.length>=4){
     // Never recycle a view still needed by any slot in this request.
     const stale=drafts.findIndex(q=>!request.sources.some(s=>s.asset===q.asset&&s.frame===q.frame));
     if(stale<0)continue;
     view=drafts.splice(stale,1)[0].view
    }
    if(!view||view.width!==w||view.height!==h)view=new OffscreenCanvas(w,h);
    const ctx=view.getContext('2d',{willReadFrequently:true});
    ctx.globalCompositeOperation='copy';ctx.drawImage(img,0,0,w,h);
    copy={asset,frame,view,native};drafts.push(copy)
   }
   result[slot]=copy.view
  }
  return result
 }
 async function pump(){
  while(next){
   const request=next;next=null;
   try{
    if(request.prefetch){
     // A ready sample can otherwise run the entire next composite in
     // microtasks before the browser presents the current picture.
     await new Promise(resolve=>setTimeout(resolve,0));
     if(request.id!==revision)continue
    }
    if(usingLive!==request.live){
     await (usingLive?live:reader).close();
     usingLive=request.live
    }
    const frames=await (usingLive?live:reader).read(request.sources);
    if(request.id===revision||(request.running&&next?.running&&next.sources.length))
     request.draw(usingLive?frames:interactive(request,frames))
   }catch(error){
    try{await (usingLive?live:reader).close()}catch{} // Keep the original decode error and allow the next seek.
    if(!request.prefetch&&request.id===revision)showError(error||Error('视频解码中断'))
   }
  }
  task=null
 }
 function request(sources,draw,running,draft=false,live=false){
  const id=++revision;
  if(!draft)drafts.length=0;
  if(!sources.length)draw({});
  next={id,sources,draw:sources.length?draw:()=>{},running,draft,live:live&&running};
  if(!task)task=pump()
 }
 // Only the active draw can fill the idle decoder slot. Real requests
 // always win. A speculative read never presents or reports a failure.
 function prefetch(sources,draw){
  if(!task||next||!usingLive||!sources.length)return;
  next={id:revision,sources,draw,live:true,prefetch:true}
 }
 return {request,prefetch,ready:()=>task}
}
