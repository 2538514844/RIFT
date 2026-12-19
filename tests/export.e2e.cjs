const test=require('node:test');
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {pathToFileURL}=require('node:url');
const {readFile}=require('node:fs/promises');
const {execFileSync}=require('node:child_process');
const {chromium}=require('playwright');
const M=require('../ui/vendor/mediabunny.min.js');

async function checkMovie(file,ext,height,frames,audio){
 const input=new M.Input({source:new M.BufferSource(await readFile(file)),formats:M.ALL_FORMATS});
 try{
  const v=await input.getPrimaryVideoTrack(), a=await input.getPrimaryAudioTrack();
  assert.equal(await v.getCodec(),ext==='webm'?'vp9':'avc');
  assert.equal(await v.getDisplayWidth(),height*16/9);
  assert.equal(await v.getDisplayHeight(),height);
  const times=[];
  for await(const packet of new M.EncodedPacketSink(v).packets())times.push(packet.timestamp);
  assert.equal(times.length,frames);
  times.sort((a,b)=>a-b).forEach((time,i)=>assert.ok(Math.abs(time-i/30)<.001));
  assert.ok(Math.abs(await v.computeDuration()-frames/30)<.001);
  if(!audio)return assert.equal(a,null);
  assert.equal(await a.getCodec(),audio);
  assert.equal(await a.getSampleRate(),48000);
  assert.ok(Math.abs(await a.computeDuration()-frames/30)<1/30);
 }finally{input.dispose()}
}

// Optional independent check. Decode every frame and compare cut boundaries to the clean preview.
async function decodeMovie(page,file){
 const decode=(...args)=>execFileSync(process.env.RIFT_FFMPEG,
  ['-v','error','-xerror','-i',file,...args,'pipe:1'],{maxBuffer:40e6});
 const video=decode('-an','-vsync','0','-vf','format=rgb24,scale=160:90:flags=lanczos','-pix_fmt','rgb24','-f','rawvideo');
 const stride=160*90*3;
 assert.equal(video.length,720*stride);
 const refs=await page.evaluate(()=>{
  const screen=document.createElement('canvas'), ctx=screen.getContext('2d');
  screen.width=160;screen.height=90;
  // Compare filtered RGB at the same size, not a nearest four-pixel sample of 1080p.
  ctx.imageSmoothingQuality='high';
  const refs={}, old=mode;
  mode='edit';
  for(const frame of [0,45,89,90,120,149,150,224,225,255,285,314,315,344,345,404,405,509,510,584,585,719]){
   paint(doc,frame);
   ctx.drawImage(canvas,0,0,160,90);
   refs[frame]=Array.from(ctx.getImageData(0,0,160,90).data).filter((_,i)=>i%4!==3)
  }
  mode=old;paint();
  return refs
 });
 for(const [frame,ref] of Object.entries(refs)){
  const delta=ref.reduce((sum,v,i)=>sum+Math.abs(v-video[frame*stride+i]),0)/stride;
  assert.ok(delta<5,'frame '+frame+' mean error '+delta)
 }
 const pcm=decode('-vn','-f','f32le');
 const data=new Float32Array(pcm.buffer,pcm.byteOffset,pcm.length/4);
 const expected=await page.evaluate(()=>[0,30,300,690].map(frame=>
  Array.from(Music.samples(frame,6,Tracks.audioStart(doc),volume(),48000))));
 for(const [i,frame] of [0,30,300,690].entries()){
  let diff=0,power=0;
  expected[i].forEach((v,j)=>{
   diff+=(data[frame*1600+j]-v)**2;
   power+=v*v
  });
  assert.ok(power?diff/power<.32:diff<.0001,'audio frame '+frame+' error '+diff+' / '+power)
 }
}

test('离线导出 · 取消、失败恢复、完整三格式、音轨偏移及无声短片',async t=>{
 const browser=await chromium.launch(process.env.RIFT_BROWSER?{executablePath:process.env.RIFT_BROWSER}:{channel:'chrome'});
 t.after(()=>browser.close());
 const page=await browser.newPage({offline:true,viewport:{width:1366,height:768}});
 const downloads=[], errors=[];
 page.on('download',d=>downloads.push(d.suggestedFilename()));
 page.on('pageerror',e=>errors.push(e.message));
 const click=s=>page.locator(s).click();
 await page.goto(pathToFileURL(resolve(__dirname,'../RIFT.html')).href);
 await page.evaluate(()=>propose('摇摆减半'));
 await click('#export');
 assert.ok(await page.locator('#shade').isHidden());
 await page.evaluate(()=>decide(false));
 await click('#export');
 await page.evaluate(()=>{window.savedEncoder=window.VideoEncoder;window.VideoEncoder=undefined});
 await click('#makeMovie');
 assert.match(await page.locator('#movieInfo').innerText(),/不支持视频编码/);
 await page.evaluate(()=>{window.VideoEncoder=window.savedEncoder;delete window.savedEncoder});
 for(const cancel of [()=>click('#cancelMovie'),()=>page.keyboard.press('Escape')]){
  await click('#makeMovie');
  await page.waitForFunction(()=>$('movieBar').value>12);
  await cancel();
  await page.waitForFunction(()=>!movieJob);
  assert.ok(await page.locator('#makeMovie').isEnabled())
 }
 // Throw after encoding starts to exercise cleanup, then reuse the same dialog.
 await page.evaluate(()=>{
  const render=drawFrame;
  drawFrame=(...args)=>{
   if(args[2]===12){drawFrame=render;throw Error('test frame error')}
   render(...args)
  }
 });
 await click('#makeMovie');
 await page.locator('#movieInfo.invalid').waitFor();
 assert.equal(downloads.length,0);
 await click('#close');
 await click('#safe');
 await click('[data-mode="compare"]');
 async function save(ext,height,frames,codec){
  const before=await page.evaluate(()=>({doc,f,mode}));
  await click('#export');
  await click('input[name="format"][value="'+ext+'"]');
  await page.selectOption('#movieSize',String(height));
  if(!codec)await page.uncheck('#movieAudio');
  const [d]=await Promise.all([page.waitForEvent('download',{timeout:180000}),click('#makeMovie')]);
  assert.ok(d.suggestedFilename().endsWith('.'+ext));
  const file=await d.path();
  await checkMovie(file,ext,height,frames,codec);
  if(frames===720&&process.env.RIFT_FFMPEG)await decodeMovie(page,file);
  assert.deepEqual(await page.evaluate(()=>({doc,f,mode})),before)
 }
 await save('mp4',1080,720,'aac');
 await page.evaluate(()=>{
  doc=Tracks.place(doc,{lane:'t',id:1},225,4).doc;
  doc=Tracks.place(doc,{lane:'fx',id:4},120).doc;
  doc=Tracks.place(doc,{lane:'a',id:0},30).doc;
  render()
 });
 await save('mov',720,720,'pcm-s16');
 await page.evaluate(()=>{doc=Tracks.place(doc,{lane:'a',id:0},-30).doc;render()});
 await save('webm',720,720,'opus');
 await page.evaluate(()=>{
  const p=seed();p.clips=p.clips.slice(0,1);p.clips[0].d=37;p.clips[0].keys={};p.marks=[];
  newDoc(p,[],0)
 });
 await click('#mute');
 await click('#export');
 assert.ok(await page.locator('#movieAudio').isDisabled());
 await click('#close');
 await click('#mute');
 await save('mp4',720,37,null);
 await save('mp4',720,37,'aac');
 assert.equal(new Set(downloads).size,5);
 assert.deepEqual(errors,[])
});
