// Standalone visual acceptance. Use the same 60 fps scene as the two-shot
// edit, but keep the subject moving throughout the title.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join,resolve}=require('node:path');
const {editor}=require('./browser.cjs');
const {clips,generate}=require('./mix-media.cjs');
const {file,run}=require('./fixtures.cjs');
const {compare,local}=require('./offline-check.cjs');
const dir=resolve(process.env.RIFT_TRACK_OUT||local('follow'));
const auto=process.env.RIFT_TRACK_AUTO==='1';
test('移动中的方块人物 · '+(auto?'从文字一键选主体':'一次框选')+'、源帧跟踪、自动绑定三维字、重开与逐帧导出',async t=>{
 fs.mkdirSync(dir,{recursive:true});
 if(!fs.existsSync(file(clips[0])))await generate();
 const ui=await editor(t,1540,960);
 const {page,add,el,click,evaluate,jump,key,save,load}=ui;
 const num=async(id,v)=>{await el('#'+id).fill(String(v));await key('Enter')};
 await add(clips[0]);await click('[data-asset="8"] .asset-info');await click('#startAsset');await jump(36);
 async function title(){
  await click('[data-tab="text"]');await el('#caption').fill('RIFT  •  IMPACT  •  RIFT  •  ');await click('#setTitle');
  await click('[data-part="t"]');await jump(36);await click('#quickOrbit')
 }
 if(auto){
  await title();await click('#orbitAuto');
  await page.waitForFunction(()=>!$('penApply').disabled,null,{timeout:35000});
  assert.match(await el('#penOther').innerText(),/换成整图/);
  await click('#penApply');await click('#orbitTrack')
 }else{
  await click('#maskBox');await page.waitForFunction(()=>$('penHint').textContent.includes('图割'));
  const b=await el('#penCanvas').boundingBox(),pt=(x,y)=>[b.x+b.width*x,b.y+b.height*y];
  await page.mouse.move(...pt(.35,.075));await page.mouse.down();await page.mouse.move(...pt(.65,.92),{steps:7});await page.mouse.up();
  await click('#penApply');await click('#maskTrack')
 }
 await page.waitForFunction(()=>!$('trackApply').disabled||$('trackHint').textContent.includes('未修改'),null,{timeout:30000});
 const report=await el('#trackHint').innerText();t.diagnostic(report);assert.match(report,/96 \/ 96/);
 await click('#trackApply');
 if(auto)await click('#orbitEditMask');
 await num('maskValue-expand',3);await num('maskValue-feather',1.8);
 if(auto)await click('#leaveMask');else await click('#extractSubject');
 const lane=await evaluate(()=>doc.parts.at(-1).lane);
 if(auto){await click('[data-part="t"]');await jump(36);await click('#quickOrbit')}else await title();
 assert.equal(await el('#type-subject').inputValue(),lane);
 const params={radiusX:578,radiusY:412,tilt:18,angle:105,speed:138,size:128,height:127,thickness:21,wave:22,perspective:1660};
 for(const [key,value] of Object.entries(params))await num('type-'+key,value);
 await el('#orbitSide').fill('#e44526');
 await click('[data-type-tab="paint"]');await num('type-stroke',2.4);await num('type-shadowAlpha',80);
 await el('#type-font').fill('Arial Black');await key('Enter');
 await jump(36);
 const expected=await evaluate(()=>doc);
 const subject=expected.parts.find(q=>q.lane===lane);
 assert.equal(subject.mask.track.samples.length,96);assert.equal(expected.clips[0].typography.subject,lane);
 const path=join(dir,'Follow.rift');fs.copyFileSync(await save(),path);
 await page.reload();await load(path);assert.deepEqual(await evaluate(()=>doc),expected);
 const centers=await evaluate(()=>{
  const o=doc.clips[0].typography;
  return [0,20,36,55,80,95].map(n=>TypeRender.centre(o,doc,n,pool))
 });
 assert.ok(Math.max(...centers.map(p=>p.x))-Math.min(...centers.map(p=>p.x))>260);
 t.diagnostic('环绕中心 X '+centers.map(p=>p.x.toFixed(1)).join(' / '));
 await compare(ui,55);
 await click('#export');await el('#movieSize').selectOption('1080');
 await el('#movieQuality').selectOption('high');await el('#movieRange').selectOption('all');
 if(await el('#movieAudio').isChecked())await el('#movieAudio').uncheck();
 const [movie]=await Promise.all([page.waitForEvent('download',{timeout:300000}),click('#makeMovie')]);
 const output=join(dir,'Follow.mp4');await movie.saveAs(output);
 const sizes=run(['-xerror','-i',output,'-vf','scale=240:135','-pix_fmt','rgb24','-vsync','0','-f','rawvideo','pipe:1']);
 assert.equal(sizes.length,96*240*135*3);
 run(['-i',output,'-vf','select=eq(n\\,6)+eq(n\\,32)+eq(n\\,50)+eq(n\\,75),scale=480:270,tile=2x2','-frames:v','1','-q:v','5',join(dir,'Follow.jpg')]);
 t.diagnostic('保存重开相同；第 55 帧无损 RGB 一致；MP4 96 帧独立解码')
});
