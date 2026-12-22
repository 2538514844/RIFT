const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {write,name}=require('./tracking-card.cjs');
test('浏览器一框双向跟踪 · 取消、收起、复核、创建透明层、撤销、重开',async t=>{
 const {add,click,el,jump,evaluate,page,key,save,load}=await editor(t,1366,800);
 const requests=[];
 page.on('request',req=>{if(/^https?:/.test(req.url()))requests.push(req.url())});
 write();await add(name);await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await evaluate(()=>{doc.clips[0].sourceIn=14;doc.clips[0].d=9;render()});
 await jump(4);
 const original=await evaluate(()=>doc);
 async function draw(){
  await click('#precisionOpen');
  assert.equal(await el('#precisionEdges').isVisible(),false);
  await page.waitForFunction(()=>$('precisionCanvas')?.dataset.frame==='36');
  const box=await el('#precisionCanvas').boundingBox();
  assert.ok(Math.abs(box.width/box.height-16/9)<.02);
  await page.mouse.move(box.x+.34*box.width,box.y+.04*box.height);await page.mouse.down();
  await page.mouse.move(box.x+.66*box.width,box.y+.97*box.height,{steps:5});await page.mouse.up()
 }
 await draw();await click('#precisionCancel');
 assert.deepEqual(await evaluate(()=>doc),original);
 await draw();await click('#precisionBack');
 await page.waitForFunction(()=>$('precisionDock').textContent.includes('检查')||$('precisionDock').textContent.includes('中断'),null,{timeout:180000});
 await click('#precisionDock');
 t.diagnostic(await el('#precisionStatus').innerText());
 assert.ok(await el('#precisionGo').isVisible());
 await el('#precisionMode').selectOption('alpha');
 await el('#precisionSeek').fill('32');
 await page.waitForFunction(()=>$('precisionCanvas').dataset.frame==='32');
 assert.equal(await el('#precisionOffset').inputValue(),'4');
 for(const [mode,expected] of [['black',[0,0,0]],['white',[255,255,255]],['custom',[115,119,126]]]){
  await el('#precisionMode').selectOption(mode);
  assert.deepEqual(await evaluate(()=>[...$('precisionCanvas').getContext('2d').getImageData(0,0,1,1).data]),[...expected,255])
 }
 assert.deepEqual(await evaluate(()=>doc),original);
 await click('#precisionGo');
 const result=await evaluate(()=>doc);
 assert.ok(result.parts?.length,await el('#toast').innerText());
 const part=result.parts.at(-1),track=part.mask.track;
 assert.equal(track.v,2);assert.equal(part.gain,0);
 assert.deepEqual(track.samples.map(s=>s[0]),Array.from({length:18},(_,i)=>28+i));
 assert.deepEqual(track.samples.filter(s=>s[1]==='anchor').map(s=>s[0]),[36]);
 assert.deepEqual(result.clips,original.clips);
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),original);
 await key('Control+Shift+z');assert.deepEqual(await evaluate(()=>doc),result);
 const project=await save();await page.reload();await load(project);
 assert.deepEqual(await evaluate(()=>doc),result);
 assert.deepEqual(requests,[])
});
