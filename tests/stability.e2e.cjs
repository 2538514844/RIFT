const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {resolve}=require('node:path');
const {file,run,frameNumber,width,height}=require('./fixtures.cjs');

test('外部拖入素材保留时间轴，输入框中保存打包工程，误拖工程不替换当前编辑',async t=>{
 const {page,el,evaluate,click,ready,save,load}=await editor(t);
 const drop=files=>el('.vid').drop({files});
 await drop([file('clock.mp4'),file('still.png')]);await ready();
 assert.deepEqual(await evaluate(()=>[pool.length,doc.clips.length,doc.clips[0].asset]),[10,8,6]);
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await el('#jumpFrame').fill('124');
 const path=await save();
 assert.equal(await evaluate(()=>f),124);
 await drop(resolve(__dirname,'../examples/demo.rift.json'));
 assert.match(await el('#toast').innerText(),/打开工程文件/);
 assert.equal(await evaluate(()=>doc.clips.length),1);
 await click('#projectMenu');await el('#dialog').drop({files:file('tune.wav')});
 assert.ok(await el('#openJson').isVisible());
 assert.equal(await evaluate(()=>pool.length),10);
 await page.reload();await load(path);
 assert.deepEqual(await evaluate(()=>[f,doc.clips.length,pool.length,pool[8].kind]),[124,1,10,'video'])
});

test('横竖素材拼接 · 4K 与竖屏预览和导出从原尺寸取帧，单独测试可选缩略读取器',async t=>{
 const {page,el,evaluate,click,add,jump}=await editor(t);
 const clips=[['wide.mp4',3840,2160],['tall.mp4',1080,1920]];
 for(const [name,w,h] of clips){
  run(['-i',file('clock.mp4'),'-an','-frames:v','12','-vf','scale='+w+':'+h+',setsar=1',
   '-c:v','libx264','-preset','ultrafast','-crf','15',file(name)])
 }
 await add('wide.mp4','tall.mp4');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await click('[data-asset="9"] .asset-info');await click('#appendAsset');
 await jump(23);
 const full=await evaluate(async()=>{
  const results=[];
  for(const n of [11,23]){
   const sources=videoSources(doc,n,pool);
   previewFrames.request(sources,frames=>results.push([frames.main.width,frames.main.height]),false);
   await previewFrames.ready()
  }
  return results
 });
 assert.deepEqual(full,[[3840,2160],[1080,1920]]);
 const sizes=await evaluate(async()=>{
  const sizes=[];
  for(const preview of [true,false]){
   const reader=createFrameReader(preview);
   try{
    for(const n of [11,23]){
     const {main}=await reader.read(videoSources(doc,n,pool));
     sizes.push([main.width,main.height])
    }
   }finally{await reader.close()}
  }
  return sizes
 });
 assert.deepEqual(sizes,[[1280,720],[405,720],[3840,2160],[1080,1920]]);
 await click('#export');
 await el('#movieSize').selectOption('1080');
 const [download]=await Promise.all([page.waitForEvent('download',{timeout:30000}),click('#makeMovie')]);
 const video=run(['-xerror','-i',await download.path(),'-an','-vsync','0','-vf','scale=384:216','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
 const stride=width*height*3;
 assert.equal(video.length,24*stride);
 for(let i=0;i<12;i++){
  assert.equal(frameNumber(video,width,height,i*stride),i);
  const offset=(i+12)*stride;
  assert.ok(video[offset+(60*width+32)*3+2]<30,'竖片侧边应留空');
  assert.ok(video[offset+(60*width+140)*3+2]>125,'竖片内容被裁切');
  let number=0;
  for(let bit=0;bit<10;bit++){
   const x=Math.round(131.25+(26+36*bit)*121.5/384);
   if(video[offset+(18*width+x)*3]>130)number|=1<<bit
  }
  assert.equal(number,i)
 }
});

test('极限长度工程 · 120 个片段、10 分钟、快速定位、延迟导出和反复重开',async t=>{
 const {page,el,evaluate,click,add,save,load,jump,key}=await editor(t);
 const remote=[];
 page.on('request',req=>{if(/^https?:/.test(req.url()))remote.push(req.url())});
 await add('clock.mov','clock.mp4','tune.wav','mask.png');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 const result=await evaluate(async()=>{
  doc.clips=Array.from({length:120},(_,i)=>({...doc.clips[0],id:1+i,d:150,sourceIn:i%2?100:10,asset:8+i%2}));
  doc.parts=doc.clips.map((c,i)=>({lane:'a1',bind:c.id,id:i+1001,start:0,sourceIn:0,d:c.d,asset:10,gain:10}));
  doc.marks=Array.from({length:600},(_,i)=>({uid:i+1,start:i*30,bind:null}));
  const begin=performance.now();
  render();await previewFrames.ready();
  const firstPaint=performance.now()-begin;
  const start=performance.now();
  for(let i=0;i<200;i++)go((i*73)%18000);
  go(17999);await previewFrames.ready();
  return {firstPaint,seekTime:performance.now()-start,frame:+canvas.dataset.frame,size:thumbnails.size,
   total:span(doc),clips:all('.vid').length,marks:all('.marker').length}
 });
 t.diagnostic('offline timing ms '+JSON.stringify(result));
 assert.equal(result.frame,17999);assert.equal(result.total,18000);
 assert.equal(result.clips,120);assert.equal(result.marks,600);
 assert.ok(result.size<=240);
 await click('#split');assert.equal(await evaluate(()=>doc.clips.length),120);
 const path=await save();
 await page.reload();await load(path);
 assert.equal(await evaluate(()=>f),17999);
 await evaluate(()=>changeZoom(60));await jump(17925);
 assert.ok(await evaluate(()=>Math.abs($('ph').offsetLeft-$('viewport').scrollLeft)<$('viewport').clientWidth));
 await click('#fit');await click('#export');
 await el('#movieRange').selectOption('custom');await el('#movieFrom').fill('17988');await el('#movieThrough').fill('17999');
 await el('#movieSize').selectOption('720');
 const [download]=await Promise.all([page.waitForEvent('download',{timeout:30000}),click('#makeMovie')]);
 const video=run(['-xerror','-i',await download.path(),'-an','-vf','scale=384:216','-f','rawvideo','-pix_fmt','rgb24','pipe:1']);
 const stride=width*height*3;
 assert.equal(video.length,12*stride);
 for(let i=0;i<12;i++)assert.equal(frameNumber(video,width,height,i*stride),238+i);
 for(let i=0;i<3;i++){
  await load(resolve(__dirname,'../examples/demo.rift.json'));
  assert.ok(await evaluate(()=>pool.length===8&&doc.clips.length===8&&!edits.canUndo));
  await load(path);
  assert.ok(await evaluate(()=>pool.length===12&&doc.clips.length===120&&!edits.canUndo));
  await jump(17601+i);
  assert.equal(await evaluate(()=>+canvas.dataset.frame),17601+i)
 }
 assert.deepEqual(remote,[])
});

test('实际布局与导入导出 · 多尺寸、锁轨、分离后分割与同步、重复打开',async t=>{
 const {page,el,evaluate,click,add,save,load,jump,key}=await editor(t);
 await add('clock.mov','clock.mp4','tune.wav','mask.png');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await click('#extractAudio');await jump(40);await click('#trimStart');
 assert.deepEqual(await evaluate(()=>doc.parts.map(c=>[c.sourceIn,c.d])),[[40,320]]);
 await jump(90);await click('[data-lock="a1"]');await key('s');
 assert.equal(await evaluate(()=>doc.clips.length),1);
 await click('[data-lock="a1"]');await key('s');
 assert.deepEqual(await evaluate(()=>doc.parts.map(c=>[c.sourceIn,c.d])),[[40,90],[130,230]]);
 await el('.vid').dragTo(el('.vid[data-id="31"]'));
 assert.deepEqual(await evaluate(()=>Tracks.active(doc,'a1',0).source.sourceIn),130);
 await click('[data-asset="10"] .asset-info');await click('#audioTwo');
 await jump(50);await click('[data-asset="9"] .asset-info');await click('#overlayAsset');
 await jump(60);await key('d');await click('[data-asset="11"] .asset-info');await click('#useMask');
 await click('[data-panel="tools"]');await el('#toolSelect').selectOption('background-flash');await click('#applyTool');
 const path=await save();await page.reload();await load(path);
 for(const [w,h] of [[1920,1080],[1366,768],[1040,680],[390,844]]){
  await page.setViewportSize({width:w,height:h});
  await page.waitForFunction(()=>canvas.clientWidth>0&&canvas.clientHeight>0);
  const dimensions=await evaluate(()=>({
   body:document.documentElement.scrollWidth,
   canvas:canvas.clientWidth,
   last:document.querySelector('.tr:last-of-type')?.getBoundingClientRect().bottom||all('.tr').at(-1).getBoundingClientRect().bottom,
   bottom:$('bottom').getBoundingClientRect().bottom,
   lanes:all('.lane').map(el=>el.getBoundingClientRect().top),
   rows:all('.tr').map(el=>el.getBoundingClientRect().top)
  }));
  assert.ok(dimensions.body<=w);
  assert.ok(dimensions.canvas>280);
  assert.equal(dimensions.lanes.length,6);
  assert.ok(dimensions.last<=dimensions.bottom,'last track clipped at '+w);
  assert.deepEqual(dimensions.rows,dimensions.lanes);
  await click('#export');await el('#movieRange').selectOption('custom');
  const box=await el('#dialog').boundingBox();
  assert.ok(box.width<=w&&box.height<=h);await click('#close')
 }
 await click('[data-dock="right"]');await click('[data-panel="tools"]');
 await el('#toolSelect').selectOption('background-flash');await el('#subjectFrames').fill('5');
 await click('#applyTool');assert.equal(await evaluate(()=>doc.flashes[0].d),5);
 await click('[data-dock="main"]');await click('#undo');assert.equal(await evaluate(()=>doc.flashes[0].d),4)
});
