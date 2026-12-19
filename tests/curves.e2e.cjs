const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');

test('手调曲线和运镜滑杆只预览，单击、失焦、取消和松手的历史正确',async t=>{
 const {page,el,evaluate,click,key,save,load}=await editor(t);
 const original=await evaluate(()=>doc),frame=await evaluate(()=>f);
 const curve='circle[data-p="1"]',slider='#slrot';
 await click('[data-mode=motion]');
 const down=async selector=>{
  await el(selector).scrollIntoViewIfNeeded();
  const box=await el(selector).boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);await page.mouse.down();return {x,y}
 };
 const move=async selector=>{
  const {x,y}=await down(selector);
  await page.mouse.move(x+18,y+12,{steps:5})
 };
 const unchanged=async()=>{
  assert.deepEqual(await evaluate(()=>doc),original);
  assert.equal(await evaluate(()=>f),frame);
  assert.ok(await el('#undo').isDisabled())
 };
 await click(curve);await unchanged();
 for(const selector of [curve,slider]){
  for(const action of ['esc','blur','pointercancel','lostpointercapture']){
   await move(selector);
   assert.deepEqual(await evaluate(()=>doc),original);
   assert.notDeepEqual(await evaluate(()=>live(sel()).keys),original.clips[3].keys);
   if(action==='esc')await key('Escape');
   else if(action==='blur')await evaluate(()=>window.dispatchEvent(new Event('blur')));
   else await el(selector===curve?'#graph':selector).dispatchEvent(action,{pointerId:1});
   await page.mouse.move(1100,215,{steps:2});await page.mouse.up();
   await unchanged();
   assert.deepEqual(await evaluate(()=>live(sel()).keys),original.clips[3].keys)
  }
  await move(selector);await page.mouse.up();
  const edited=await evaluate(()=>doc);
  assert.notDeepEqual(edited,original);
  await click('#undo');await unchanged();
  await click('#redo');assert.deepEqual(await evaluate(()=>doc),edited);
  await click('#undo')
 }
 await el('#prop').selectOption('scale');
 await click('[data-lock="fx"]');const locked=await evaluate(()=>doc);
 await move(curve);await page.mouse.up();assert.deepEqual(await evaluate(()=>doc),locked);
 await click('[data-lock="fx"]');
 await el('#numscale').fill('140');await key('Escape');
 assert.equal(await evaluate(()=>sel().keys.scale.length),5);
 await el('#numscale').fill('140');await key('Enter');
 assert.equal(await evaluate(()=>at(sel(),'scale',current().local)),140);
 const project=await save(),expected=await evaluate(()=>doc);
 await page.reload();await load(project);assert.deepEqual(await evaluate(()=>doc),expected)
});

test('遮罩所在轨道锁定时，不能通过删除运镜清除连接；满点曲线可覆盖但不能超上限',async t=>{
 const {el,evaluate,click,key,save,load}=await editor(t);
 await evaluate(()=>{
  doc.schema=Layers.version;
  doc.parts=[{id:40,asset:0,lane:'ov',start:225,bind:null,d:60,mask:{...MaskModel.create('ellipse'),follow:4}}];
  doc.lock.ov=true;render()
 });
 await click('[data-mode=motion]');await click('#reset');
 assert.ok(await el('#undo').isDisabled());
 assert.equal(await evaluate(()=>doc.parts[0].mask.follow),4);
 await click('[data-lock="ov"]');await click('#reset');
 assert.equal(await evaluate(()=>doc.parts[0].mask.follow),'clip');
 await click('#undo');assert.equal(await evaluate(()=>doc.parts[0].mask.follow),4);
 await evaluate(()=>{
  const d=seed();d.marks=[];d.clips=[d.clips[0]];d.clips[0].d=5100;
  d.clips[0].keys.scale=Array.from({length:5000},(_,i)=>[i,101+i%3]);
  newDoc(d,[],5050)
 });
 await click('[data-mode=motion]');await click('#kg');
 assert.equal(await evaluate(()=>sel().keys.scale.length),5000);
 assert.ok(await el('#undo').isDisabled());
 await el('#numscale').fill('145');await key('Enter');assert.ok(await el('#undo').isDisabled());
 await evaluate(()=>go(4999));await el('#numscale').fill('145');await key('Enter');
 assert.deepEqual(await evaluate(()=>sel().keys.scale.at(-1)),[4999,145]);
 const project=await save();await load(project);
 assert.deepEqual(await evaluate(()=>sel().keys.scale.at(-1)),[4999,145])
});
