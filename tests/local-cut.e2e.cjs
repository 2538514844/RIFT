const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {card,write,metrics}=require('./subject-card.cjs');
const {compare,shot}=require('./offline-check.cjs');
test('离线点选方块人物与杯子，排除背景，手动修正并导出',async t=>{
 const ui=await editor(t,1440,900);
 const {page,el,evaluate,click,add,save,load}=ui;
 write('block');write('cup');await add('block.png','cup.png');
 for(const [kind,id] of [['block',8],['cup',9]]){
  await click('[data-asset="'+id+'"] .asset-info');await click('#startAsset');
  await click('#maskSmart');await page.waitForFunction(()=>$('penHint').textContent.includes('图割'));
  const r=await el('#penCanvas').boundingBox();
  const tap=(x,y)=>page.mouse.click(r.x+x*r.width/384,r.y+y*r.height/216);
  await tap(191,120);
  if(kind==='block'){await tap(176,165);await tap(180,30)}
  else await tap(165,60);
  await click('#backMode');
  if(kind==='cup')await tap(97,120);else await tap(303,76);
  if(kind==='cup')await shot(ui,'#dialog','s3-cup');
  await click('#eraseMode');await tap(192,121);await click('#penApply');
  const data=await evaluate(()=>doc.clips[0].mask);
  assert.equal(data.strokes.length,1);assert.equal(data.strokes[0].erase,true);
  const {w,h}=data.region;
  const {iou}=metrics(data.region,card(kind,w,h).truth);
  t.diagnostic(kind+' 真实浏览器选区 IoU '+iou.toFixed(4));
  assert.ok(iou>.90);
  assert.deepEqual(await evaluate(async()=>{await previewFrames.ready();return [...g.getImageData(960,605,1,1).data]}),[9,11,13,255]);
  const project=await save();await page.reload();await load(project);
  assert.deepEqual(await evaluate(()=>doc.clips[0].mask),data);
  await compare(ui,0)
 }
});
