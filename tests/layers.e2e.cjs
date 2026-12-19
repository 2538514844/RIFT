const test=require('node:test');
const assert=require('node:assert/strict');
const {resolve}=require('node:path');
const {editor}=require('./browser.cjs');
const {file}=require('./fixtures.cjs');

test('合成 · 第 285–288 帧只换背景，标记引用、草稿、预设、缓存、重开与画中画',async t=>{
 const {page,el,evaluate,click,add,save,load,drag,jump,key}=await editor(t);
 const state=()=>evaluate(()=>doc);
 await click('[data-panel="tools"]');
 assert.equal(await page.locator('#toolSelect option').count(),3);
 await el('#firstMask').setInputFiles(file('mask.png'));
 await page.waitForFunction(()=>!mediaJob&&$('toolSelect').value==='background-flash');
 assert.equal((await state()).masks.length,1);
 await page.reload();
 await add('clock.mov','tune.wav','still.png');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await click('[data-asset="9"] .asset-info');await click('#audioOne');
 await jump(285);await key('d');await click('[data-panel="tools"]');
 await el('#toolSelect').selectOption('background-flash');
 assert.ok(await el('#applyTool').isDisabled());
 await el('#maskFile').setInputFiles(file('mask.png'));
 await page.waitForFunction(()=>!mediaJob);
 const before=await state();
 const pixels=async n=>evaluate(async n=>{
  go(n);await previewFrames.ready();
  const k=canvas.width/1280;
  const data=(x,y,w=1,h=1)=>Array.from(g.getImageData(x*k,y*k,w*k,h*k).data);
  return {bg:data(115,110),subject:data(550,210,120,14)}
 },n);
 const audio=()=>evaluate(()=>Mixer.samples(Mixer.plan(doc,pool),284,6).map(data=>Array.from(data)));
 const sound=await audio(),original=[];
 for(let n=284;n<=289;n++)original.push(await pixels(n));
 await jump(285);await click('#previewTool');
 assert.deepEqual(await state(),before);
 assert.deepEqual((await pixels(285)).bg,[0,0,0,255]);
 await click('#export');assert.ok(await el('#shade').isHidden());
 await key('Escape');assert.deepEqual(await pixels(285),original[1]);
 await click('#applyTool');
 const committed=await state();
 assert.equal(committed.flashes.length,1);
 for(let n=284;n<=289;n++){
  const got=await pixels(n),expected=original[n-284];
  assert.deepEqual(got.subject,expected.subject);
  assert.deepEqual(got.bg,n>=285&&n<=288?[0,0,0,255]:expected.bg)
 }
 assert.deepEqual(await audio(),sound);
 assert.equal(await evaluate(()=>Composite.builds),1);
 await jump(285);
 await el('#subjectColor').fill('#52d278');
 await el('#subjectFrames').fill('6');
 await click('#applyTool');
 assert.deepEqual((await pixels(290)).bg,[82,210,120,255]);
 assert.notDeepEqual((await pixels(291)).bg,[82,210,120,255]);
 assert.equal(await evaluate(()=>Composite.builds),1);
 assert.deepEqual(await audio(),sound);
 await click('#undo');assert.deepEqual(await state(),committed);
 await click('#managePresets');await el('#presetName').fill('黑底四帧');await click('#savePreset');
 await el('#toolFile').setInputFiles(resolve(__dirname,'../examples/flash.rift-tool.json'));
 await page.waitForFunction(()=>$('toolSelect').value==='short-flash');
 await el('#subjectFrames').fill('8');await click('#applyTool');
 assert.equal((await state()).flashes[0].d,8);
 await click('#undo');
 await drag('.marker',15,{keys:['Alt']});
 assert.deepEqual((await pixels(300)).bg,[0,0,0,255]);
 assert.deepEqual(await pixels(285),original[1]);
 await click('#undo');await jump(285);
 const path=await save();
 await page.reload();await load(path);
 assert.deepEqual(await state(),committed);
 assert.deepEqual((await pixels(288)).bg,[0,0,0,255]);
 await jump(285);await key('d');assert.equal((await state()).flashes.length,0);
 await click('#undo');
 await jump(0);await click('[data-asset="10"] .asset-info');await click('#overlayAsset');
 await el('#pip-x').fill('0');await el('#pip-y').fill('0');await el('#pip-size').fill('50');
 assert.deepEqual((await state()).parts.at(-1).box,{x:0,y:0,size:50,opacity:100});
 const rect=await el('#canvas').boundingBox();
 const reposition=async cancel=>{
  await page.mouse.move(rect.x+rect.width*.25,rect.y+rect.height*.25);
  await page.mouse.down();
  await page.mouse.move(rect.x+rect.width*.5,rect.y+rect.height*.5,{steps:10});
  if(cancel)await key('Escape');
  await page.mouse.up()
 };
 await reposition(true);assert.equal((await state()).parts.at(-1).box.x,0);
 await reposition(false);
 const box=(await state()).parts.at(-1).box;
 assert.ok(Math.abs(box.x-50)<=1&&Math.abs(box.y-50)<=1);
 await click('#undo');assert.equal((await state()).parts.at(-1).box.x,0);
 await jump(16);
 const corner=()=>evaluate(async()=>{await previewFrames.ready();return Array.from(g.getImageData(310*canvas.width/1280,170*canvas.height/720,1,1).data)});
 assert.ok((await corner())[0]>180);
 await click('[data-hide="ov"]');assert.ok((await corner())[0]<100);
 await click('#undo');assert.ok((await corner())[0]>180)
});
