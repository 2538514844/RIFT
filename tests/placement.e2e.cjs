const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {run}=require('./fixtures.cjs');

async function pull(page,el,selector,point,cancel=false,shift=false){
 const r=await el(selector).boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
 const to=point(x,y);
 if(shift)await page.keyboard.down('Shift');
 await page.mouse.move(x,y);await page.mouse.down();
 await page.mouse.move(to.x,to.y,{steps:10});
 if(cancel)await page.keyboard.press('Escape');
 await page.mouse.up();
 if(shift)await page.keyboard.up('Shift')
}

test('预览画布 · 拖动、缩放、旋转、取消、复制、隐藏、锁轨和文字变换',async t=>{
 const {page,el,evaluate,click,save,load,jump,key}=await editor(t);
 const state=()=>evaluate(()=>doc);
 const before=await state();
 await click('#showBox');
 const corner=async()=>el('[data-grab="se"]').boundingBox();
 const viewport=await el('#monitor').boundingBox();
 const handle=await corner();
 assert.ok(handle.y+handle.height<viewport.y+viewport.height);
 const centre=async()=>{
  const b=await el('#selectionBox').boundingBox();
  return {x:b.x+b.width/2,y:b.y+b.height/2}
 };
 const move=()=>pull(page,el,'#canvas',(x,y)=>({x:x+52,y:y-18}));
 await move();
 const moved=await state();
 assert.ok(moved.clips[3].pose.x>150&&moved.clips[3].pose.y<0);
 assert.deepEqual(moved.clips[3].keys,before.clips[3].keys);
 await key('Control+z');assert.deepEqual(await state(),before);
 await click('#redo');assert.deepEqual(await state(),moved);
 await click('#centerPose');
 const c=await centre(),resize=(x,y)=>({x:c.x+(x-c.x)*.55,y:c.y+(y-c.y)*.55});
 await pull(page,el,'[data-grab=se]',resize,true);
 assert.equal((await state()).clips[3].pose.scale,100);
 await pull(page,el,'[data-grab=se]',resize);
 const scaled=await state();
 assert.ok(Math.abs(scaled.clips[3].pose.scale-55)<1);
 const r=await centre();
 await pull(page,el,'[data-grab=rotate]',(x,y)=>({x:r.x+r.y-y,y:r.y+x-r.x}),false,true);
 const rotated=await state();
 assert.equal(rotated.clips[3].pose.rot,90);
 assert.deepEqual(rotated.clips[3].keys,before.clips[3].keys);
 await click('#flipX');await click('#copyPose');
 await jump(370);await click('#pastePose');
 const pasted=await state();
 assert.deepEqual(pasted.clips[4].pose,pasted.clips[3].pose);
 await click('#pictureReset');
 assert.equal((await state()).clips[4].pose,undefined);
 await click('[data-lock="v"]');
 const locked=await state();
 assert.ok(await el('#pictureValue-x').isDisabled());await move();
 assert.deepEqual(await state(),locked);
 await click('[data-lock="v"]');await click('#original');assert.ok(await el('#selectionBox').isHidden());
 await click('#original');await click('.caption');
 await el('#textValue-rot').fill('-32');await key('Enter');
 await el('#titleColor').fill('#f5dc14');
 await el('#text-scale').fill('140');
 assert.equal((await state()).clips[0].titlePose.rot,-32);
 assert.equal((await state()).clips[0].titlePose.color,'#f5dc14');
 await click('#linkPart');const text=(await state()).parts.find(p=>p.lane==='t');
 assert.equal(text.titlePose.scale,140);
 const expected=await state(),saved=await save();
 await page.reload();await load(saved);
 assert.deepEqual(await state(),expected)
});

test('真实素材 · 画面与叠画变换、分割、保存重开、无辅助框导出和像素比对',async t=>{
 const {page,el,evaluate,click,save,load,jump,add,key}=await editor(t);
 await add('clock.mov','still.png');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await el('#picture-scale').fill('63');await el('#picture-rot').fill('-15');
 await click('#flipY');await jump(90);await key('s');
 const poses=await evaluate(()=>doc.clips.map(c=>c.pose));
 assert.equal(poses[0].rot,-15);assert.deepEqual(poses[1],poses[0]);
 await click('[data-asset="9"] .asset-info');await click('#overlayAsset');
 await el('#pip-rot').fill('36');await click('#flipX');await el('#pip-size').fill('43');
 await el('#pip-opacity').fill('77');await click('#showBox');await click('#safe');
 const selected=await evaluate(()=>doc.parts[0].box);
 assert.equal(selected.rot,36);assert.equal(selected.flipX,true);assert.equal(selected.opacity,77);
 // Compare at the preview's native size. Severe reduction in two different
 // resamplers introduces edge and colour differences unrelated to placement.
 const read=async()=>{
  const url=await evaluate(async()=>{await previewFrames.ready();return canvas.toDataURL()});
  return run(['-i','pipe:0','-f','rawvideo','-pix_fmt','rgba','pipe:1'],Buffer.from(url.split(',')[1],'base64'))
 };
 const expected=await read(),path=await save();
 await page.reload();await load(path);
 assert.deepEqual(await read(),expected);
 await click('.overlay');await jump(90);await click('#export');
 await el('#movieRange').selectOption('custom');await el('#movieFrom').fill('90');await el('#movieThrough').fill('99');
 const [download]=await Promise.all([page.waitForEvent('download',{timeout:30000}),click('#makeMovie')]);
 const video=run(['-xerror','-i',await download.path(),'-an','-vf','format=rgba','-f','rawvideo','-pix_fmt','rgba','pipe:1']);
 assert.equal(video.length,expected.length*10);
 const error=expected.reduce((sum,n,i)=>sum+Math.abs(n-video[i]),0)/expected.length;
 assert.ok(error<2.5,'画面平均误差 '+error);
 let edges=0,delta=0;
 for(let i=0;i<expected.length-7680;i+=4){
  if(Math.abs(expected[i]-expected[i+4])>25||Math.abs(expected[i]-expected[i+7680])>25){
   edges++;delta+=Math.max(...[0,1,2].map(j=>Math.abs(expected[i+j]-video[i+j])))
  }
 }
 assert.ok(edges>10000);assert.ok(delta/edges<18,'斜边像素的平均最大通道误差 '+delta/edges);
 t.diagnostic('mean absolute error '+error.toFixed(2)+', '+edges+' edge pixels, mean max channel delta '+(delta/edges).toFixed(2))
});
