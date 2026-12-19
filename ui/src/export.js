// Local WebCodecs export. No downloads until the container has been finalized.
const Movie=(()=>{
 const formats={
  mp4:{name:'MP4',detail:'通用播放',container:'Mp4OutputFormat',video:'avc',audio:'aac',videoName:'H.264',audioName:'AAC'},
  mov:{name:'MOV',detail:'后期剪辑',container:'MovOutputFormat',video:'avc',audio:'pcm-s16',videoName:'H.264',audioName:'PCM'},
  webm:{name:'WebM',detail:'网页播放',container:'WebMOutputFormat',video:'vp9',audio:'opus',videoName:'VP9',audioName:'Opus'}
 };
 const sampleRate=48000;
 class ExportError extends Error {}

 async function encode(project,assets,{format,height,volume,signal,progress}){
  if(!globalThis.VideoEncoder||!globalThis.OffscreenCanvas||!globalThis.Mediabunny)
   throw new ExportError('浏览器不支持视频编码，请用新版 Chrome 或 Edge 打开 RIFT.html。');
  const M=Mediabunny, preset=formats[format], width=height*16/9;
  const videoConfig={codec:preset.video,quality:new M.Quality({bitrate:height===1080?10000000:5000000})};
  const mix=Mixer.plan(project,assets);
  if(!mix.hasAudio)volume=0;
  const audioConfig={codec:preset.audio};
  if(preset.audio!=='pcm-s16')audioConfig.quality=new M.Quality({bitrate:96000});
  if(!await M.canEncodeVideo(preset.video,{width,height,quality:videoConfig.quality}))
   throw new ExportError('当前设备无法编码这种视频，请换用'+(format==='webm'?' MP4':' WebM')+' 或降低分辨率。');
  if(volume&&!await M.canEncodeAudio(preset.audio,{sampleRate,numberOfChannels:mix.channels,quality:audioConfig.quality}))
   throw new ExportError('当前设备不支持这种音频编码，请换用 MOV 或关闭声音。');
  {
   const main=project.hide.v?[]:project.clips,overlay=project.hide.ov?[]:(project.parts||[]).filter(p=>p.lane==='ov');
   for(const id of new Set(main.concat(overlay).map(c=>c.asset))){
    signal.throwIfAborted();
    if(assets[id].kind==='video')continue;
    try{await assets[id].img.decode()}
    catch{throw new ExportError('图片「'+assets[id].name+'」无法读取，请替换后重试。')}
   }
  }
  signal.throwIfAborted();
  const total=span(project);
  const surface=new OffscreenCanvas(width,height), ctx=surface.getContext('2d',{alpha:false});
  const container=new M[preset.container](format==='webm'?{}:{fastStart:false});
  const output=new M.Output({format:container,target:new M.BufferTarget()});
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
     const data=Mixer.interleave(Mixer.samples(mix,frame,Math.min(FPS,total-frame),volume));
     const sample=new M.AudioSample({data,format:'f32',numberOfChannels:mix.channels,sampleRate,timestamp:frame/FPS});
     try{await audio.add(sample)}finally{sample.close()}
    }
    if(ctx.isContextLost())throw new ExportError('画面渲染中断，请关闭其他占用内存的页面后重试。');
    const decoded=await reader.read(videoSources(project,frame,assets));
    signal.throwIfAborted();
    drawFrame(ctx,project,frame,assets,null,false,decoded);
    await video.add(frame/FPS,1/FPS);
    if(frame%6===0||frame===total-1){
     progress(frame+1,total);
     await new Promise(resolve=>setTimeout(resolve,0))
    }
   }
   signal.throwIfAborted();
   await output.finalize();
   signal.throwIfAborted();
   return new Blob([output.target.buffer],{type:container.mimeType})
  }finally{
   await reader.close();
   if(output.state!=='finalized')await output.cancel();
   surface.width=surface.height=0
  }
 }
 return {formats,encode,ExportError}
})();
