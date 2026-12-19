const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {run}=require('./fixtures.cjs');

const rgba=['-vsync','0','-f','rawvideo','-pix_fmt','rgba','pipe:1'];
const png=url=>run(['-i','pipe:0',...rgba],Buffer.from(url.split(',')[1],'base64'));
test('1:1 检查、取消再导出、PNG MOV 对齐原画布、独立解码立体声和尾部非整秒',async t=>{
 const {page,el,evaluate,click,add,jump}=await editor(t);
 await add('clock.mov','still.png');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await el('#picture-scale').fill('63');await el('#picture-rot').fill('-15');
 await click('#flipY');await jump(90);
 await click('[data-asset="9"] .asset-info');await click('#overlayAsset');
 await el('#pip-rot').fill('36');await click('#flipX');await el('#pip-size').fill('43');
 await el('#pip-opacity').fill('77');await click('#safe');
 const original=await evaluate(()=>doc);
 await el('#stageZoom').selectOption('native');
 const monitor=await el('#monitor').boundingBox(),canvas=await el('#canvas').boundingBox();
 assert.equal(canvas.width,1920);assert.equal(canvas.height,1080);
 await page.mouse.move(monitor.x+100,monitor.y+90);await page.mouse.down();
 await page.mouse.move(monitor.x+260,monitor.y+110,{steps:5});await page.mouse.up();
 const moved=await el('#canvas').boundingBox();
 assert.equal(Math.round(moved.x-canvas.x),160);
 await el('#stageZoom').selectOption('100');assert.deepEqual(await evaluate(()=>doc),original);
 const refs=[];
 for(const n of [90,120,125]){
  await jump(n);
  const image=await evaluate(async()=>{
   await previewFrames.ready();
   const target=new OffscreenCanvas(1920,1080),ctx=target.getContext('2d',{alpha:false});
   const reader=createFrameReader();
   try{
    drawFrame(ctx,doc,f,pool,null,false,await reader.read(videoSources(doc,f,pool)));
    const ref=g.getImageData(0,0,1920,1080).data,got=ctx.getImageData(0,0,1920,1080).data;
    if(!got.every((v,i)=>v===ref[i]))throw Error('编码前图像与预览不同')
   }finally{await reader.close()}
   return canvas.toDataURL()
  });
  const ref=png(image);assert.equal(ref.length,1920*1080*4);refs.push(ref)
 }
 await click('#export');
 const quality=el('#movieQuality');
 assert.equal(await quality.inputValue(),'high');
 await quality.selectOption('lossless');assert.ok(await el('input[value=mov]').isChecked());
 await click('input[value=mp4]');assert.equal(await quality.inputValue(),'high');
 await quality.selectOption('lossless');
 await evaluate(()=>{window.VideoEncoder=undefined});
 await click('#makeMovie');await page.waitForFunction(()=>$('movieBar').value>0);
 await click('#cancelMovie');await page.waitForFunction(()=>!movieJob);
 await el('#movieRange').selectOption('custom');await el('#movieFrom').fill('90');await el('#movieThrough').fill('125');
 const movie=async()=>{
  const [d]=await Promise.all([page.waitForEvent('download',{timeout:60000}),click('#makeMovie')]);
  assert.match(d.suggestedFilename(),/\.mov$/);
  return d.path()
 };
 const path=await movie();
 const decoded=run(['-xerror','-i',path,'-an','-vf','select=eq(n\\,0)+eq(n\\,30)+eq(n\\,35)',...rgba]);
 assert.equal(Buffer.compare(decoded,Buffer.concat(refs)),0,'无损 MOV 应逐字节匹配预览，包括斜边与高反差图形');
 const samples=run(['-xerror','-i',path,'-vn','-f','s16le','pipe:1']);
 const expected=await evaluate(()=>Array.from(Mixer.interleave(Mixer.samples(Mixer.plan(doc,pool),90,36,volume()))));
 assert.equal(samples.length,36*1600*2*2);
 assert.ok(expected.some(x=>x>.1));
 assert.ok(expected.every((x,i)=>Math.abs(samples.readInt16LE(i*2)/32768-x)<.00005));
 await click('#export');await quality.selectOption('lossless');
 await el('#movieRange').selectOption('custom');await el('#movieThrough').fill('0');await el('#movieAudio').uncheck();
 const silent=await movie();
 assert.equal(run(['-xerror','-i',silent,'-an',...rgba]).length,refs[0].length);
 const {spawnSync}=require('node:child_process');
 const check=spawnSync(process.env.RIFT_FFMPEG||'ffmpeg',['-hide_banner','-i',silent,'-f','null','-']);
 assert.equal(check.status,0);assert.doesNotMatch(check.stderr.toString(),/Audio:/);
 assert.deepEqual(await evaluate(()=>doc),original)
});

test('双标题、旋转蒙版和三路视频反复跳帧，分屏取消后无损 RGB 与预览一致',async t=>{
 const {page,el,evaluate,click,add,jump,key}=await editor(t,1600,950);
 await add('clock.mov','clock.mp4');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await evaluate(()=>{
  const c=doc.clips[0];
  doc.schema=Layers.version;
  doc.lanes={video:['ov','ov2'],text:['t','t2'],audio:['a1']};
  c.keys={x:[[0,0],[151,-66],[172,20],[204,-42],[224,58]],scale:[[0,110],[172,114],[204,108],[224,112]]};
  c.fx='左右移动';
  const mask=x=>({...MaskModel.create('rect'),follow:c.id,x,w:39,h:146,rot:9});
  doc.parts=[
   {id:20,lane:'ov',asset:8,bind:c.id,start:150,d:75,sourceIn:90,pose:{x:-898,scale:104},mask:mask(5)},
   {id:21,lane:'ov2',asset:9,bind:c.id,start:150,d:75,sourceIn:190,pose:{x:470,scale:104},mask:mask(16)},
   {id:22,lane:'t',title:'追光而行',bind:c.id,start:150,d:75,titlePose:{x:-52,y:340,scale:93,color:'#fff6da'}},
   {id:23,lane:'t2',title:'N I G H T     R I D E',bind:c.id,start:150,d:75,titlePose:{x:-52,y:437,scale:31,color:'#ffffff'}}
  ];
  render()
 });
 await jump(185);await click('[data-panel="tools"]');await click('#composeTool');await click('#sampleGroup');
 await click('[data-mode="compare"]');await click('#previewTool');await key('Escape');await click('[data-mode="edit"]');
 const ref=async()=>png(await evaluate(async()=>{await previewFrames.ready();return canvas.toDataURL()}));
 const original=await ref();
 for(const n of [149,150,185,220,185])await jump(n);
 const current=await ref();
 assert.equal(Buffer.compare(original,current),0,'相同帧的显示不应受跳转顺序影响');
 await click('[data-hide="t2"]');assert.notEqual(Buffer.compare(current,await ref()),0);
 await click('#undo');assert.equal(Buffer.compare(current,await ref()),0);
 await click('#export');await el('#movieQuality').selectOption('lossless');
 await el('#movieRange').selectOption('custom');await el('#movieFrom').fill('185');await el('#movieThrough').fill('185');
 const [d]=await Promise.all([page.waitForEvent('download',{timeout:60000}),click('#makeMovie')]);
 const decoded=run(['-xerror','-i',await d.path(),'-an',...rgba]);
 assert.equal(Buffer.compare(decoded,current),0,'每个 RGB 通道必须与预览一致')
});
