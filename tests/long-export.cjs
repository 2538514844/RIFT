// Optional sustained run. Run after fixtures.cjs. No files outside the browser's temporary download directory.
const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {frameNumber}=require('./fixtures.cjs');
const {spawn}=require('node:child_process');
const {stat}=require('node:fs/promises');

async function stream(path,args,check){
 const child=spawn(process.env.RIFT_FFMPEG||'ffmpeg',['-v','error','-xerror','-i',path,...args,'pipe:1'],{windowsHide:true});
 const exit=new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve)});
 child.stderr.on('data',data=>process.stderr.write(data));
 try{for await(const data of child.stdout)check(data)}
 finally{if(child.exitCode===null&&!child.stdout.readableEnded)child.kill()}
 assert.equal(await exit,0)
}

test('连续导出十分钟 · 分块写入、18000 帧连续编号、48 kHz 双声道脉冲与音画尾端',async t=>{
 const {page,el,evaluate,click,add}=await editor(t);
 await add('clock.mov','clock.mp4');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await evaluate(()=>{
  doc.clips=Array.from({length:120},(_,i)=>({...doc.clips[0],id:1+i,d:150,sourceIn:i%2?100:10,asset:8+i%2}));
  doc.marks=Array.from({length:600},(_,i)=>({uid:i+1,start:i*30,bind:null}));
  render()
 });
 await click('#export');
 await el('#movieSize').selectOption('720');
 await click('[name="format"][value="mov"]');
 const start=Date.now();
 const download=page.waitForEvent('download',{timeout:2400000});
 const report=setInterval(async()=>{
  try{console.log(await evaluate(()=>[$('movieStage').textContent,$('moviePercent').textContent]))}catch{}
 },30000);
 let path;
 try{
  await click('#makeMovie');
  path=await Promise.race([download.then(d=>d.path()),page.locator('#movieInfo.invalid').waitFor({timeout:2400000}).then(async()=>{throw Error(await el('#movieInfo').innerText())})])
 }finally{clearInterval(report)}
 const elapsed=Date.now()-start;
 t.diagnostic('bytes='+ (await stat(path)).size+' encodeMs='+elapsed);
 const width=96,height=54,stride=width*height*3;
 let n=0,tail=Buffer.alloc(0);
 await stream(path,['-an','-vsync','0','-vf','scale=96:54','-pix_fmt','rgb24','-f','rawvideo'],chunk=>{
  const data=Buffer.concat([tail,chunk]);
  let offset=0;
  while(offset+stride<=data.length){
   const source=n%150+(Math.floor(n/150)%2?100:10);
   assert.equal(frameNumber(data,width,height,offset),source,'frame '+n);
   n++;offset+=stride
  }
  tail=data.subarray(offset)
 });
 assert.equal(n,18000);assert.equal(tail.length,0);
 let bytes=0,checks=0,frame=0;
 await stream(path,['-vn','-f','s16le'],chunk=>{
  const data=Buffer.concat([tail,chunk]);bytes+=chunk.length;
  let offset=0;
  while(offset+6400<=data.length){
   if(frame%15===5||frame%15===12){
    const peaks=[0,0];
    for(let i=0;i<1600;i+=3)for(const c of [0,1])peaks[c]=Math.max(peaks[c],Math.abs(data.readInt16LE(offset+i*4+c*2)));
    if(frame%15===5)assert.ok(peaks.every(p=>p>12500),'pulse at '+frame+' '+peaks);
    else assert.ok(peaks.every(p=>p<500),'silence at '+frame+' '+peaks);
    checks++
   }
   offset+=6400;frame++
  }
  tail=data.subarray(offset)
 });
 assert.equal(bytes,600*48000*2*2);assert.equal(frame,18000);assert.equal(checks,2400);
 assert.equal(tail.length,0)
});
