const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {shot,compare}=require('./offline-check.cjs');
test('图层面板直接选标题和主画面，拖动、取消、置顶、锁、显隐、透明度、混合和调整层',async t=>{
 const ui=await editor(t,1366,820);
 const {page,el,evaluate,click,save,load,key,jump}=ui;
 await jump(0);await click('#layersTab');
 const stack=()=>evaluate(()=>SceneFX.order(doc));
 const drag=async(from,to,cancel)=>{
  const a=await el('[data-grip="'+from+'"]').boundingBox(),b=await el('[data-layer="'+to+'"]').boundingBox();
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();
  await page.mouse.move(b.x+10,b.y+b.height/2,{steps:6});if(cancel)await key('Escape');await page.mouse.up()
 };
 const before=await evaluate(()=>doc);
 await drag('v','t',true);assert.deepEqual(await evaluate(()=>doc),before);
 await drag('v','t');assert.deepEqual(await stack(),['ov','t','v']);
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),before);
 await click('[data-protect="ov"]');assert.ok(await el('#stackTop').isDisabled());
 await drag('v','t');assert.deepEqual(await stack(),['v','ov','t']);
 assert.ok(await el('[data-visible="ov"]').isDisabled());await click('[data-protect="ov"]');
 await click('#stackTop');assert.deepEqual(await stack(),['ov','t','v']);
 await click('#stackBottom');assert.deepEqual(await stack(),['v','ov','t']);
 await click('[data-pick-layer="t"]');assert.equal(await evaluate(()=>trackUI.selection.lane),'t');
 await el('#layerOpacity').fill('56');await el('#layerBlend').selectOption('screen');
 assert.deepEqual(await evaluate(()=>doc.clips[0].titleMix),{effects:[],opacity:56,blend:'screen'});
 await click('[data-visible="t"]');assert.equal(await evaluate(()=>doc.hide.t),true);
 await click('[data-visible="t"]');
 await shot(ui,'.right','a4-layers');
 await page.setViewportSize({width:1060,height:736});
 assert.equal(await evaluate(()=>['insTabs','inspector'].every(id=>$(id).scrollWidth<=$(id).clientWidth+1)),true);
 await click('#orderDone');assert.ok(await el('#typeBlock').isVisible());
 await click('#layersTab');await click('#panelAdjustment');assert.equal(await evaluate(()=>doc.parts.at(-1).adjustment),true);
 await click('#layersTab');assert.match(await el('#layerList').innerText(),/调整层/);
 await click('#orderDone');
 const path=await save(),expected=await evaluate(()=>doc);await page.reload();await load(path);
 assert.deepEqual(await evaluate(()=>doc),expected);await compare(ui,0)
});
