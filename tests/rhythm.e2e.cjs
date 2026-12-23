const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {preview,lossless,rgb}=require('./offline-check.cjs');
const {run,file}=require('./fixtures.cjs');

const modeButton='[data-mode="rhythm"]';
const hit=(kind,at)=>'[data-tap="'+kind+'-'+at+'"]';
const hits=ui=>ui.evaluate(()=>Rhythm.list(doc));
const video=async ui=>{
 await ui.add('clock.mov');
 await ui.click('[data-asset="8"] .asset-info');await ui.click('#startAsset')
};
async function number(ui,id,value){
 await ui.el('#'+id).fill(String(value));await ui.key('Enter')
}
async function dragPoint(ui,sel,dx,dy){
 const rect=await ui.el(sel).boundingBox(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
 await ui.page.mouse.move(x,y);await ui.page.mouse.down();
 await ui.page.mouse.move(x+dx,y+dy,{steps:5})
}

test('音乐剪辑 · 原声随三档预览变速，播放中连续打点、长按、切换、退出及循环',async t=>{
 const ui=await editor(t),{page,evaluate,key,click,jump}=ui;
 await video(ui);
 const before=await evaluate(()=>doc);
 await evaluate(()=>{
  const start=AudioBufferSourceNode.prototype.start;
  window.audioLog=[];
  AudioBufferSourceNode.prototype.start=function(...args){
   audioLog.push([this.playbackRate.value,this.buffer.numberOfChannels]);
   return start.apply(this,args)
  }
 });
 await click(modeButton);await key('Enter');
 for(const speed of [1,.5,.1]){
  if(speed!==1)await click('[data-rate="'+speed+'"]');
  await page.waitForFunction(rate=>playing&&clockRate===rate&&Music.elapsed()>.1,speed);
  const a=await evaluate(()=>[base,Music.elapsed(),f]);
  await page.waitForFunction(start=>Music.elapsed()>=start+1.25,a[1]);
  const b=await evaluate(()=>[base,Music.elapsed(),f,audioLog.at(-1),canvas.dataset.frame]);
  // Web Audio exposes AudioParam.value as a 32-bit float.
  assert.equal(a[0],b[0]);assert.deepEqual(b[3],[Math.fround(speed),2]);
  const delta=b[2]-a[2],expected=(b[1]-a[1])*30*speed;
  assert.ok(Math.abs(delta-expected)<3,'倍速 '+speed+'，实测 '+delta+' 帧，时钟 '+expected);
  assert.ok(Math.abs(+b[4]-b[2])<4);
  t.diagnostic(speed+'×，'+(b[1]-a[1]).toFixed(3)+' 秒内前进 '+delta+' 帧');
  assert.deepEqual(await evaluate(()=>doc),before)
 }
 const first=await evaluate(()=>f);
 await page.keyboard.down('Space');await page.waitForFunction(v=>f>v,first);
 await page.keyboard.down('Space');await page.keyboard.up('Space');
 await key('j');
 const taps=await hits(ui);
 assert.deepEqual(taps.map(h=>h.kind),['shake','black']);
 assert.ok(Math.abs(taps[0].at-first)<=1);assert.ok(taps[1].at>=taps[0].at);
 assert.ok(await evaluate(()=>playing));
 await click('[data-mode="edit"]');assert.equal(await evaluate(()=>clockRate),1);
 await key('Space');assert.ok(!await evaluate(()=>playing));
 assert.deepEqual(await hits(ui),taps);
 await click(modeButton);await jump(358);await click('#loop');await click('[data-rate="0.5"]');
 await key('Enter');await page.waitForFunction(()=>playing&&f<30&&f>0);
 assert.deepEqual(await evaluate(()=>[clockRate,audioLog.at(-1)]),[.5,[.5,2]]);
 await key('Enter');await click('#loop');
 assert.deepEqual(await evaluate(()=>doc.clips),before.clips);
 assert.deepEqual(await evaluate(()=>doc.marks),before.marks)
});

test('音乐剪辑 · 改键和恢复、输入和弹窗隔离、同帧、隐藏、锁与单步历史',async t=>{
 const ui=await editor(t),{page,el,evaluate,key,click}=ui;
 const old=await evaluate(()=>doc);
 await click(modeButton);await click('#rhythmBindings');
 await key('Space');assert.deepEqual(await hits(ui),[]);
 await click('[data-bind-hit="shake"]');await key('j');
 assert.ok(await el('#dialog').isVisible());assert.match(await el('#toast').innerText(),/占用/);
 await key('s');assert.ok(await el('#dialog').isVisible());await key('q');
 assert.equal(await el('#shakeKey').innerText(),'Q');
 await click('#rhythmBindings');await click('[data-bind-hit="black"]');await key('Space');
 await page.reload();await click(modeButton);
 assert.equal(await el('#blackKey').innerText(),'空格');
 await el('#jumpFrame').focus();await key('q');await key('Space');await key('Escape');
 assert.equal(await evaluate(()=>playing),false);
 await key('Shift+q');await key('Alt+q');
 assert.deepEqual(await hits(ui),[]);
 await key('q');await key('q');await key('Space');
 assert.deepEqual((await hits(ui)).map(h=>[h.kind,h.at]),[['shake',270],['black',270]]);
 assert.equal(await evaluate(()=>playing),false);
 await key('Control+z');assert.equal((await hits(ui)).length,1);
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),old);
 await key('Control+Shift+z');await key('Control+Shift+z');
 await click('[data-lock="rhythm"]');const locked=await evaluate(()=>doc);
 await key('ArrowRight');await key('q');await key('Delete');assert.deepEqual(await evaluate(()=>doc),locked);
 assert.ok(await el('#rhythmValue').isDisabled());assert.ok(await el('#rhythmAt').isDisabled());
 await click('[data-lock="rhythm"]');await click('[data-hide="rhythm"]');
 await key('q');assert.equal((await hits(ui)).length,2);
 assert.equal(await evaluate(()=>Rhythm.sample(doc,275)),undefined);
 await click('[data-hide="rhythm"]');
 await click('#rhythmBindings');await click('#rhythmResetKeys');
 assert.equal(await el('#shakeKey').innerText(),'空格');assert.equal(await el('#blackKey').innerText(),'J');
 await key('Space');assert.equal((await hits(ui)).length,3);
 await key('Delete');assert.equal((await hits(ui)).length,2);
 await key('Escape');assert.equal(await evaluate(()=>mode),'edit');
 await key('j');assert.equal((await hits(ui)).length,2);
 await key('Space');assert.equal(await evaluate(()=>playing),true);await key('Space')
});

test('音乐剪辑 · 左侧预设、曲线和手柄、取消、调时长、重用、时间轴移动和工程重开',async t=>{
 const ui=await editor(t,1280,790),{page,el,click,evaluate,jump,key,save,load,drag}=ui;
 await click('[data-tab="fx"]');await click('.rhythm-card.black');
 const before=await hits(ui);assert.equal(before[0].kind,'black');
 const peak='#rhythmPlot [data-p="1"]';
 for(const action of ['Escape','blur','pointercancel','lostpointercapture']){
  await dragPoint(ui,peak,20,20);
  assert.ok(await evaluate(()=>RhythmUI.dragging));
  assert.deepEqual(await hits(ui),before);assert.ok(+await el('#rhythmValue').inputValue()<100);
  if(action==='Escape')await key(action);
  else if(action==='blur')await evaluate(()=>window.dispatchEvent(new Event('blur')));
  else await el('#rhythmPlot').dispatchEvent(action,{pointerId:1});
  await page.mouse.up();
  assert.equal(await evaluate(()=>f),270);
  assert.deepEqual(await hits(ui),before);assert.equal(await evaluate(()=>RhythmUI.dragging),false)
 }
 await dragPoint(ui,peak,20,20);await page.mouse.up();
 const moved=await hits(ui);
 assert.ok(moved[0].points[1][0]>5&&moved[0].points[1][1]<100);
 await key('Control+z');assert.deepEqual(await hits(ui),before);
 await key('Control+Shift+z');assert.deepEqual(await hits(ui),moved);
 await el('#rhythmMode').selectOption('out');
 await click('#rhythmLink');assert.equal(await el('#rhythmLink').getAttribute('aria-pressed'),'true');
 await dragPoint(ui,'#rhythmPlot [data-h="out"][data-index="1"]',18,12);await page.mouse.up();
 assert.equal((await hits(ui))[0].points[1][2].mode,'bezier');
 assert.equal((await hits(ui))[0].points[0][2].mode,'bezier');
 const last=await hits(ui);
 await el('#rhythmValue').fill('13');await key('Escape');
 assert.deepEqual(await hits(ui),last);assert.equal(await evaluate(()=>mode),'rhythm');
 await number(ui,'rhythmValue',74);await number(ui,'rhythmDuration',26);
 const tuned=(await hits(ui))[0].points;
 assert.equal(tuned[1][1],74);assert.equal(tuned.at(-1)[0],26);
 await jump(272);await key('k');assert.equal((await hits(ui))[0].points.length,4);
 await key('k');assert.deepEqual((await hits(ui))[0].points,tuned);
 await click('#rhythmSave');
 await jump(333);await key('j');
 assert.deepEqual((await hits(ui))[1].points,tuned);
 await number(ui,'rhythmAt',343);assert.equal(await evaluate(()=>f),343);
 await drag(hit('black',343),-10,{keys:['Alt'],cancel:true});
 assert.equal((await hits(ui))[1].at,343);
 await drag(hit('black',343),-10,{keys:['Alt']});
 assert.equal((await hits(ui))[1].at,333);
 await click('#rhythmPrev');assert.equal(await evaluate(()=>f),270);
 await click('#rhythmPlay');await page.waitForFunction(()=>playing);
 await page.waitForFunction(()=>!playing);assert.equal(await evaluate(()=>f),270);
 await jump(300);await click('[data-hit="shake"]');await number(ui,'rhythmHz',12);
 assert.equal((await hits(ui))[1].frequency,12);
 const state=await evaluate(()=>doc),path=await save();
 await page.reload();await load(path);
 assert.deepEqual(await evaluate(()=>doc),state);
 await click(hit('black',333));assert.equal(await evaluate(()=>mode),'rhythm');
 assert.equal(+await el('#rhythmAt').inputValue(),333);
 await jump(344);await key('j');assert.deepEqual((await hits(ui)).at(-1).points,tuned);
 await click('#rhythmBindings');await click('[data-reset-hit="black"]');
 await jump(360);await key('j');assert.equal((await hits(ui)).at(-1).points[1][1],100);
 assert.deepEqual((await hits(ui))[0].points,tuned);
 for(const width of [1440,1040,881,375]){
  await page.setViewportSize({width,height:800});
  assert.ok(await evaluate(()=>['.top','.stage','#rhythmBar','#rhythmPanel'].every(s=>{
   const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1
  })))
 }
 await click('[data-dock="right"]');
 assert.ok(await el('#rhythmPlot [data-p="1"]').isVisible());
 await click('[data-dock="rhythm"]');assert.ok(await el('#rhythmBar').isVisible());
 await click('#mob [data-dock="main"]');assert.equal(await evaluate(()=>mode),'edit');
 await click('[data-dock="rhythm"]');assert.equal(await evaluate(()=>mode),'rhythm')
});

test('音乐剪辑 · 延迟事件按真实时间打点，跨切点和混合历史不改原曲线',async t=>{
 const ui=await editor(t),{evaluate,key,jump,click,el}=ui;
 const original=await evaluate(()=>doc);
 await click(modeButton);await jump(85);
 const samples=await evaluate(()=>{
  const saved=Music.elapsed;
  try{
   Music.elapsed=()=>.75;playing=true;clockStarted=true;base=f;seqEnd=span(doc);
   return [1,.5,.1].map(rate=>{
    clockRate=rate;
    return tapFrame({timeStamp:performance.now()-180})
   })
  }finally{Music.elapsed=saved;clockRate=1;stop()}
 });
 assert.deepEqual(samples,[102,93,86]);
 await key('j');await jump(90);await key('Space');await key('d');
 const marked=await evaluate(()=>doc);
 assert.equal(marked.rhythm.hits.length,2);
 await jump(92);await key('j');
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),marked);
 await key('Control+z');await key('Control+z');await key('Control+z');
 assert.deepEqual(await evaluate(()=>doc),original);
 for(let i=0;i<4;i++)await key('Control+Shift+z');
 assert.deepEqual(await evaluate(()=>doc.clips),original.clips);
 assert.equal((await hits(ui)).length,3);
 await jump(717);await key('j');assert.equal(+await el('#rhythmDuration').inputValue(),2);
 await jump(719);await key('j');assert.equal((await hits(ui)).length,4);
 await click('#cutDelete');assert.equal((await hits(ui)).length,3);
 assert.deepEqual(await evaluate(()=>doc.clips),original.clips);
 await click('[data-mode="edit"]');await click(hit('shake',90));
 assert.equal(await evaluate(()=>mode),'rhythm');
 assert.equal(await evaluate(()=>f),90)
});

test('音乐剪辑 · 回到前面补拍时仍能分别点中重叠效果的起点',async t=>{
 const ui=await editor(t,1366,800),{page,click,el,jump,key}=ui;
 await click(modeButton);await click('#zoomLabel');
 for(const at of [294,289,286]){
  await jump(at);await key('j')
 }
 for(const at of [294,286,289]){
  const box=await el(hit('black',at)).boundingBox();
  await page.mouse.click(box.x+2,box.y+box.height/2);
  assert.equal(+await el('#rhythmAt').inputValue(),at)
 }
 assert.deepEqual((await hits(ui)).map(h=>h.at),[286,289,294])
});

test('音乐剪辑 · 原片、整幅合成、慢放后保存、原速无损成片及原声一致',async t=>{
 const ui=await editor(t),{evaluate,click,jump,el,key,save,load}=ui;
 await video(ui);
 await click('[data-tab="text"]');await el('#caption').fill('RIFT');await click('#setTitle');
 const original=await preview(ui,30),end=await preview(ui,46);
 await click(modeButton);await click('[data-rate="0.1"]');
 await jump(30);await key('Space');
 const shaken=await preview(ui,30);
 assert.notDeepEqual(shaken.subarray(0,20000),original.subarray(0,20000));
 await jump(33);await key('j');
 const path=await save(),state=await evaluate(()=>doc);
 await load(path);assert.deepEqual(await evaluate(()=>doc),state);
 await click(modeButton);await click('[data-rate="0.1"]');
 const black=await preview(ui,38);
 assert.ok(black.every(v=>v===0),'画面与标题必须同时消失');
 assert.equal(Buffer.compare(await preview(ui,46),end),0);
 await click('#original');assert.ok((await preview(ui,38)).some(v=>v>100));
 await click('#original');
 const mid=await preview(ui,36),out=await lossless(ui,30,46);
 const videoBytes=run(['-xerror','-i',out,'-an',...rgb]);
 assert.equal(videoBytes.length,17*original.length);
 for(const [i,expected] of [[0,shaken],[6,mid],[8,black],[16,end]]){
  assert.equal(Buffer.compare(videoBytes.subarray(i*original.length,(i+1)*original.length),expected),0,'第 '+(30+i)+' 帧')
 }
 const audio=src=>run(['-xerror','-i',src,'-vn','-f','s16le','pipe:1']);
 const pcm=audio(out),input=audio(file('clock.mov')).subarray(30*1600*4,47*1600*4);
 assert.equal(pcm.length,17*1600*4);
 for(let i=0;i<pcm.length;i+=2)assert.ok(Math.abs(pcm.readInt16LE(i)-input.readInt16LE(i))<=1)
});
