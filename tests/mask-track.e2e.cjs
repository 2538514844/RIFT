const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {write,name,w,h,transform}=require('./tracking-card.cjs');
const {compare,shot}=require('./offline-check.cjs');
const tr=require('../ui/src/mask-track.js');
async function select(ui){
 const {add,click,el,jump,page}=ui;
 write();await add(name);await click('[data-asset="8"] .asset-info');await click('#startAsset');await jump(18);
 await click('#maskBox');await page.waitForFunction(()=>$('penHint').textContent.includes('图割'));
 const b=await el('#penCanvas').boundingBox();
 const pt=(x,y)=>[b.x+b.width*x,b.y+b.height*y];
 await page.mouse.move(...pt(.34,.04));await page.mouse.down();await page.mouse.move(...pt(.66,.97),{steps:8});
 await page.mouse.up();await click('#penApply')
}
test('离线真实 60 fps 双向蒙版跟踪、取消、手工修正、裁剪倒放定格、重开与无损导出',async t=>{
 const ui=await editor(t,1480,940);
 const {page,el,evaluate,click,save,load,key,jump}=ui;
 await select(ui);
 const old=await evaluate(()=>doc);
 await click('#maskTrack');await click('#trackCancel');assert.deepEqual(await evaluate(()=>doc),old);
 await click('#maskTrack');await page.waitForFunction(()=>!$('trackApply').disabled||$('trackHint').textContent.includes('未修改'),null,{timeout:30000});
 const report=await el('#trackHint').innerText();t.diagnostic(report);
 assert.ok(report.includes('36 / 36'),report);
 await shot(ui,'#dialog','a3-track');await click('#trackApply');
 const motion=await evaluate(()=>doc.clips[0].mask.track);
 assert.equal(motion.samples.length,36);
 assert.deepEqual(motion.samples.map(a=>a[0]),Array.from({length:36},(_,i)=>i*2));
 const errors=motion.samples.map(([n,x,y,s,r])=>{
  const p=transform(n);return [Math.hypot(x*w-p.x,y*h-p.y),Math.abs(s-p.scale),Math.abs(r-p.rot)]
 });
 const maxima=errors[0].map((_,i)=>Math.max(...errors.map(e=>e[i])));
 t.diagnostic('解码后中心、尺度、角度最大误差 '+maxima.map(x=>x.toFixed(4)).join(' / '));
 assert.ok(maxima[0]<2&&maxima[1]<.04&&maxima[2]<1.7);
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),old);await key('Control+Shift+z');
 assert.deepEqual(await evaluate(()=>doc.clips[0].mask.track),motion);
 const probes=await evaluate(()=>{
  const c=doc.clips[0],a=pool[8],ref={lane:'v',id:c.id};
  const get=(project,p,f)=>{
   const m=MaskModel.sample(p.source.mask,f-p.start);
   const b=maskBox(project,f,pool,p,m);
   return [b.x,b.y,b.w,b.rot]
  };
  const reverse=EditModel.remap(doc,ref,pool,{v:1,spans:[TimeMap.segment(0,c.d,c.d,0)]});
  const crop=EditModel.trim(doc,ref,7,-4,pool);
  const freeze=EditModel.freeze(doc,ref,13,pool,LaneUI.layout(),mainBox(doc,13,pool),9);
  return [get(doc,EditModel.item(doc,ref),7),get(crop.doc,crop.item,0),
    get(reverse.doc,reverse.item,3),TimeMap.frame(reverse.item.source,3,a),get(freeze.doc,freeze.item,13),
    get(freeze.doc,freeze.item,20),get(doc,EditModel.item(doc,ref),13)]
 });
 assert.deepEqual(probes[0],probes[1]);assert.equal(probes[3],65);
 assert.ok(Math.abs(tr.at(motion,65)[1]*1920-probes[2][0])<.001);
 assert.deepEqual(probes[4],probes[5]);assert.deepEqual(probes[5],probes[6]);
 await click('#shapeKey');await jump(24);
 await el('#maskValue-x').fill('2');await key('Enter');
 assert.deepEqual(await evaluate(()=>[doc.clips[0].mask.frames.length,doc.clips[0].mask.track]),[2,motion]);
 await click('#clearTrack');assert.equal(await evaluate(()=>doc.clips[0].mask.track),undefined);
 await key('Control+z');
 await click('#leaveMask');await jump(8);
 const saved=await save(),expected=await evaluate(()=>doc);await page.reload();await load(saved);
 assert.deepEqual(await evaluate(()=>doc),expected);
 await compare(ui,8);await compare(ui,31);
 await click('#editMask');await click('[data-lock="v"]');
 assert.ok(await el('#maskTrack').isDisabled())
});
test('在文字面板直接一键提取、跟踪与撤销，拖动复用源帧且不会污染全尺寸输出',async t=>{
 const ui=await editor(t,1490,940);
 const {add,click,el,jump,evaluate,page,key}=ui;
 write();await add(name);await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await click('[data-tab="text"]');await el('#caption').fill('RIFT');await click('#setTitle');
 await click('[data-part="t"]');await jump(18);await click('#quickOrbit');
 await click('#orbitAuto');await page.waitForFunction(()=>!$('penApply').disabled,null,{timeout:35000});
 await click('#penApply');const lane=await el('#type-subject').inputValue();
 assert.ok(lane);assert.match(await el('#orbitHint').innerText(),/自动跟踪主体/);
 const before=await evaluate(()=>doc);
 await click('#orbitTrack');await click('#trackCancel');assert.deepEqual(await evaluate(()=>doc),before);
 await click('#orbitTrack');
 await page.waitForFunction(()=>!$('trackApply').disabled||$('trackHint').textContent.includes('未修改'),null,{timeout:30000});
 assert.match(await el('#trackHint').innerText(),/36 \/ 36/);await click('#trackApply');
 assert.equal(await el('#type-subject').inputValue(),lane);
 assert.match(await el('#orbitHint').innerText(),/已按源帧跟踪/);
 assert.ok(await el('#orbitTrack').isHidden());
 const result=await evaluate(async lane=>{
  const o=doc.clips[0].typography;
  const dx=TypeRender.centre(o,doc,35,pool).x-TypeRender.centre(o,doc,0,pool).x;
  const request=async(n,draft)=>{
   let images;
   previewFrames.request(videoSources(doc,n,pool),q=>{images=q},false,draft);
   await previewFrames.ready();return images
  };
  const a=await request(18,true),b=await request(18,true),c=await request(4,true);
  const released=await request(18,false),again=await request(18,true);
  return {dx,flags:[a.main===a[lane],a.main===b.main,a.main!==c.main,
    a.main!==released.main,a.main!==again.main,released.main.width===pool[8].width]}
 },lane);
 assert.ok(result.dx>480);assert.deepEqual(result.flags,[true,true,true,true,true,true]);
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),before);
 await key('Control+Shift+z');await compare(ui,24);
 await jump(0);
 const playback=await evaluate(async()=>{
  const prior=drawFrame,frames=[];
  let end;
  const done=new Promise(resolve=>end=resolve);
  const timer=setTimeout(()=>{stop();end()},6500);
  try{
   drawFrame=(...args)=>{
    prior(...args);
    if(!playing)return;
    frames.push([args[2],args[7],gestureSurfaces.get(g)?.width]);
    if(frames.length===3)queueMicrotask(()=>{
     const tag=$('leftTag');
     const quality=!tag.hidden&&tag.textContent;
     stop();end(quality)
    })
   };
   play();
   const quality=await done;
   await previewFrames.ready();
   return {quality,frames,still:[f,+canvas.dataset.frame,$('leftTag').hidden,renderSurfaces.get(g).width]}
  }finally{clearTimeout(timer);drawFrame=prior}
 });
 assert.match(playback.quality,/360p/);
 assert.ok(playback.frames.length>=3&&playback.frames.every((a,i)=>a[1]&&a[2]===640&&(!i||a[0]>playback.frames[i-1][0])));
 const paused=playback.still[0];
 assert.deepEqual(playback.still,[paused,paused,true,3840]);
 const {rgb,lossless}=require('./offline-check.cjs'),{run}=require('./fixtures.cjs');
 const canvas=await evaluate(()=>document.getElementById('canvas').toDataURL());
 const png=run(['-i','pipe:0',...rgb],Buffer.from(canvas.split(',')[1],'base64'));
 const movie=await lossless(ui,paused,paused,false);
 assert.ok(run(['-xerror','-i',movie,'-an',...rgb]).equals(png));
 await el('#stageZoom').selectOption('native');
 const native=await evaluate(()=>{
  playing=true;
  try{return playbackPreview(doc,f)}finally{playing=false}
 });
 assert.equal(native,false)
});
