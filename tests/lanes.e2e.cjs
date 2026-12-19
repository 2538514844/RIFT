const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {run}=require('./fixtures.cjs');

test('自由多轨 · 三路原片、文字、音乐、跨轨拖动、重排、锁轨和独立解码',async t=>{
 const {page,el,evaluate,click,add,jump,key,save,load}=await editor(t);
 const state=()=>evaluate(()=>doc);
 const asset=async(i,button)=>{await click('[data-asset="'+i+'"] .asset-info');await click('#'+button)};
 await add('clock.mov','clock.mp4','tune.wav','beats.wav');
 await asset(8,'startAsset');await asset(9,'overlayAsset');await asset(8,'newLayer');
 await el('#picture-scale').fill('32');await el('#pictureValue-x').fill('-450');await key('Enter');
 await el('#picture-rot').fill('-21');
 await click('#maskEllipse');await el('#mask-w').fill('80');await click('#leaveMask');
 await asset(10,'audioOne');await asset(11,'newLayer');await asset(10,'newLayer');
 await el('#clipGain').fill('35');
 await click('[data-hide="a2"]');
 assert.equal(await evaluate(()=>Mixer.plan(doc,pool).parts.length),3);
 await click('[data-hide="a2"]');
 await click('#addLane');await click('#addTextLane');await el('#caption').fill('上层');await click('#setTitle');
 await el('#textValue-y').fill('350');await key('Enter');
 await el('#titleLane').selectOption('t');await el('#caption').fill('主标题');await click('#setTitle');
 assert.equal((await state()).clips[0].title,'主标题');
 assert.deepEqual(await evaluate(()=>videoSources(doc,f,pool).map(p=>p.slot)),['main','ov','ov2']);
 assert.equal(await evaluate(()=>Mixer.plan(doc,pool).parts.length),4);
 await click('[data-manage="ov2"]');await el('#laneName').fill('角标');await click('#renameLane');
 assert.equal((await state()).lanes.names.ov2,'角标');
 await click('[data-manage="ov2"]');assert.ok(await el('#removeLane').isDisabled());await click('#laneDown');
 assert.deepEqual((await state()).lanes.video,['ov2','ov']);
 await key('Control+z');assert.deepEqual((await state()).lanes.video,['ov','ov2']);
 await click('#addLane');await click('#addVideoLane');
 const drag=async()=>{
  const r=await el('.tr[data-lane="ov2"] .overlay').boundingBox(),row=await el('.tr[data-lane="ov3"]').boundingBox();
  await page.mouse.move(r.x+44,r.y+r.height/2);await page.mouse.down();
  await page.mouse.move(r.x+44,row.y+row.height/2,{steps:5});await page.mouse.up()
 };
 await click('[data-lock="ov3"]');const locked=await state();
 await drag();assert.deepEqual(await state(),locked);
 await click('[data-lock="ov3"]');await drag();assert.ok((await state()).parts.some(p=>p.lane==='ov3'&&p.mask?.kind==='ellipse'));
 await el('#partLane').selectOption('ov2');
 await click('[data-manage="ov3"]');await click('#removeLane');
 await click('[data-hide="ov2"]');assert.equal(await evaluate(()=>videoSources(doc,f,pool).length),2);
 await click('[data-hide="ov2"]');await jump(30);
 const before=await state(),saved=await save();
 await page.reload();await load(saved);
 assert.deepEqual(await state(),before);
 const reference=await evaluate(async()=>{await previewFrames.ready();return canvas.toDataURL()});
 const pcm=await evaluate(()=>Array.from(Mixer.interleave(Mixer.samples(Mixer.plan(doc,pool),30,4,volume()))));
 await click('#export');await el('#movieRange').selectOption('custom');
 await el('#movieFrom').fill('30');await el('#movieThrough').fill('33');await el('#movieQuality').selectOption('lossless');
 const [download]=await Promise.all([page.waitForEvent('download',{timeout:45000}),click('#makeMovie')]);
 const path=await download.path();
 const rgba=['-an','-frames:v','1','-f','rawvideo','-pix_fmt','rgba','pipe:1'];
 const goal=run(['-i','pipe:0',...rgba],Buffer.from(reference.split(',')[1],'base64'));
 assert.equal(Buffer.compare(run(['-xerror','-i',path,...rgba]),goal),0);
 const samples=run(['-xerror','-i',path,'-vn','-f','s16le','pipe:1']);
 assert.equal(samples.length,pcm.length*2);
 assert.ok(pcm.every((x,i)=>Math.abs(samples.readInt16LE(i*2)/32768-x)<.00005));
 assert.ok(pcm.some(x=>x>.9));
 for(const [w,h] of [[1920,1080],[1366,768],[1040,680],[390,844]]){
  await page.setViewportSize({width:w,height:h});
  await page.waitForFunction(()=>canvas.clientWidth>0);
  const sizes=await evaluate(()=>{
   $('arrange').scrollTop=900;
   return [document.documentElement.scrollWidth,all('.lane').map(x=>x.getBoundingClientRect().top),all('.tr').map(x=>x.getBoundingClientRect().top)]
  });
  assert.ok(sizes[0]<=w);assert.equal(sizes[1].length,9);assert.deepEqual(sizes[1],sizes[2]);
  await page.waitForFunction(()=>Math.abs(document.querySelector('.ruler').getBoundingClientRect().top-$('arrange').getBoundingClientRect().top)<1)
 }
});

test('时间轴 · 播放头与鼠标居中缩放，逐帧选点，长片控件和高度拖动',async t=>{
 const {page,el,evaluate,click,jump,key}=await editor(t);
 const ph=async()=>(await el('#ph').boundingBox()).x;
 const original=await ph();
 await el('#zoom').fill('1000');assert.ok(Math.abs((await ph())-original)<3);
 const step=await evaluate(()=>$('tracks').getBoundingClientRect().width/span(doc));
 assert.ok(step>=28);
 await key('ArrowRight');assert.ok(Math.abs((await ph())-original-step)<3);
 await key('Minus');assert.ok(await evaluate(()=>zoom>1&&zoom<17));
 await key('Backslash');assert.equal(await evaluate(()=>zoom),1);
 await click('#zoomLabel');assert.ok(await evaluate(()=>zoom>3));
 await click('#fit');
 const v=await el('#viewport').boundingBox();
 await page.mouse.move(v.x+v.width*.69,v.y+10);await page.keyboard.down('Control');
 await page.mouse.wheel(0,-120);await page.keyboard.up('Control');
 await page.waitForFunction(()=>zoom>1);
 const anchor=await evaluate(()=>($('viewport').scrollLeft+$('viewport').clientWidth*.69)/$('tracks').getBoundingClientRect().width);
 assert.ok(Math.abs(anchor-.69)<.003);
 const grip=await el('#resizeTimeline').boundingBox(),g=grip.x+grip.width/2;
 await page.mouse.move(g,grip.y+3);await page.mouse.down();
 await page.mouse.move(g,grip.y-55,{steps:6});
 await evaluate(()=>window.dispatchEvent(new Event('blur')));await page.mouse.up();
 assert.ok(Math.abs((await el('#resizeTimeline').boundingBox()).y-grip.y)<2);
 await page.mouse.move(g,grip.y+3);await page.mouse.down();
 await page.mouse.move(g,grip.y-55,{steps:6});await page.mouse.up();
 assert.ok((await el('#resizeTimeline').boundingBox()).y<grip.y-44);
 await el('#resizeTimeline').dblclick();
 assert.ok(Math.abs((await el('#resizeTimeline').boundingBox()).y-grip.y)<2);
 await evaluate(()=>{
  const d=seed();d.clips=[{...d.clips[3],d:18000}];d.marks=[];d.practice=false;d.schema='rift-ui/0.5';
  newDoc(d,[],17777)
 });
 const start=await ph();await el('#zoom').fill('1000');
 assert.ok(Math.abs((await ph())-start)<3);
 await jump(17990);
 const rect=await el('#tracks').boundingBox();
 const ruler=await el('.ruler').boundingBox();
 await page.mouse.click(rect.x+(17991+.35)*rect.width/18000,ruler.y+16);
 assert.equal(await evaluate(()=>f),17991);
 assert.ok(await evaluate(()=>all('.tick').length<200));
 await click('#fit');assert.equal(await evaluate(()=>zoom),1)
});

test('复制画面到新轨道、标题独立分割和撤销',async t=>{
 const {el,evaluate,click,key,save,load,page}=await editor(t);
 const original=await evaluate(()=>doc);
 await key('Control+d');
 assert.equal(await evaluate(()=>doc.parts[0].bind),4);
 await el('#picture-scale').fill('40');await key('Control+z');await key('Control+z');
 assert.deepEqual(await evaluate(()=>doc),original);
 await click('.caption');await key('s');
 assert.equal(await evaluate(()=>doc.parts.length),2);
 assert.equal(await evaluate(()=>doc.clips.length),8);
 await click('#duplicate');
 assert.equal(await evaluate(()=>doc.parts.at(-1).lane),'t2');
 await el('#text-rot').fill('-17');
 const expected=await evaluate(()=>doc),path=await save();
 await page.reload();await load(path);
 assert.deepEqual(await evaluate(()=>doc),expected)
});
