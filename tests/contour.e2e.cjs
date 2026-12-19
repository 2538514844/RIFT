const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {compare,shot}=require('./offline-check.cjs');
const pen=async ui=>{
 const {page,el}=ui;
 await page.waitForFunction(()=>!$('penHint').textContent.includes('正在读取'));
 const pos=async(x,y)=>{
  const box=await el('#penCanvas').boundingBox();
  return [box.x+box.width*x,box.y+box.height*y]
 };
 return {
  tap:async(x,y,button='left')=>page.mouse.click(...await pos(x,y),{button}),
  drag:async(x,y,u,v)=>{
   await page.mouse.move(...await pos(x,y));await page.mouse.down();
   await page.mouse.move(...await pos(u,v),{steps:5});await page.mouse.up()
  }
 }
};
test('钢笔插删、拖点、画笔增减、形状帧、提取与跨层复用，独立解码逐像素验收',async t=>{
 const ui=await editor(t,1440,900);
 const {page,el,evaluate,click,add,jump,save,load,key}=ui;
 await add('clock.mov');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');await jump(10);
 const before=await evaluate(()=>doc);
 await click('#maskPen');let p=await pen(ui);
 await p.tap(.3,.3);await click('#penCancel');assert.deepEqual(await evaluate(()=>doc),before);
 await click('#maskPen');p=await pen(ui);
 for(const pt of [[.25,.25],[.75,.25],[.75,.75],[.25,.75],[.5,.25]])await p.tap(...pt);
 assert.match(await el('#penHint').innerText(),/5 点/);
 await p.drag(.5,.25,.5,.1);await click('#deleteNode');
 assert.match(await el('#penHint').innerText(),/4 点/);
 await click('#penUndo');await click('#penRedo');
 await p.drag(.75,.75,.7,.8);
 await click('#paintMode');await el('#brushSize').fill('96');await p.drag(.22,.5,.14,.5);
 await click('#eraseMode');await p.drag(.45,.5,.55,.5);
 await click('#penMode');await shot(ui,'#dialog','s3-pen');await click('#penApply');
 const pixel=(x,y)=>evaluate(async([x,y])=>{await previewFrames.ready();return [...g.getImageData(x,y,1,1).data].slice(0,3)},[x,y]);
 const bg=[9,11,13];
 assert.deepEqual(await pixel(960,540),bg);assert.deepEqual(await pixel(112,540),bg);
 assert.notDeepEqual(await pixel(300,540),bg);assert.notDeepEqual(await pixel(650,560),bg);
 const field=async(id,v)=>{await el('#maskValue-'+id).fill(String(v));await key('Enter')};
 assert.deepEqual(await pixel(465,390),bg);
 await field('expand',26);assert.notDeepEqual(await pixel(465,390),bg);
 await field('expand',-25);assert.deepEqual(await pixel(495,390),bg);
 await field('expand',0);await field('feather',4);
 await click('#shapeKey');await jump(30);await click('#maskPen');p=await pen(ui);
 await p.drag(.25,.25,.4,.25);await click('#penApply');
 assert.equal(await evaluate(()=>doc.clips[0].mask.frames.length),2);
 await jump(20);
 const position=await evaluate(()=>MaskUI.active().matte.points[0][0]);
 assert.ok(Math.abs(position-.325)<.003);
 await compare(ui,20);
 await click('#separateSubject');
 const layers=await evaluate(()=>doc);
 assert.ok(layers.clips[0].mask.invert);
 const subject=layers.parts.at(-1);
 assert.equal(subject.mask.invert,false);assert.equal(subject.gain,0);
 await click('#maskReuse');await click('#reuseMask0');
 assert.equal(await evaluate(()=>doc.parts.at(-1).mask.invert),true);
 await click('#undo');assert.deepEqual(await evaluate(()=>doc),layers);
 const path=await save();await page.reload();await load(path);
 assert.deepEqual(await evaluate(()=>doc),layers);
 await compare(ui,28)
});
