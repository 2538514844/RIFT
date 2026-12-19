const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {file,run}=require('./fixtures.cjs');

async function pull(page,el,source,to,cancel=false){
 const r=await el(source).boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
 await page.mouse.move(x,y);await page.mouse.down();
 const dest=typeof to==='string'?await el(to).boundingBox():{x:x+to[0],y:y+to[1],width:0,height:0};
 await page.mouse.move(dest.x+dest.width/2,dest.y+dest.height/2,{steps:5});
 if(cancel)await page.keyboard.press('Escape');
 await page.mouse.up()
}
test('独立蒙版 · 画布手势、真实运镜连接、断开、分割、锁和存档',async t=>{
 const {page,el,evaluate,click,save,load,jump,key}=await editor(t);
 const state=()=>evaluate(()=>doc),motion='.fx[data-id="6"]';
 const mask=async()=>(await state()).clips[3].mask;
 await click('#maskRect');
 const before=await state();
 await pull(page,el,'#canvas',[39,-10],true);assert.deepEqual(await state(),before);
 await pull(page,el,'#canvas',[39,-10]);
 assert.ok((await mask()).x>2);await key('Control+z');assert.deepEqual(await state(),before);
 await pull(page,el,'[data-grab=se]',[-15,-15]);
 assert.ok((await mask()).w<65);await key('Control+z');
 await pull(page,el,'[data-grab=rotate]',[32,18]);
 assert.ok(Math.abs((await mask()).rot)>1);await click('#maskReset');
 await el('#mask-h').fill('45');await el('#mask-rot').fill('27');
 await el('#mask-feather').fill('4');await click('#maskInvert');
 assert.deepEqual(await evaluate(async()=>{await previewFrames.ready();return [...g.getImageData(960,540,1,1).data]}),[9,11,13,255]);
 await click('#maskInvert');
 await el('#maskFollow').selectOption('screen');
 await pull(page,el,'.mask-pin',motion,true);assert.equal((await mask()).follow,'screen');
 await pull(page,el,'.mask-pin',motion);assert.equal((await mask()).follow,6);
 await el('.motion-wire').waitFor({state:'attached'});
 const shape=()=>evaluate(()=>{
  const p=MaskUI.active();
  return maskBox(doc,f,pool,p,p.matte)
 });
 const a=await shape();
 await evaluate(()=>go(225));const b=await shape();assert.ok(a.w!==b.w);
 await click('#wires');await el('.motion-wire').waitFor({state:'detached'});
 await click('#wires');await click('#bigger');
 await el('.motion-wire').waitFor({state:'attached'});
 await click('#fit');await click('[data-lock="v"]');
 assert.ok(await el('#mask-rot').isDisabled());
 const locked=await state();await pull(page,el,'#canvas',[15,5]);assert.deepEqual(await state(),locked);
 await click('[data-lock="v"]');
 const saved=await save(),expected=await state();
 await page.reload();await load(saved);
 assert.deepEqual(await state(),expected);
 await click(motion);await key('Delete');assert.equal((await mask()).follow,'clip');
 await key('Control+z');assert.equal((await mask()).follow,6);
 await click('.mask-pin');await key('Delete');assert.equal(await mask(),undefined);
 assert.equal((await state()).clips.length,8);
 await key('Control+z');await jump(255);await key('s');
 assert.equal((await state()).clips[4].mask.offset,30);
 assert.ok(await evaluate(()=>validate(doc,[])))
});

test('蒙版合成 · 蒙版在主片和叠画独立复用、透明外侧、羽化与无损导出',async t=>{
 const {page,el,evaluate,click,add,jump,key,save,load}=await editor(t);
 await add('clock.mov','still.png');
 await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await el('#imageMaskFile').setInputFiles(file('mask.png'));
 await page.waitForFunction(()=>!mediaJob&&!!$('maskFollow'));
 await el('#mask-rot').fill('31');await el('#mask-feather').fill('12');
 await click('#leaveMask');await click('[data-asset="9"] .asset-info');await click('#overlayAsset');
 await el('#maskSource').selectOption('1');await el('#mask-w').fill('75');
 const pixel=(x,y)=>evaluate(async([x,y])=>{await previewFrames.ready();return [...g.getImageData(x,y,1,1).data]},[x,y]);
 assert.deepEqual(await pixel(1390,810),[9,11,13,255]);
 assert.ok((await pixel(1530,855))[0]>155);
 assert.ok((await pixel(960,540))[0]>145);
 await click('#maskInvert');
 assert.deepEqual(await pixel(1530,855),[9,11,13,255]);
 assert.equal(await evaluate(()=>Composite.builds),1);
 await click('#maskEllipse');await el('#mask-rot').fill('-12');
 const doc1=await evaluate(()=>doc);
 assert.equal(doc1.clips[0].mask.rot,31);assert.equal(doc1.parts[0].mask.rot,-12);
 const path=await save();
 await page.reload();await load(path);
 assert.deepEqual(await evaluate(()=>doc),doc1);
 await jump(0);
 const ref=await evaluate(async()=>{await previewFrames.ready();return canvas.toDataURL()});
 await click('#export');await el('#movieRange').selectOption('custom');
 await el('#movieThrough').fill('1');await el('#movieQuality').selectOption('lossless');
 const [download]=await Promise.all([page.waitForEvent('download',{timeout:30000}),click('#makeMovie')]);
 const rgba=['-an','-frames:v','1','-f','rawvideo','-pix_fmt','rgba','pipe:1'];
 const expected=run(['-i','pipe:0',...rgba],Buffer.from(ref.split(',')[1],'base64'));
 const decoded=run(['-xerror','-i',await download.path(),...rgba]);
 assert.equal(Buffer.compare(decoded,expected),0);
 await click('#editMask');await key('Delete');
 assert.equal(await evaluate(()=>doc.clips.length),1);
 assert.equal(await evaluate(()=>doc.clips[0].mask),undefined)
});
