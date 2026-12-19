const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {compare,shot}=require('./offline-check.cjs');
const {write}=require('./subject-card.cjs');
function tools(ui){
 const {el,evaluate,click,key}=ui;
 const open=async()=>{if(!await el('#fxBlock').evaluate(e=>e.open))await click('#fxBlock summary')};
 const add=async kind=>{await open();await el('#effectType').selectOption(kind);await click('#addEffect')};
 const set=async(k,v)=>{
  if(typeof v==='string')await el('#fxValue-'+k).evaluate((q,v)=>{q.value=v;q.dispatchEvent(new Event('change'))},v);
  else {await el('#fxValue-'+k).fill(''+v);await key('Enter')}
 };
 const seek=frame=>evaluate(async frame=>{go(frame);await previewFrames.ready()},frame);
 const pixel=(x,y)=>evaluate(async([x,y])=>{await previewFrames.ready();return [...g.getImageData(x,y,1,1).data].slice(0,3)},[x,y]);
 return {open,add,set,seek,pixel}
}
test('可动画黑框、调整层、跨层合成、描边发光、排序和复制，断网存档与无损导出',async t=>{
 const ui=await editor(t,1520,930),fx=tools(ui);
 const {page,el,evaluate,click,add,save,load}=ui;
 write('block');await add('block.png');await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await fx.add('grade');await fx.set('brightness',50);await fx.set('contrast',110);await fx.set('saturation',88);
 await click('#addAdjustment');await fx.add('bars');
 const bars=await evaluate(()=>doc.parts.at(-1).lane);
 await fx.set('top',0);await click('[data-fxkey=top]');await fx.seek(20);await fx.set('top',40);
 await fx.set('bottom',22);await fx.set('left',10);await fx.set('right',9);
 await fx.seek(10);assert.equal(+await el('#fxValue-top').inputValue(),20);
 assert.deepEqual(await fx.pixel(960,130),[0,0,0]);
 assert.deepEqual(await fx.pixel(110,500),[0,0,0]);
 await click('[data-asset="8"] .asset-info');await click('#newLayer');
 const id=await evaluate(()=>doc.parts.at(-1).lane);
 await click('#maskSmart');await page.waitForFunction(()=>$('penHint').textContent.includes('图割'));
 const r=await el('#penCanvas').boundingBox();
 for(const [x,y] of [[191,120],[176,165],[180,30]])await page.mouse.click(r.x+x*r.width/384,r.y+y*r.height/216);
 await click('#penApply');await click('#leaveMask');
 await fx.add('outline');await fx.set('color','#fffaaf');
 await fx.add('outer');await fx.set('radius',30);await fx.set('color','#44fff0');
 await fx.add('inner');await fx.set('radius',12);
 await click('[data-effect="2"] [data-op=up]');
 assert.deepEqual(await evaluate(()=>doc.parts.at(-1).mix.effects.map(e=>e.kind)),['outline','inner','outer']);
 await click('[data-effect="1"] [data-op=toggle]');
 assert.equal(await evaluate(()=>doc.parts.at(-1).mix.effects[1].enabled),false);
 await click('[data-effect="1"] [data-op=toggle]');await click('[data-effect="1"] [data-op=copy]');
 await click('#pasteEffect');assert.equal(await evaluate(()=>doc.parts.at(-1).mix.effects.length),4);
 await click('[data-effect="3"] [data-op=delete]');await click('#undo');await click('#redo');
 await fx.open();await click('#layerOrder');
 const up='[data-stack="'+id+'"][data-dir="1"]';
 if(await el(up).isEnabled())await click(up);
 await click('#orderDone');
 assert.ok(await evaluate(([id,bars])=>doc.stack.indexOf(id)>doc.stack.indexOf(bars),[id,bars]));
 assert.notDeepEqual(await fx.pixel(960,130),[0,0,0]);
 assert.ok((await fx.pixel(794,230))[1]>40);
 await fx.seek(20);await shot(ui,'#canvas','s4-subject');await shot(ui,'#inspector','s4-inspector');
 const project=await save(),expected=await evaluate(()=>doc);
 await page.reload();await load(project);assert.deepEqual(await evaluate(()=>doc),expected);
 await compare(ui,20)
});
test('文字层级、透明度与亮度轨道遮罩和混合模式输出',async t=>{
 const ui=await editor(t,1440,900);
 const {evaluate,el,click}=ui,fx=tools(ui);
 await evaluate(()=>{
  const d=seed();d.clips=[d.clips[0]];d.marks=[];d.clips[0].title='MMMM';d.clips[0].keys={};
  newDoc(d,[],10)
 });
 await fx.add('fill');await fx.set('color','#2299cc');
 const count=()=>evaluate(()=>{
  const data=g.getImageData(620,450,680,200).data;let n=0;
  for(let i=0;i<data.length;i+=4)if(data[i]>210)n++;
  return n
 });
 assert.ok(await count()>500);
 await click('#layerOrder');await click('[data-stack="v"][data-dir="1"]');await click('[data-stack="v"][data-dir="1"]');await click('#orderDone');
 assert.equal(await count(),0);
 await el('#fxMatte').selectOption('t');
 const bg=[9,11,13];
 assert.deepEqual(await fx.pixel(100,50),bg);
 const nonBg=()=>evaluate(()=>g.getImageData(620,450,680,200).data.some((v,i)=>i%4===2&&v>140));
 assert.ok(await nonBg());
 await el('#fxMatteMode').selectOption('lumaInv');assert.notDeepEqual(await fx.pixel(100,50),bg);
 for(const mode of ['multiply','screen','overlay']){
  await el('#fxBlend').selectOption(mode);assert.equal(await evaluate(()=>doc.clips[0].mix.blend),mode)
 }
 await compare(ui,11)
});

test('片内输入帧号保留定格与调整层选中，离开层后恢复原视频所有像素',async t=>{
 const {add,click,el,jump,evaluate}=await editor(t,1440,900);
 await add('clock.mp4');await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await jump(66);
 const original=await evaluate(()=>canvas.toDataURL());
 await jump(36);await click('#freezeFrame');
 const target=await evaluate(()=>trackUI.selection);
 await jump(48);assert.deepEqual(await evaluate(()=>trackUI.selection),target);
 assert.ok(await el('#freezeDuration').isVisible());
 await jump(36);await click('#addLane');await click('#newAdjustment');
 await el('#adjustDuration').fill('30');await click('#resizeAdjustment');
 await jump(65);assert.ok(await el('#adjustDuration').isVisible());
 await jump(66);
 assert.equal(await evaluate(()=>trackUI.selection),null);
 assert.ok(await evaluate(png=>canvas.toDataURL()===png,original),'第 66 帧必须还原为原有画面')
});

test('静态定格主体重复合成一致，发光、蒙版、素材和关键帧变化使旧缓存失效',async t=>{
 const ui=await editor(t,1440,900);
 const {add,click,evaluate,jump}=ui;
 await add('clock.mp4');await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await jump(27);await click('#freezeFrame');
 const state=await evaluate(async()=>{
  const q=doc.parts.at(-1),e=SceneFX.create('outer');
  q.mix={effects:[e]};q.mask=MaskModel.create('ellipse');
  const read=async n=>{
   go(n);await previewFrames.ready();
   const scratch=StackRender.pool(renderSurfaces.get(g).getContext('2d'));
   return {png:canvas.toDataURL(),entry:scratch.still}
  };
  const a=await read(28),b=await read(28);
  e.params.color='#ee3333';
  const c=await read(28);
  q.mask.x=12;
  const d=await read(28);
  const old=pool[q.asset];pool[q.asset]={...old};
  const replaced=await read(28);pool[q.asset]=old;
  e.keys.radius=[[0,0],[4,64]];
  const first=await read(27),next=await read(31);
  return [!!a.entry,a.entry===b.entry,a.png===b.png,c.entry!==b.entry,c.png!==b.png,d.entry!==c.entry,
   d.png!==c.png,replaced.entry!==d.entry,!first.entry&&!next.entry,first.png!==next.png]
 });
 assert.deepEqual(state,Array(10).fill(true));
 await compare(ui,31)
});
