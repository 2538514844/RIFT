// Local WebCodecs export. No downloads until the container has been finalized.
const Movie=(()=>{
 const formats={
  mp4:{name:'MP4',detail:'通用播放',container:'Mp4OutputFormat',video:'avc',audio:'aac',videoName:'H.264',audioName:'AAC'},
  mov:{name:'MOV',detail:'后期剪辑',container:'MovOutputFormat',video:'avc',audio:'pcm-s16',videoName:'H.264',audioName:'PCM'},
  webm:{name:'WebM',detail:'网页播放',container:'WebMOutputFormat',video:'vp9',audio:'opus',videoName:'VP9',audioName:'Opus'}
 };
 const sampleRate=48000;
 class ExportError extends Error {}

 function validRange(start,end,total){
  return Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&start<end&&end<=total
 }
 async function prepare(project,assets,start,end,signal){
  const ids=new Set(),starts=Tracks.starts(project).map;
  const hits=(s,d)=>s<end&&s+d>start;
  if(!project.hide.v){
   for(const c of project.clips)if(hits(starts.get(c.id),c.d))ids.add(c.asset);
   if(!project.hide.fx)for(const e of Layers.resolve(project,starts)){
    if(hits(e.start,e.d))ids.add(project.masks.find(m=>m.id===e.maskId).asset)
   }
  }
  if(!project.hide.ov)for(const p of Tracks.items(project,false)){
   if(p.lane==='ov'&&hits(p.start,p.d))ids.add(p.source.asset)
  }
  for(const id of ids){
   signal.throwIfAborted();
   const a=assets[id];
   if(!a)throw new ExportError('有素材丢失，请检查工程');
   if(a.kind==='video')continue;
   try{await a.img.decode()}
   catch{throw new ExportError('图片「'+a.name+'」无法读取，请替换后重试。')}
  }
 }
 async function encode(project,assets,{format,height,volume,signal,progress,start=0,end=span(project)}){
  if(!validRange(start,end,span(project)))throw new ExportError('请检查导出帧范围');
  if(!Object.hasOwn(formats,format)||![720,1080].includes(height))throw new ExportError('导出格式或分辨率无效');
  if(!globalThis.VideoEncoder||!globalThis.OffscreenCanvas||!globalThis.Mediabunny)
   throw new ExportError('浏览器不支持视频编码，请用新版 Chrome 或 Edge 打开 RIFT.html。');
  const M=Mediabunny, preset=formats[format], width=height*16/9;
  const videoConfig={codec:preset.video,quality:new M.Quality({bitrate:height===1080?10000000:5000000})};
  const mix=Mixer.plan(project,assets);
  if(project.mute||!mix.hasAudio)volume=0;
  const audioConfig={codec:preset.audio};
  if(preset.audio!=='pcm-s16')audioConfig.quality=new M.Quality({bitrate:mix.channels*96000});
  if(!await M.canEncodeVideo(preset.video,{width,height,quality:videoConfig.quality}))
   throw new ExportError('当前设备无法编码这种视频，请换用'+(format==='webm'?' MP4':' WebM')+' 或降低分辨率。');
  if(volume&&!await M.canEncodeAudio(preset.audio,{sampleRate,numberOfChannels:mix.channels,quality:audioConfig.quality}))
   throw new ExportError('当前设备不支持这种音频编码，请换用 MOV 或关闭声音。');
  await prepare(project,assets,start,end,signal);
  signal.throwIfAborted();
  const total=end-start;
  const surface=new OffscreenCanvas(width,height), ctx=surface.getContext('2d',{alpha:false});
  const container=new M[preset.container](format==='webm'?{}:{fastStart:false});
  const store=createBlobStore();
  const target=new M.StreamTarget(new WritableStream({write:store.write}),{chunked:true,chunkSize:1024*1024});
  const output=new M.Output({format:container,target});
  const video=new M.CanvasSource(surface,videoConfig);
  const audio=volume?new M.AudioSampleSource(audioConfig):null;
  output.addVideoTrack(video,{frameRate:FPS});
  if(audio)output.addAudioTrack(audio);
  const reader=createFrameReader();
  try{
   await output.start();
   for(let frame=0;frame<total;frame++){
    signal.throwIfAborted();
    if(audio&&frame%FPS===0){
     const data=Mixer.interleave(Mixer.samples(mix,start+frame,Math.min(FPS,total-frame),volume));
     const sample=new M.AudioSample({data,format:'f32',numberOfChannels:mix.channels,sampleRate,timestamp:frame/FPS});
     try{await audio.add(sample)}finally{sample.close()}
    }
    if(ctx.isContextLost())throw new ExportError('画面渲染中断，请关闭其他占用内存的页面后重试。');
    let decoded;
    try{decoded=await reader.read(videoSources(project,start+frame,assets))}
    catch{throw new ExportError('无法解码工程第 '+(start+frame)+' 帧，请检查对应素材后重试。')}
    signal.throwIfAborted();
    drawFrame(ctx,project,start+frame,assets,null,false,decoded);
    await video.add(frame/FPS,1/FPS);
    if(frame%6===0||frame===total-1){
     progress(frame+1,total,store.size);
     await new Promise(resolve=>setTimeout(resolve,0))
    }
   }
   signal.throwIfAborted();
   await output.finalize();
   signal.throwIfAborted();
   return store.finish(container.mimeType)
  }finally{
   try{await reader.close()}finally{
    try{if(output.state!=='finalized')await output.cancel()}
    finally{store.clear();surface.width=surface.height=0}
   }
  }
 }
 return {formats,validRange,encode,ExportError}
})();
