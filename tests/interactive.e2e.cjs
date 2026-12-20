const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {card,write,metrics}=require('./subject-card.cjs');
const {compare}=require('./offline-check.cjs');
test('离线点击指定目标、排除干扰、重选、撤销、重开与无损导出',async t=>{
 const ui=await editor(t,1366,800);
 const {page,el,evaluate,click,add,save,load}=ui;
 const remote=[];page.on('request',req=>{if(/^https?:/.test(req.url()))remote.push(req.url())});
 write('block');await add('block.png');await click('[data-asset="8"] .asset-info');await click('#startAsset');
 const before=await evaluate(()=>doc);
 async function open(){
  await click('#maskPick');await page.waitForFunction(()=>$('penHint').textContent.includes('左键'))
 }
 async function tap(x,y,button='left'){
  const b=await el('#penCanvas').boundingBox();
  await page.mouse.click(b.x+x*b.width/384,b.y+y*b.height/216,{button});
  await page.waitForFunction(()=>!$('foreMode').disabled,null,{timeout:45000});
  assert.equal(await el('#penApply').isDisabled(),false,await el('#penHint').innerText())
 }
 await open();await tap(303,76);await click('#penApply');
 const distractor=await evaluate(()=>doc.clips[0].mask.region);
 const sample=(a,x,y)=>a[Math.floor(y*distractor.h/216)*distractor.w+Math.floor(x*distractor.w/384)];
 const map=r=>metrics(r,card('block',r.w,r.h).truth);
 const first=map(distractor);
 assert.equal(sample(first.selected,303,76),1);assert.equal(sample(first.selected,191,119),0);
 await click('#maskPick');await page.waitForFunction(()=>$('penHint').textContent.includes('左键'));
 await click('#pickAgain');await tap(191,119);await tap(188,53);await tap(174,167);
 await tap(151,111);await tap(303,76,'right');
 await click('#penUndo');await click('#penRedo');await click('#penApply');
 const result=await evaluate(()=>doc.clips[0].mask.region);
 const {iou,selected}=map(result);
 t.diagnostic('二次指定人物 IoU '+iou.toFixed(4));
 assert.ok(iou>.8);assert.equal(sample(selected,191,119),1);assert.equal(sample(selected,303,76),0);
 const project=await save();await page.reload();await load(project);
 assert.deepEqual(await evaluate(()=>doc.clips[0].mask.region),result);
 await compare(ui,0);
 await open();await click('#pickAgain');await click('#penCancel');
 assert.deepEqual(await evaluate(()=>doc.clips[0].mask.region),result);
 assert.equal(before.clips[0].mask,undefined);assert.deepEqual(remote,[])
})
