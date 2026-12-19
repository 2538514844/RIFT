// One sequential decoder per visible layer. A jump restarts at the requested frame.
function createVideoReader(reduced){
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
   sink=new Mediabunny.CanvasSink(await input.getPrimaryVideoTrack(),options);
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
   canvas=value.canvas;index=actual
  }
  return canvas
 }
 return {read,close}
}
function videoSources(project,frame,assets){
 const {c,local}=locate(project,frame),asset=assets[c.asset],out=[];
 if(!project.hide.v&&asset.kind==='video')out.push({slot:'main',asset,frame:TimeMap.frame(c,local,asset)});
 for(const lane of LaneModel.list(project,'video')){
  const overlay=!project.hide[lane]&&Tracks.active(project,lane,frame);
  if(!overlay||overlay.source.adjustment)continue;
  const source=assets[overlay.source.asset];
  if(source.kind==='video')out.push({slot:lane,asset:source,frame:TimeMap.frame(overlay.source,frame-overlay.start,source)})
 }
 return out
}
function createFrameReader(reduced=false){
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
  for(const {slot,asset,frame} of sources){
   if(!readers.has(slot))readers.set(slot,createVideoReader(reduced));
   decoded[slot]=await readers.get(slot).read(asset,frame)
  }
  return decoded
 }
 return {read,close:()=>read([])}
}
// Coalesce pointer moves. Still images render synchronously, including in the offline demo.
function createPreviewQueue(showError){
 const reader=createFrameReader();
 let next,task,revision=0;
 async function pump(){
  while(next){
   const request=next;next=null;
   try{
    const frames=await reader.read(request.sources);
    if(request.id===revision||(request.running&&next?.running&&next.sources.length))request.draw(frames)
   }catch(error){
    try{await reader.close()}catch{} // Keep the original decode error and allow the next seek.
    if(request.id===revision)showError(error||Error('视频解码中断'))
   }
  }
  task=null
 }
 function request(sources,draw,running){
  const id=++revision;
  if(!sources.length)draw({});
  next={id,sources,draw:sources.length?draw:()=>{},running};
  if(!task)task=pump()
 }
 return {request,ready:()=>task}
}
