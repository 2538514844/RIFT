// Probe local files independently of the timeline. Only verified assets enter the pool.
const MediaFiles=(()=>{
 const maxBytes=1024**3, maxPCM=384*1024**2, maxImages=36000000, maxFrames=18000;
 class Problem extends Error {}
 function check(ok,reason){if(!ok)throw new Problem(reason)}
 function probeRate(times,end){
  times.sort((a,b)=>a-b);
  const start=times[0];
  const fps=[30,60].find(rate=>{
   const valid=(t,i)=>Math.abs(t-start-i/rate)<=.0011;
   return times.every(valid)&&valid(end,times.length)
  });
  check(fps,'仅支持 30 fps 恒定帧率或 60 fps 恒定帧率，请先转换');
  const frames=Math.ceil(times.length*30/fps);
  check(frames>=3&&frames<=maxFrames,'视频需在 3 个工程帧到 10 分钟之间');
  return {fps,frames,nativeFrames:times.length,origin:start}
 }
 const checkRate=(times,end)=>probeRate(times,end).origin;
 function inputFor(file){
  return new Mediabunny.Input({source:new Mediabunny.BlobSource(file),formats:Mediabunny.ALL_FORMATS})
 }
 async function image(name,src){
  const img=new Image();
  img.src=src;
  try{await img.decode()}catch{throw new Problem('图片无法解码')}
  check(img.naturalWidth*img.naturalHeight<=32000000,'图片超过 3200 万像素，请先缩小');
  return {kind:'image',name,src,img,width:img.naturalWidth,height:img.naturalHeight}
 }
 async function poster(video,origin){
  const sink=new Mediabunny.CanvasSink(video,{width:256,height:144,fit:'contain'});
  const first=await sink.getCanvas(origin+1/120);
  check(first,'无法解码视频首帧');
  return thumbnail(first.canvas)
 }
 function dataURL(blob){
  return new Promise((resolve,reject)=>{
   const reader=new FileReader();
   reader.onload=()=>resolve(reader.result);
   reader.onerror=()=>reject(new Problem('读取图片失败'));
   reader.readAsDataURL(blob)
  })
 }
 async function thumbnail(frame){
  const canvas=new OffscreenCanvas(frame.width,frame.height);
  canvas.getContext('2d').drawImage(frame,0,0);
  return dataURL(await canvas.convertToBlob({type:'image/jpeg',quality:.84}))
 }
 async function decodeAudio(track,origin,frames,budget,signal){
  const rate=await track.getSampleRate(),count=await track.getNumberOfChannels();
  check(count===1||count===2,'请先转成单声道或立体声音频');
  check(rate>=8000&&rate<=192000&&await track.canDecode(),'当前浏览器无法解码这条音轨');
  const samples=Math.ceil(frames*rate/30);
  check(samples*count*4<=budget,'解码后的声音超过 384 MB，请先缩短素材或移除未用素材');
  const pcm=Array.from({length:count},()=>new Float32Array(samples));
  let written=0,last;
  for await(const {buffer,timestamp} of new Mediabunny.AudioBufferSink(track).buffers()){
   signal?.throwIfAborted();
   check(buffer.sampleRate===rate&&buffer.numberOfChannels===count,'音频格式中途变化，请先转换');
   // Millisecond container timestamps can round adjacent packets in opposite directions.
   const pos=Math.round((timestamp-origin)*rate);
   const start=Math.abs(pos-last)<=rate*.0011?last:pos;
   last=start+buffer.length;
   if(start>=samples)break;
   if(last<=0)continue;
   for(let c=0;c<count;c++){
    const data=buffer.getChannelData(c).subarray(Math.max(0,-start),Math.min(buffer.length,samples-start));
    pcm[c].set(data,Math.max(0,start))
   }
   written+=buffer.length
  }
  check(written,'没有读到有效声音');
  return {rate,pcm,codec:await track.getCodec(),bytes:samples*count*4}
 }
 function remaining(assets){
  const sum=fn=>assets.reduce((n,a)=>n+fn(a),0);
  return {
   bytes:maxBytes-sum(a=>a.file?.size||0),
   pcm:maxPCM-sum(a=>a.audio?.bytes||0),
   images:maxImages-sum(a=>a.file?0:a.src.length),
   pixels:64000000-sum(a=>a.img?a.width*a.height:0)
  }
 }
 async function open(file,existing,signal,name=file.name.replace(/\.[^.]+$/,'')||file.name){
  const budget=remaining(existing);
  check(existing.length<24,'每个工程最多导入 24 份素材');
  check(file.size>0,'空文件');
  if(/^image\/(webp|png|jpeg)$/.test(file.type)){
   check(file.size*1.34+32<=budget.images,'图片总量超限，请缩小图片');
   const src=await dataURL(file);
   const item=await image(name,src);
   check(item.width*item.height<=budget.pixels,'项目图片总像素超过 6400 万，请先缩小');
   return item
  }
  check(file.size<=budget.bytes,'音视频总量不能超过 1 GB');
  check(globalThis.Mediabunny,'请使用完整的离线版 RIFT.html');
  const input=inputFor(file);
  try{
   const video=await input.getPrimaryVideoTrack(), sound=await input.getPrimaryAudioTrack();
   check(video||sound,'没有找到可用的音视频轨道');
   const asset={name,file,kind:video?'video':'audio'};
   if(video){
    const times=[];
    for await(const packet of new Mediabunny.EncodedPacketSink(video).packets(undefined,undefined,{metadataOnly:true})){
     signal?.throwIfAborted();
     times.push(packet.timestamp);
     check(times.length<=maxFrames*2,'视频过长，请截到 10 分钟内')
    }
    Object.assign(asset,probeRate(times,await video.computeDuration()));
    asset.width=await video.getDisplayWidth();asset.height=await video.getDisplayHeight();
    check(asset.width*asset.height<=4096*2160,'视频超过 4K，请先缩小');
    asset.codec=await video.getCodec();
    check(await video.canDecode(),'此设备无法解码视频，请尝试 H.264 MP4 或 VP9 WebM');
    asset.src=await poster(video,asset.origin)
   }else{
    asset.origin=Math.max(0,await sound.getFirstTimestamp());
    asset.frames=Math.ceil((await sound.computeDuration()-asset.origin)*30-1e-6);
    check(asset.frames>=1&&asset.frames<=maxFrames,'音频需在 1 帧到 10 分钟之间')
   }
   if(sound)asset.audio=await decodeAudio(sound,asset.origin,asset.frames,budget.pcm,signal);
   return asset
  }catch(error){
   if(signal?.aborted||error instanceof Problem)throw error;
   throw new Problem('文件损坏或编码不支持，请尝试 MP4、MOV、WebM、WAV 或 MP3')
  }finally{input.dispose()}
 }
 return {open,image,inputFor,thumbnail,probeRate,checkRate,remaining,Problem,maxBytes,maxImages}
})();
if(typeof module!=='undefined')module.exports=MediaFiles;
