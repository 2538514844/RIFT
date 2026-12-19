const test=require('node:test');
const assert=require('node:assert/strict');
const {join}=require('node:path');
const fs=require('node:fs');
const {editor}=require('./browser.cjs');
const {file,run,frameNumber,width,height}=require('./fixtures.cjs');
const M=require('../ui/vendor/mediabunny.min.js');

function decodeVideo(path){
 return run(['-xerror','-i',path,'-an','-vsync','0','-vf','scale=384:216','-pix_fmt','rgb24','-f','rawvideo','pipe:1'])
}
function decodeAudio(path){
 const bytes=run(['-xerror','-i',path,'-vn','-f','f32le','pipe:1']);
 return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4)
}
async function inspect(path,format,length,outputHeight){
 const input=new M.Input({source:new M.BufferSource(fs.readFileSync(path)),formats:M.ALL_FORMATS});
 try{
  const v=await input.getPrimaryVideoTrack(),a=await input.getPrimaryAudioTrack();
  assert.equal(await v.getDisplayHeight(),outputHeight);
  assert.equal(await v.getDisplayWidth(),outputHeight*16/9);
  assert.equal(await a.getNumberOfChannels(),2);
  assert.equal(await a.getSampleRate(),48000);
  assert.equal(await a.getCodec(),{mp4:'aac',mov:'pcm-s16',webm:'opus'}[format]);
  const times=[];
  for await(const p of new M.EncodedPacketSink(v).packets())times.push(p.timestamp);
  assert.equal(times.length,length);
  times.sort((a,b)=>a-b).forEach((time,i)=>assert.ok(Math.abs(time-i/30)<.001))
 }finally{input.dispose()}
}
function level(data,start,count,channel){
 let energy=0;
 for(let i=0;i<count;i++)energy+=data[(start+i)*2+channel]**2;
 return Math.sqrt(energy/count)
}
function verifyFrames(video,length,start,source){
 const stride=width*height*3;
 assert.equal(video.length,length*stride);
 const color=(i,x,y)=>video.subarray(stride*i+(y*width+x)*3,stride*i+(y*width+x)*3+3);
 for(let i=0;i<length;i++){
  const t=start+i;
  const flash=t>=285&&t<289;
  const bg=color(i,36,60),subject=color(i,184,80);
  if(flash)assert.ok(Math.max(...bg)<12,'expected black at '+t+' got '+bg.join());
  else {
   assert.ok(bg[2]>130&&bg[1]>75,'lost background at '+t);
   assert.equal(frameNumber(video,width,height,stride*i),source(t),'frame '+t)
  }
  assert.ok(subject[0]>198&&subject[1]<122&&subject[2]<80,'subject '+t+' '+subject.join());
  const pip=color(i,310,170);
  if(t>=120&&t<165)assert.ok(pip[0]>180,'missing overlay at '+t);
  else assert.ok(pip[2]>120||flash,'unexpected overlay at '+t)
 }
}

test('真实成片 · 切点、画中画、标记、混音、区间、取消、重试、三格式独立解码',async t=>{
 const {page,el,evaluate,click,add,save,load,drag,jump,key}=await editor(t);
 const samples=process.env.RIFT_SAMPLES;
 const outHeight=samples?1080:720;
 const downloads=[];
 page.on('download',d=>downloads.push(d.suggestedFilename()));
 if(samples)fs.mkdirSync(samples,{recursive:true});
 await add('clock.mov','tune.wav','still.png','mask.png');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await jump(7);await click('#trimStart'); // source 7..359
 await jump(97);await key('s'); // source 7..103,104..359
 await el('.vid[data-id="30"]').dragTo(el('.vid[data-id="1"]'));
 const source=t=>t<256?104+t:7+t-256;
 await jump(120);await click('[data-asset="10"] .asset-info');await click('#overlayAsset');
 await drag('[data-part="ov"] .grip.out',-45);
 assert.equal(await evaluate(()=>doc.parts[0].d),45);
 await jump(30);await click('[data-asset="9"] .asset-info');await click('#audioOne');
 await el('#clipGain').fill('25');
 await jump(285);await key('d');
 await click('[data-asset="11"] .asset-info');await click('#useMask');
 await click('[data-panel="tools"]');await el('#toolSelect').selectOption('background-flash');
 await click('#applyTool');
 const path=await save();
 if(samples)fs.copyFileSync(path,join(samples,'RIFT-0.5.rift'));
 await page.reload();await load(path);
 const project=await evaluate(()=>doc);
 assert.deepEqual(project.clips.map(c=>[c.sourceIn,c.d]),[[104,256],[7,97]]);
 assert.equal(project.flashes[0].d,4);
 await click('#safe');await click('[data-mode="compare"]');
 await click('#export');
 await el('#movieRange').selectOption('custom');
 await el('#movieFrom').fill('300');await el('#movieThrough').fill('299');assert.ok(await el('#makeMovie').isDisabled());
 await el('#movieRange').selectOption('all');
 await click('#makeMovie');await page.waitForFunction(()=>$('movieBar').value>12);await click('#cancelMovie');
 await page.waitForFunction(()=>!movieJob);
 await evaluate(()=>{
  const original=createFrameReader;
  createFrameReader=()=>{
   const r=original(),read=r.read;
   let count=0;
   r.read=async sources=>{
    if(++count===12){createFrameReader=original;throw Error('test decoder failure')}
    return read(sources)
   };
   return r
  }
 });
 await click('#makeMovie');await el('#movieInfo.invalid').waitFor();
 assert.match(await el('#movieInfo').innerText(),/11 帧/);
 assert.equal(downloads.filter(n=>!n.endsWith('.rift')).length,0);
 await click('#close');
 async function download(format,range='all'){
  await click('#export');await click('[name="format"][value="'+format+'"]');
  await el('#movieSize').selectOption(String(outHeight));
  await el('#movieRange').selectOption(range);
  if(range==='custom'){
   await el('#movieFrom').fill('253');await el('#movieThrough').fill('299')
  }
  const [d]=await Promise.all([page.waitForEvent('download',{timeout:150000}),click('#makeMovie')]);
  const path=await d.path();
  if(samples&&range==='all')await d.saveAs(join(samples,'RIFT-0.5-1080p.'+format));
  return path
 }
 const checks=[];
 for(const format of ['mp4','mov','webm']){
  const path=await download(format);
  await inspect(path,format,353,outHeight);
  const video=decodeVideo(path);
  verifyFrames(video,353,0,source);
  const data=decodeAudio(path);
  assert.ok(Math.abs(data.length/2-353*1600)<1600);
  for(const frame of [1,16,31,76,151,241,264,279,294,339]){
   for(const c of [0,1])assert.ok(level(data,frame*1600+200,1000,c)>.17,'pulse '+frame+' in '+format)
  }
  for(const frame of [10,77+5,257,286]){
   for(const c of [0,1])assert.ok(level(data,frame*1600,1300,c)<.01,'silence '+frame+' in '+format)
  }
  assert.ok(level(data,30*1600+250,1000,0)>.045,'second music track '+format);
  checks.push([format,fs.statSync(path).size,video.length/(width*height*3),data.length/2]);
  assert.deepEqual(await evaluate(()=>doc),project)
 }
 const short=await download('mov','custom');
 await inspect(short,'mov',47,outHeight);
 verifyFrames(decodeVideo(short),47,253,source);
 assert.ok(level(decodeAudio(short),11*1600+200,1000,0)>.17);
 const clip=await download('mp4','clip');
 await inspect(clip,'mp4',97,outHeight);
 verifyFrames(decodeVideo(clip),97,256,source);
 t.diagnostic('format, bytes, decoded frames, PCM samples per channel '+JSON.stringify(checks));
 assert.equal(await evaluate(()=>Composite.builds),1)
});
