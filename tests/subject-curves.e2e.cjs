const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {compare,local}=require('./offline-check.cjs');

async function move(ui,selector,dx,dy){
 const {el,page}=ui;
 await el(selector).scrollIntoViewIfNeeded();
 const box=await el(selector).boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
 await page.mouse.move(x,y);await page.mouse.down();
 await page.mouse.move(x+dx,y+dy,{steps:5})
}
const peak='#scPlot [data-p="1"]';
const accent=id=>'[data-accent="'+id+'"]';
const effects=ui=>ui.evaluate(()=>selectedMedia().source.mix?.effects||[]);
const focus=async ui=>{
 await ui.click('#maskEllipse');await ui.click('#extractSubject');
 assert.ok(await ui.el('#subjectCurves').isVisible())
};
test('主体层 · 直接卡点、拖时间和手柄、取消、撤销、关键帧和锁定',async t=>{
 const ui=await editor(t,1280,790);
 const {page,el,evaluate,click,key}=ui;
 await focus(ui);
 const original=await evaluate(()=>doc),frame=await evaluate(()=>f);
 await click(accent('outer'));
 const before=await effects(ui);
 assert.equal(before.length,1);assert.equal(before[0].kind,'outer');
 assert.equal(+await el('#scValue').inputValue(),95);
 assert.equal(await evaluate(()=>$('subjectCurves').scrollWidth<=$('subjectCurves').clientWidth),true);
 assert.equal(await evaluate(()=>$('scPlot').getBoundingClientRect().bottom<=$('inspector').getBoundingClientRect().bottom),true);
 for(const action of ['Escape','blur','pointercancel','lostpointercapture']){
  await move(ui,peak,14,18);
  assert.equal(await evaluate(()=>SubjectCurveUI.dragging),true);
  assert.deepEqual(await effects(ui),before);
  assert.ok(+await el('#scValue').inputValue()<95);
  if(action==='Escape')await key(action);
  else if(action==='blur')await evaluate(()=>window.dispatchEvent(new Event('blur')));
  else await el('#scPlot').dispatchEvent(action,{pointerId:1});
  await page.mouse.up();
  assert.equal(await evaluate(()=>SubjectCurveUI.dragging),false);
  assert.equal(await evaluate(()=>f),frame);
  assert.deepEqual(await effects(ui),before)
 }
 await move(ui,peak,14,18);await page.mouse.up();
 const moved=await effects(ui);
 assert.ok(moved[0].keys.amount[1][0]>before[0].keys.amount[1][0]);
 assert.ok(moved[0].keys.amount[1][1]<95);
 await key('Control+z');assert.deepEqual(await effects(ui),before);
 await key('Control+Shift+z');assert.deepEqual(await effects(ui),moved);
 await el('#scMode').selectOption('out');
 await move(ui,'#scPlot [data-h="out"][data-index="1"]',10,10);await page.mouse.up();
 assert.equal((await effects(ui))[0].keys.amount[1][2].mode,'bezier');
 await el('#scMode').selectOption('hold');
 assert.equal((await effects(ui))[0].keys.amount[1][2].mode,'hold');
 await click('#scNext');await click('#scPrev');
 await el('#scAxis').selectOption('0-radius');await click('#scKey');
 assert.equal((await effects(ui))[0].keys.radius.length,1);
 await click('#scZoom');assert.equal(await el('#scStart').innerText(),'0f');
 await key('k');assert.equal((await effects(ui))[0].keys.radius,undefined);
 assert.equal(await el('#scEnd').innerText(),'119f');
 await click('#scEnable');assert.equal((await effects(ui))[0].enabled,false);
 await click('#scEnable');
 const lane=await evaluate(()=>trackUI.selection.lane);
 await click('[data-lock="'+lane+'"]');
 assert.ok(await el('#scKey').isDisabled());assert.ok(await el(accent('fill')).isDisabled());
 await click('[data-lock="'+lane+'"]');
 await click('#scDelete');assert.equal((await effects(ui)).length,0);
 assert.deepEqual(await evaluate(()=>doc.parts.at(-1).mask),original.parts.at(-1).mask);
 assert.deepEqual(await evaluate(()=>doc.clips),original.clips)
});

test('主体层 · 一组预设重用、时机、特效栈、工程重开和无损输出',async t=>{
 const ui=await editor(t,1440,900);
 const {el,evaluate,click,key,save,load,jump}=ui;
 await focus(ui);
 const anchor=await evaluate(()=>f);
 await click(accent('outer'));await click(accent('outline'));await click(accent('fill'));
 await click(accent('outer'));assert.equal((await effects(ui)).length,3);
 await el('#scColor').evaluate(q=>{q.value='#ea5483';q.dispatchEvent(new Event('change'))});
 await el('#scValue').fill('82');await key('Enter');
 await jump(anchor+16);await click('#scBeat');
 assert.equal((await effects(ui))[0].keys.amount.length,6);
 await jump(anchor);await click('#scLibrary');await el('#scName').fill('命中');await click('#scSave');
 const source=await effects(ui);
 assert.equal(source[0].params.color,'#ea5483');
 const path=await save();
 await load(path);await click('#openSubjectCurves');
 assert.deepEqual(await effects(ui),source);
 await click('#fxBlock summary');
 assert.equal(+await el('#fxValue-amount').inputValue(),82);
 await click('#fxBlock summary');
 await jump(anchor-10);await click('#scLibrary');await click('[data-look="0"]');
 assert.equal((await effects(ui)).length,6);
 assert.equal(+await el('#scValue').inputValue(),82);
 await click('#undo');assert.deepEqual(await effects(ui),source);
 await click('#redo');assert.equal((await effects(ui)).length,6);
 await compare(ui,anchor-10)
});

test('离线复用已有原片分层、存档与逐像素导出',{skip:!process.env.RIFT_SUBJECT_PROJECT},async t=>{
 const ui=await editor(t,1440,900);
 const {el,evaluate,click,load,save,page,key}=ui;
 page.setDefaultTimeout(30000);
 await load(process.env.RIFT_SUBJECT_PROJECT);
 const f0=await evaluate(()=>f);
 await click('#openSubjectCurves');
 assert.equal(await evaluate(()=>selectedMedia().source.mask.track.v),3);
 await evaluate(()=>{window.originalMask=selectedMedia().source.mask;window.originalPicture=picture().c});
 await click(accent('outline'));await click(accent('outer'));
 await el('#scColor').evaluate(q=>{q.value='#49f7ff';q.dispatchEvent(new Event('change'))});
 await el('#scValue').fill('92');await key('Enter');
 assert.ok(await evaluate(()=>selectedMedia().source.mask===window.originalMask&&picture().c===window.originalPicture));
 await evaluate(()=>previewFrames.ready());
 if(process.env.RIFT_CHECK_IMAGES)await page.screenshot({path:local('edit24-inspector.png')});
 const result=await effects(ui);
 await click('#loop');await click('#scPlay');
 await page.waitForFunction(()=>playing&&auditionFrame!==null);
 await page.waitForFunction(()=>!playing);
 assert.equal(await evaluate(()=>f),f0);
 assert.ok(await evaluate(()=>loop));await click('#loop');
 assert.deepEqual(await effects(ui),result);
 const path=await save();
 await load(path);await click('#openSubjectCurves');
 assert.deepEqual(await effects(ui),result);
 await compare(ui,f0);
 if(process.env.RIFT_CHECK_IMAGES)require('node:fs').copyFileSync(path,local('edit24-preview.rift'));
 if(process.env.RIFT_SUBJECT_TARGET){
  await click('#scLibrary');await el('#scName').fill('亮边');await click('#scSave');
  await load(process.env.RIFT_SUBJECT_TARGET);await click('#openSubjectCurves');
  const prior=await effects(ui),anchor=await evaluate(()=>f);
  await evaluate(()=>{window.originalMask=selectedMedia().source.mask});
  await click('#scLibrary');await click('[data-look="0"]');
  assert.equal((await effects(ui)).length,prior.length+2);
  assert.ok(await evaluate(()=>selectedMedia().source.mask===window.originalMask));
  assert.equal(await evaluate(()=>SceneFX.at(selectedMedia().source.mix.effects.at(-1),'amount',f-selectedMedia().start)),92);
  await compare(ui,anchor);await click('#undo');assert.deepEqual(await effects(ui),prior)
 }
});
