const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {card,write,metrics}=require('./subject-card.cjs');
const {compare,shot}=require('./offline-check.cjs');
async function line(ui,x,y,u,v){
 const b=await ui.el('#penCanvas').boundingBox();
 const pt=(x,y)=>[b.x+x*b.width/384,b.y+y*b.height/216];
 await ui.page.mouse.move(...pt(x,y));await ui.page.mouse.down();
 await ui.page.mouse.move(...pt(u,v),{steps:10});await ui.page.mouse.up()
}
const ready=page=>page.waitForFunction(()=>!$('penApply').disabled||$('penHint').textContent.includes('可拖框'),null,{timeout:35000});
test('断网单文件一键识别两种多色主体，连续划选修正、撤销、重开与无损导出',async t=>{
 const ui=await editor(t,1440,900);
 const {page,el,click,add,evaluate,save,load}=ui;
 const remote=[];page.on('request',req=>{if(/^https?:/.test(req.url()))remote.push(req.url())});
 write('block');write('cup');await add('block.png','cup.png');
 for(const [kind,id] of [['block',8],['cup',9]]){
  await click('[data-asset="'+id+'"] .asset-info');await click('#startAsset');
  const before=await evaluate(()=>doc);
  await click('#maskAuto');await ready(page);
  assert.equal(await el('#penApply').isDisabled(),false,await el('#penHint').innerText());
  if(kind==='block')await shot(ui,'#dialog','a2-auto');
  await click('#penApply');
  const initial=await evaluate(()=>doc.clips[0].mask.region);
  const truth=card(kind,initial.w,initial.h).truth;
  const iou=metrics(initial,truth).iou;
  t.diagnostic(kind+' 一键 IoU '+iou.toFixed(4));assert.ok(iou>.88);
  await click('#maskSmart');await page.waitForFunction(()=>$('penHint').textContent.includes('图割'));
  await click('#backMode');
  if(kind==='cup')await line(ui,86,117,96,145);else await line(ui,163,165,184,165);
  await click('#penUndo');if(kind==='cup')await click('#penRedo');
  await click('#penApply');
  const corrected=await evaluate(()=>doc.clips[0].mask.region);
  if(kind==='block')assert.deepEqual(corrected,initial);
  else assert.ok(metrics(corrected,truth).iou>.96);
  const saved=await save();await page.reload();await load(saved);
  assert.deepEqual(await evaluate(()=>doc.clips[0].mask.region),corrected);
  if(kind==='block'){await compare(ui,0);assert.equal(before.clips[0].mask,undefined)}
 }
 assert.deepEqual(remote,[])
});
test('模型取消不产生草稿，无模型仍可一次拖框、补选和导出',async t=>{
 const ui=await editor(t,1366,768);
 const {page,click,add,evaluate,el}=ui;
 write('block');await add('block.png');await click('[data-asset="8"] .asset-info');await click('#startAsset');
 const before=await evaluate(()=>doc);
 await click('#maskAuto');await page.waitForFunction(()=>$('penHint').textContent.includes('正在识别'));
 await click('#penCancel');assert.deepEqual(await evaluate(()=>doc),before);
 await evaluate(()=>$('subjectNet').remove());await click('#maskAuto');await ready(page);
 assert.match(await el('#penHint').innerText(),/可拖框/);
 await line(ui,129,8,255,208);
 assert.equal(await el('#penApply').isDisabled(),false);
 await click('#penApply');
 const roi=await evaluate(()=>doc.clips[0].mask.region);
 const {iou}=metrics(roi,card('block',roi.w,roi.h).truth);
 t.diagnostic('无模型框选 IoU '+iou.toFixed(4));assert.ok(iou>.96);
 await compare(ui,0)
});
