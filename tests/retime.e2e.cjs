const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {file,run,card,frameNumber}=require('./fixtures.cjs');
const {lossless,shot,rgb,preview}=require('./offline-check.cjs');
const fs=require('node:fs');
const number=async(ui,n)=>frameNumber(await preview(ui,n),1920,1080);
function source(){
 const pcm=Buffer.alloc(90*1600*4);
 for(let i=0;i<90*1600;i++){
  pcm.writeInt16LE((i%15000)-7500,i*4);
  pcm.writeInt16LE(Math.round(18000*Math.sin(i/100)),i*4+2)
 }
 run(['-f','s16le','-ar','48000','-ac','2','-i','pipe:0',file('linear.wav')],pcm);
 run(['-f','rawvideo','-s','384x216','-r','60','-pix_fmt','rgb24','-i','pipe:0','-i',file('linear.wav'),
  '-c:v','libx264','-g','30','-bf','3','-crf','15','-preset','veryfast','-pix_fmt','yuv420p','-c:a','pcm_s16le',file('sixty.mov')],
  Buffer.concat(Array.from({length:180},(_,i)=>card(i))));
 return pcm
}
test('60 fps 素材逐帧验证局部半速、倒放、映射、定格、音乐与无损导出',async t=>{
 const pcm=source(),ui=await editor(t,1440,900);
 const {page,el,evaluate,click,add,jump,save,load,key}=ui;
 await add('sixty.mov','tune.wav');
 await click('[data-asset="8"] .asset-info');assert.match(await el('#dialog').innerText(),/60 fps/);
 await click('#startAsset');
 assert.deepEqual(await evaluate(()=>[pool[8].nativeFrames,pool[8].frames,doc.fps,span(doc)]),[180,90,30,90]);
 for(const n of [0,1,89,13,14])assert.equal(await number(ui,n),n*2);
 await click('#remapTime');
 const set=async(id,value)=>el('#'+id).fill(String(value));
 await set('timeStart',10);await set('timeEnd',26);
 await click('#speedSet');
 for(const n of [9,10,11,15,25,26])assert.equal(await number(ui,n),n<10||n>=26?n*2:20+n-10);
 await click('#remapTime');await set('timeStart',26);await set('timeEnd',35);
 await click('#timeReverse');
 for(const n of [26,27,34,35])assert.equal(await number(ui,n),n>=35?n*2:69-(n-26)*2);
 await click('#remapTime');await set('timeStart',40);await set('timeEnd',70);
 await el('#timeEase').selectOption('smooth');
 await shot(ui,'#dialog','s2-map');await click('#timeApply');
 assert.equal(await number(ui,46),86);
 await click('#remapTime');await el('#timeEase').selectOption('bezier');
 const h=await el('#speedGraph circle').boundingBox();
 await page.mouse.move(h.x+h.width/2,h.y+h.height/2);await page.mouse.down();
 await page.mouse.move(h.x+38,h.y-26,{steps:5});await page.mouse.up();
 await click('#timeApply');
 assert.ok(await evaluate(()=>doc.clips[0].time.spans.some(([p])=>p[2]?.mode==='bezier'&&p[2].out[1]>0)));
 await click('#undo');assert.equal(await number(ui,46),86);
 await page.waitForFunction(()=>all('.strip img').every(i=>i.complete&&i.dataset.frame));
 assert.ok(await evaluate(()=>all('.strip img').every((i,n,list)=>+i.dataset.frame===TimeMap.frame(doc.clips[0],Math.floor(n*90/list.length),pool[8]))));
 await evaluate(()=>{$('gain').value=100;doc.master=100});
 const mov=await lossless(ui,10,34);
 const decoded=run(['-xerror','-i',mov,'-an','-vf','scale=384:216',...rgb]);
 assert.equal(decoded.length,25*384*216*3);
 for(let i=0;i<25;i++)assert.equal(frameNumber(decoded,384,216,i*384*216*3),i<16?20+i:69-(i-16)*2);
 const samples=run(['-i',mov,'-vn','-f','s16le','pipe:1']);
 assert.equal(samples.length,25*1600*4);
 for(let n=0;n<25*1600;n+=53){
  const pos=n<16*1600?16000+n/2:35*1600-1-(n-16*1600);
  for(const ch of [0,2]){
   const at=i=>pcm.readInt16LE(i*4+ch);
   const v=(at(Math.floor(pos))+at(Math.ceil(pos)))/2;
   assert.ok(Math.abs(samples.readInt16LE(n*4+ch)-v)<=1,'PCM '+n)
  }
 }
 await jump(0);await click('[data-asset="9"] .asset-info');await click('#audioOne');
 await jump(11);await key('d');
 const before=await evaluate(()=>doc);
 await click('#freezeFrame');
 assert.deepEqual(await evaluate(()=>[span(doc),doc.parts.at(-1).time.freeze,doc.parts.at(-1).gain]),[90,10.5,0]);
 await set('freezeDuration',12);await click('#resizeFreeze');
 assert.equal(await evaluate(()=>doc.parts.at(-1).d),12);
 const after=await evaluate(()=>doc);
 assert.deepEqual(after.marks,before.marks);assert.deepEqual(after.parts[0],before.parts[0]);
 await click('#maskRect');assert.equal(await evaluate(()=>doc.parts.at(-1).mask.kind),'rect');await click('#undo');
 assert.equal(await number(ui,22),21);assert.equal(await number(ui,23),33);
 const project=await save(),expected=await evaluate(()=>doc);
 await page.reload();await load(project);assert.deepEqual(await evaluate(()=>doc),expected);
 assert.equal(await number(ui,18),21);
 const still=await lossless(ui,17,19,false);
 const decodedStill=run(['-i',still,'-an','-vf','scale=384:216',...rgb]);
 for(let i=0;i<3;i++)assert.equal(frameNumber(decodedStill,384,216,i*384*216*3),21);
 assert.ok(fs.statSync(project).size>50000)
});
