const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
test('音频 · 双声道混合、播放打点、分离、两轨修剪、取消吸附、保存和锁',async t=>{
 const {page,el,evaluate,click,add,save,load,drag,jump,key}=await editor(t);
 const state=()=>evaluate(()=>doc);
 await add('clock.mov','tune.wav','song.mp3','clock.mp4','clock.webm');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 assert.ok(await el('.vid .wave').isVisible());
 const pulses=await evaluate(()=>[8,11,12].map(i=>{
  const {pcm}=pool[i].audio;
  return [15,150,285].map(f=>pcm[0].findIndex((v,j)=>j>f*1600-800&&Math.abs(v)>.05)-f*1600)
 }));
 for(const series of pulses)for(const d of series)assert.ok(Math.abs(d)<400);
 await evaluate(()=>{
  const connect=GainNode.prototype.connect;
  GainNode.prototype.connect=function(dest){
   window.meter=this.context.createAnalyser();
   window.meter.fftSize=1024;
   connect.call(this,window.meter);return connect.call(this,dest)
  };
  window.signalNow=()=>{
   const data=new Float32Array(meter.fftSize);
   meter.getFloatTimeDomainData(data);
   return data.some(v=>Math.abs(v)>.01)
  }
 });
 await click('#play');await page.waitForFunction(()=>f>=4);await key('d');
 assert.equal(await evaluate(()=>playing),true);
 await page.waitForFunction(()=>signalNow()&&f>=14);
 await click('#play');
 assert.equal((await state()).marks.length,1);
 await jump(285);await key('d');assert.equal((await state()).marks[1].start,285);
 await click('#tempo');await el('#bpmValue').fill('120');await click('#setTempo');
 await drag('.marker[data-id="1"]',14);assert.equal((await state()).marks[1].start,300);
 await drag('.marker[data-id="1"]',-14,{keys:['Alt']});assert.equal((await state()).marks[1].start,286);
 await key('n');await drag('.marker[data-id="1"]',-1,{keys:['Shift']});
 assert.equal((await state()).marks[1].start,285);
 await jump(0);await click('#extractAudio');
 const separated=await state();
 assert.equal(separated.clips[0].gain,0);
 assert.equal(separated.parts[0].bind,1);
 await drag('[data-part="a1"]',-10);
 assert.equal((await state()).parts[0].start,-10);
 assert.equal((await state()).parts[0].d,360);
 await click('#undo');assert.deepEqual(await state(),separated);
 await drag('[data-part="a1"] .grip.in',15);
 await drag('[data-part="a1"] .grip.out',-15);
 await drag('[data-part="a1"]',-10);
 const moved=(await state()).parts[0];
 assert.equal(moved.sourceIn,15);assert.equal(moved.start,5);assert.equal(moved.d,330);
 await click('[data-part="a1"]');
 await click('#switchLane');assert.equal((await state()).parts[0].lane,'a2');
 await click('#switchLane');assert.equal((await state()).parts[0].lane,'a1');
 await el('#clipGain').fill('45');
 assert.equal((await state()).parts[0].gain,45);
 await click('[data-lock="a1"]');const locked=await state();
 await drag('[data-part="a1"]',10);
 assert.deepEqual(await state(),locked);await click('[data-lock="a1"]');
 await jump(45);await click('[data-asset="9"] .asset-info');await click('#audioTwo');
 assert.equal((await state()).parts[1].lane,'a2');
 await click('[data-part="a2"]');await key('s');
 assert.equal((await state()).parts.length,3);
 await el('#gain').fill('77');assert.equal((await state()).master,77);
 const expected=await state();
 const path=await save();
 await page.reload();await load(path);
 assert.deepEqual(await state(),expected);
 assert.equal(await el('#gain').inputValue(),'77');
 await click('[data-hide="a1"]');await click('[data-hide="a2"]');
 await click('#export');assert.ok(await el('#movieAudio').isDisabled());await click('#close');
 await click('[data-hide="a2"]');await click('#export');assert.ok(await el('#movieAudio').isEnabled())
});
