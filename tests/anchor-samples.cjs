// Extract the actual editor poses and unscaled preview frames for verify_editor.py.
const {editor}=require('./browser.cjs');
const {resolve}=require('node:path');
const fs=require('node:fs');
const M=require('../ui/vendor/mediabunny.min.js');
const {run}=require('./fixtures.cjs');
const {compare}=require('./offline-check.cjs');
const assert=require('node:assert/strict');

async function checkStreams(path,count){
 const file=new M.Input({source:new M.BufferSource(fs.readFileSync(path)),formats:M.ALL_FORMATS});
 try{
  const video=await file.getPrimaryVideoTrack(),audio=await file.getPrimaryAudioTrack();
  assert.equal(await video.getDisplayWidth(),1920);assert.equal(await video.getDisplayHeight(),1080);
  assert.equal(await video.getCodec(),'avc');assert.equal(await audio.getCodec(),'aac');
  assert.equal(await audio.getNumberOfChannels(),2);assert.equal(await audio.getSampleRate(),48000);
  const times=[];
  for await(const p of new M.EncodedPacketSink(video).packets())times.push(p.timestamp);
  assert.equal(times.length,count);
  times.sort((a,b)=>a-b).forEach((time,i)=>assert.ok(Math.abs(time-i/30)<.001));
  const bytes=run(['-xerror','-i',path,'-vn','-f','f32le','pipe:1']);
  const samples=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  assert.ok(Math.abs(samples.length-3200*count)<5000);
  assert.ok(samples.some(x=>Math.abs(x)>.002),'音轨静音')
 }finally{file.dispose()}
}

async function review(ui,prefix,count){
 const {page,click,evaluate,el}=ui;
 await evaluate(()=>{
  $('anchorReviewOpen').click();
  const view=$('arView');
  window.reviewRun={start:performance.now(),frames:[],times:[]};
  new MutationObserver(()=>{
   reviewRun.frames.push(Number(view.dataset.frame));reviewRun.times.push(performance.now())
  }).observe(view,{attributeFilter:['data-frame']})
 });
 await page.waitForFunction(()=>$('arPlay')?.textContent==='播放',null,{timeout:90000});
 const {frames,times,start}=await evaluate(()=>window.reviewRun);
 assert.deepEqual(frames,Array.from({length:count},(_,i)=>i));
 const delays=times.slice(1).map((t,i)=>t-times[i]);
 const log={frames,preload:times[0]-start,play:times.at(-1)-times[0],longest:Math.max(...delays),delays};
 fs.writeFileSync(prefix+'-review.json',JSON.stringify(log));
 console.log('review',prefix,frames.length,'preload, play, longest ms',log.preload,log.play,log.longest);
 if(process.env.RIFT_ANCHOR_CAPTURE_REVIEW){
  // Read the actual review canvas after playback. Capture separately so
  // getImageData and disk writes cannot change the cadence being tested.
  const [file]=await Promise.all([page.waitForEvent('download'),evaluate(count=>{
   const view=$('arView'),ctx=view.getContext('2d'),slider=$('arSeek');
   const pictures=[];
   for(let i=0;i<count;i++){
    slider.value=i;slider.dispatchEvent(new Event('input'));
    if(Number(view.dataset.frame)!==i)throw Error('定位试播画面失败');
    pictures.push(ctx.getImageData(0,0,view.width,view.height).data)
   }
   const link=document.createElement('a');
   link.href=URL.createObjectURL(new Blob(pictures,{type:'application/octet-stream'}));
   link.download='review.rgba';link.click();
   setTimeout(()=>URL.revokeObjectURL(link.href),10000)
  },count)]);
  await file.saveAs(prefix+'-draft.rgba');
  assert.equal(fs.statSync(prefix+'-draft.rgba').size,640*360*4*count)
 }
 const target=count===100?49:78;
 await evaluate(n=>{$('arSeek').value=n;$('arSeek').dispatchEvent(new Event('input'))},target);
 assert.equal(await el('#arView').getAttribute('data-frame'),String(target));
 await page.screenshot({path:prefix+'-review.png'});
 await click('#arLocate');await evaluate(()=>previewFrames.ready());
 assert.equal(await evaluate(()=>f),target);
 assert.ok(await evaluate(()=>!edits.canUndo&&$('shade').hidden&&!$('arView')))
}

// Real-time transport follows audio. Count every missed frame separately
// from the strict ordered cache playback above and the final still redraw.
async function playback(ui,prefix,count){
 await ui.jump(0);
 const {page,evaluate,click}=ui;
 await evaluate(()=>{
  if(loop)$('loop').click();
  window.liveRun={seen:[],refresh:[],start:performance.now()};
  // A single refresh can include several writes. Sample the latest
  // picture independently and do not count the final paused HD redraw.
  const run=liveRun;
  function sample(){
   if(liveRun!==run||!playing)return;
   const n=Number(canvas.dataset.frame);
   if(run.refresh.at(-1)?.[0]!==n)run.refresh.push([n,performance.now()-run.start]);
   run.raf=requestAnimationFrame(sample)
  }
  liveRun.monitor=new MutationObserver(()=>{
   run.seen.push([Number(canvas.dataset.frame),performance.now()-run.start,f,playing]);
   if(!run.raf&&playing)run.raf=requestAnimationFrame(sample)
  });
  liveRun.monitor.observe(canvas,{attributeFilter:['data-frame']})
 });
 await click('#play');
 await page.waitForFunction(()=>!playing);
 const {seen,refresh}=await evaluate(async()=>{
  await previewFrames.ready();liveRun.monitor.disconnect();
  cancelAnimationFrame(liveRun.raf);
  if(!$('frameError').hidden)throw Error($('frameError').textContent);
  return {seen:liveRun.seen,refresh:liveRun.refresh}
 });
 const frames=seen.map(([n])=>n),unique=new Set(seen.filter(s=>s[3]).map(s=>s[0]));
 assert.equal(frames[0],0);assert.equal(frames.at(-1),count-1);
 assert.ok(frames.every((n,i)=>!i||n>=frames[i-1]));
 const missing=Array.from({length:count},(_,i)=>i).filter(n=>!unique.has(n));
 const gaps=seen.slice(1).flatMap(([,t,,running],i)=>running?[t-seen[i][1]]:[]);
 const displayed=new Set(refresh.map(s=>s[0]));
 const missedRefresh=Array.from({length:count},(_,i)=>i).filter(n=>!displayed.has(n));
 const log={count,unique:unique.size,missing,delay:Math.max(...gaps),seen,refresh,missedRefresh};
 console.log('live',prefix,log.unique,'/',count,'missing',missing,'refresh gaps',missedRefresh,'longest ms',log.delay);
 return log
}
async function compareForeground(ui,prefix){
 const result=await ui.evaluate(async()=>{
  const reader=createFrameReader(false,true),count=span(doc);
  const ctx=new OffscreenCanvas(640,360).getContext('2d',{alpha:false,willReadFrequently:true});
  const samples=[[],[]];
  let changed=0;
  try{
   for(let n=0;n<count;n++){
    const images=await reader.read(videoSources(doc,n,pool));
    if(!liveVideoFrames.has(images.main))throw Error('未命中本机快速解码');
    function render(fast){
     // The sequential reader reuses this canvas for subsequent frames.
     if(!fast)liveVideoFrames.delete(images.main);
     try{
      const start=performance.now();
      drawFrame(ctx,doc,n,pool,null,false,images,true);
      const data=ctx.getImageData(0,0,640,360).data;
      samples[+fast].push(performance.now()-start);
      return data
     }finally{if(!fast)liveVideoFrames.add(images.main)}
    }
    const a=render(!!(n%2)),b=render(!(n%2));
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])changed++
   }
  }finally{await reader.close()}
  return {count,changed,meanMs:samples.map(times=>times.reduce((a,b)=>a+b,0)/count)}
 });
 console.log('foreground, full vs sparse',prefix,result);
 assert.equal(result.changed,0)
}
// Check the picture behind each live frame number. Step a running session
// with a stationary audio clock so readbacks cannot induce dropped frames.
// The separate, uninstrumented playback runs measure actual wall-clock timing.
async function comparePlayback(ui,prefix){
 const {page,evaluate}=ui;
 await ui.load(resolve(prefix+'.rift'));await ui.click('.clip.caption');await ui.jump(0);
 const [file,info]=await Promise.all([page.waitForEvent('download',{timeout:90000}),evaluate(async()=>{
  if(loop)$('loop').click();
  await previewFrames.ready();
  const elapsed=Music.elapsed,sound=Music.play,present=presentScene;
  const frames=[],count=span(doc);
  let prepared=0;
  try{
   Music.play=()=>true;Music.elapsed=()=>0;
   presentScene=(ctx,surface,draft)=>{
    if(ctx===g&&playing){
     if(!draft||surface.width!==640||surface.height!==360||f!==frames.length)
      throw Error('普通播放帧序或尺寸不符 · '+f);
     if(surface===anchorPlayback?.out?.canvas)prepared++;
     frames.push(surface.getContext('2d').getImageData(0,0,640,360).data)
    }
    return present(ctx,surface,draft)
   };
   play();
   for(let n=0;n<count;n++){
    if(n)go(n);
    await previewFrames.ready();
    if(!playing||Number(canvas.dataset.frame)!==n||frames.length!==n+1)
     throw Error('预读时未显示第 '+n+' 帧')
   }
  }finally{
   Music.play=sound;Music.elapsed=elapsed;presentScene=present;
   stop();await previewFrames.ready()
  }
  const url=URL.createObjectURL(new Blob(frames,{type:'application/octet-stream'}));
  download(url,'live.rgba');setTimeout(()=>URL.revokeObjectURL(url),10000);
  return {count,prepared}
 })]);
 assert.equal(info.prepared,info.count-1);
 const actual=fs.readFileSync(await file.path()),expected=fs.readFileSync(prefix+'-draft.rgba');
 const stride=640*360*4;
 assert.equal(actual.length,info.count*stride);assert.equal(expected.length,actual.length);
 for(let n=0;n<info.count;n++){
  const frame=a=>a.subarray(n*stride,(n+1)*stride);
  assert.ok(frame(actual).equals(frame(expected)),'普通播放与试播画布不符 · '+prefix+' · '+n)
 }
 await file.delete();
 console.log('live vs review RGBA',prefix,info,'identical')
}
async function collect(ui,prefix){
 const {jump,click,evaluate,page}=ui;
 await ui.load(prefix+'.rift');await click('.clip.caption');
 const result=await evaluate(()=>{
  const p=Tracks.find(doc,trackUI.selection),binding=p.source.anchor25;
  const track=Anchor25.active(binding),poses=[];
  for(let i=0;i<span(doc);i++)poses.push(AnchorRender.current(doc,i,pool,binding));
  return {mode:binding.mode,layout:binding.layout,poses,reference:track.reference,automatic:track.frames,
   support:binding.tracks.support,refined:binding.refined,manual:track.manual,bounds:AnchorRender.bounds(g,p,pool)}
 });
 const sky=result.poses.length===100;
 assert.ok(result.refined);assert.equal(result.poses.length,sky?100:138);
 assert.equal(result.manual.length,0);assert.equal(result.reference,sky?217:149);
 assert.ok(result.poses.every((p,i)=>p.frame===(sky?168:105)+i&&!p.hold));
 await checkStreams(prefix+'.mp4',result.poses.length);
 fs.writeFileSync(prefix+'-poses.json',JSON.stringify(result));
 for(const i of sky?[0,24,49,73,90,99]:[0,12,44,78,80,84,99,117,125,126,127,137]){
  await jump(i);
  const url=await evaluate(()=>canvas.toDataURL());
  fs.writeFileSync(prefix+'-preview-'+i+'.png',Buffer.from(url.split(',')[1],'base64'));
  if(i===44||i===78||i===49)await page.screenshot({path:prefix+'-ui-'+i+'.png'})
 }
 await compare(ui,sky?49:126);
 await playback(ui,prefix,result.poses.length);
 await review(ui,prefix,result.poses.length);
 console.log(prefix,result.mode,result.poses.length,result.bounds,result.layout);
}
(async()=>{
 let done;
 try{
  const ui=await editor({after:fn=>done=fn},1440,900);
  ui.page.setDefaultTimeout(30000);
  for(const prefix of process.argv.slice(2)){
   if(process.env.RIFT_ANCHOR_COMPARE_LIVE){await comparePlayback(ui,prefix);continue}
   if(process.env.RIFT_ANCHOR_COMPARE_FOREGROUND){
    await ui.load(resolve(prefix+'.rift'));await compareForeground(ui,prefix);continue
   }
   if(!process.env.RIFT_ANCHOR_REPLAYS){await collect(ui,resolve(prefix));continue}
   await ui.load(resolve(prefix+'.rift'));await ui.click('.clip.caption');
   const count=await ui.evaluate(()=>span(doc)),runs=[];
   for(let i=0;i<Number(process.env.RIFT_ANCHOR_REPLAYS);i++)runs.push(await playback(ui,prefix,count));
   const browser=/msedge/i.test(process.env.RIFT_BROWSER)?'edge':'chrome';
   fs.writeFileSync(prefix+'-'+browser+'-live.json',JSON.stringify(runs))
  }
 }finally{if(done)await done()}
})().catch(e=>{console.error(e);process.exitCode=1});
