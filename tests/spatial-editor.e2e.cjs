const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {editor}=require('./browser.cjs');
const {compare}=require('./offline-check.cjs');
const A=require('../ui/src/anchor.js');
const source={width:384,height:216,fps:30,start:0,end:360};
function track(){
 const frames=Array.from({length:360},(_,frame)=>{
  const u=Math.sin((frame-90)*Math.PI/180);
  const corners=[[60+20*u,40],[310,65+4*u],[316,163],[68+16*u,190-6*u]];
  return {frame,corners,matrix:A.matrix(corners),held:false,occluded:false,confidence:.92}
 });
 return {version:'rift.anchor/1',mode:'plane',engine:'lk',source,reference:90,manual:[],frames}
}
function camera(spin=false){
 const frames=Array.from({length:360},(_,frame)=>{
  const a=(frame-90)*.0006,c=Math.cos(a),s=Math.sin(a);
  return {frame,r:[c,0,s,0,1,0,-s,0,c],t:spin?[0,0,0]:[-1.7*a,.3*a,-.8*a],
   f:spin?270:270+100*a,points:48,error:.2,confidence:.97}
 });
 const samples=spin?[]:Array.from({length:40},(_,i)=>[64+i%8*37,40+Math.floor(i/8)*35,.6+i/50]);
 return {version:'rift.camera/1',model:spin?'rotation':'perspective',lens:spin?'fixed':'auto',frames,samples,source,reference:90}
}
const input=(ui,x)=>ui.el('#anchorFile').setInputFiles({name:'fixture.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(x))});
const wait=ui=>ui.page.waitForFunction(()=>$('spInfo')?.textContent&&!$('spInfo').textContent.includes('正在'));
const binding=ui=>ui.evaluate(()=>Tracks.find(doc,trackUI.selection).source.anchor25);
const snapshot=ui=>ui.evaluate(()=>JSON.stringify(doc));
const set=async(ui,selector,n)=>ui.el(selector).fill(String(n));
async function points(ui,coords){
 const box=await ui.el('#spCanvas').boundingBox(),k=Math.min(box.width/384,box.height/216);
 for(const [u,v] of coords)await ui.page.mouse.click(box.x+box.width/2+(u-192)*k,box.y+box.height/2+(v-108)*k)
}
async function fixture(t,extra=false){
 const ui=await editor(t,1440,900);
 await ui.add(...(extra?['still.png','clock.mp4']:['clock.mp4']));
 await ui.evaluate(id=>{showAsset(id);$('startAsset').click()},extra?9:8);
 await ui.jump(90);await ui.click('#anchorAdd');
 await ui.el('#anchorText').fill('Side 42');await ui.key('Enter');
 return ui
}
const apply=async ui=>{await ui.click('#spApply');await ui.el('#spCanvas').waitFor({state:'detached'});await ui.evaluate(()=>previewFrames.ready())};
const ruler=[[80,63],[280,80],[288,146],[85,165]];

// Only an existing, explicitly camera-facing v3 project can still enter
// this compatibility path. Keep the real media and its binary offsets.
async function loadLegacyFacing(t,ui){
 const data=fs.readFileSync(await ui.save()),end=11+data.readUInt32LE(7);
 const meta=JSON.parse(data.subarray(11,end)),air=meta.doc.parts.find(p=>p.anchor25).anchor25.air;
 assert.equal(air.facing,false);assert.equal(air.card.v,1);
 delete air.card;air.facing=true;
 const bytes=Buffer.from(JSON.stringify(meta));
 data.writeUInt32LE(bytes.length,7);
 const dir=fs.mkdtempSync(join(tmpdir(),'rift-legacy-')),file=join(dir,'old.rift');
 t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(dir)});
 fs.writeFileSync(file,Buffer.concat([data.subarray(0,11),bytes,data.subarray(end)]));
 await ui.load(file);await ui.click('.clip.caption');await ui.jump(90)
}

test('贴墙与悬空草稿、不同镜头参数、锁、遮挡、双向切换和无损导出',async t=>{
 const ui=await fixture(t),{el,click,key,evaluate,page}=ui;
 await input(ui,track());await el('#anchorCalibrate').waitFor();
 const old=await snapshot(ui);
 await click('#anchorCalibrate');await wait(ui);
 assert.ok(await el('#spText').isChecked());assert.ok(await el('#spApply').isDisabled());
 await points(ui,[ruler[0],ruler[2],ruler[1],ruler[3]]);
 assert.ok(await el('#spApply').isDisabled());
 await click('#spReset');await points(ui,ruler);await set(ui,'#spRatio',2.5);
 await click('#spKeep');await click('#spCheck');await wait(ui);
 assert.doesNotMatch(await el('#spFrame').innerText(),/源帧 90\D/);
 await click('#spCancel');assert.equal(await snapshot(ui),old);
 await click('#anchorCalibrate');await wait(ui);await points(ui,ruler);
 await set(ui,'#spRatio',2.5);await set(ui,'#spAngle',-7);await set(ui,'#spSize',78);
 await apply(ui);const wall=await binding(ui);
 assert.equal(wall.v,3);assert.equal(wall.wall.angle,-7);assert.equal(wall.wall.ratio,2.5);
 await key('Control+z');assert.equal(await snapshot(ui),old);await key('Control+Shift+z');
 assert.deepEqual(await binding(ui),wall);
 await compare(ui,90);
 await input(ui,camera());await wait(ui);await points(ui,[[173,88]]);await set(ui,'#spDepth',.78);
 await click('#spCheck');await wait(ui);await click('#spPickZ');await wait(ui);
 assert.match(await el('#spFrame').innerText(),/源帧 90\D/);
 await points(ui,[[64,40]]);assert.equal(Number(await el('#spDepth').inputValue()),.6);
 await click('#spCancel');assert.deepEqual(await binding(ui),wall);
 await input(ui,camera());await wait(ui);await points(ui,[[173,88]]);await set(ui,'#spDepth',.78);
 assert.equal(await el('#spFacing').count(),0);await apply(ui);
 await loadLegacyFacing(t,ui);
 const air=await binding(ui);
 assert.ok(air.air.facing);assert.equal(air.air.depth,.78);
 assert.ok(Math.hypot(air.air.center[0]-173,air.air.center[1]-88)<.5);
 assert.deepEqual(air.wall,wall.wall);
 await click('#anchorPlane');assert.deepEqual(await binding(ui),{...air,mode:'plane'});
 await click('#anchorPin');assert.deepEqual(await binding(ui),air);
 await click('#anchorCover');await wait(ui);await points(ui,[[135,70],[173,77],[172,111],[138,108]]);
 await apply(ui);const covered=await binding(ui);
 assert.equal(covered.cover.length,1);assert.equal(covered.cover[0].frame,90);
 await click('#anchorCover');await wait(ui);await click('#spReset');await apply(ui);
 assert.deepEqual(await binding(ui),air);
 await key('Control+z');assert.deepEqual(await binding(ui),covered);
 await click('[data-lock="t"]');
 for(const id of ['anchorCamera','anchorPlane','anchorMove','anchorCover','anchorCalibrate'])assert.ok(await el('#'+id).isDisabled(),id);
 await click('[data-lock="t"]');
 const [d]=await Promise.all([page.waitForEvent('download'),click('#anchorSaveCamera')]);
 // The input file also serializes the reference rotation's -0 as JSON 0.
 assert.deepEqual(JSON.parse(fs.readFileSync(await d.path())),JSON.parse(JSON.stringify(camera())));
 const before=await evaluate(async()=>{await previewFrames.ready();return canvas.toDataURL()});
 await ui.load(await ui.save());await click('.clip.caption');await ui.jump(90);
 assert.deepEqual(await binding(ui),covered);
 assert.ok(before===await evaluate(()=>canvas.toDataURL()));
 await compare(ui,90);
 await click('#anchorLegacy');assert.deepEqual(await binding(ui),wall.base)
});

test('悬空先行，纯转动无距离，导入同源墙面不覆盖相机，素材删除撤销和重开',async t=>{
 const ui=await fixture(t,true),{click,el,evaluate,key}=ui;
 const initial=await snapshot(ui);
 await input(ui,camera(true));await wait(ui);
 assert.equal(await el('#spDepth').count(),0);assert.equal(await el('#spPickZ').count(),0);
 await click('#spCancel');assert.equal(await snapshot(ui),initial);
 await input(ui,camera());await wait(ui);await points(ui,[[178,110]]);await apply(ui);
 const first=await binding(ui);assert.equal(first.base,null);assert.equal(first.asset,9);
 await input(ui,track());await wait(ui);await points(ui,ruler);await apply(ui);
 const both=await binding(ui);assert.deepEqual(both.air,first.air);assert.equal(both.base.asset,9);
 await evaluate(()=>showAsset(8));await click('#removeAsset');
 const b=await binding(ui);assert.equal(b.asset,8);assert.equal(b.base.asset,8);
 await key('Control+z');assert.deepEqual(await binding(ui),both);await key('Control+Shift+z');
 await ui.load(await ui.save());await click('.clip.caption');await ui.jump(90);
 assert.deepEqual(await binding(ui),b);await click('#anchorPin');assert.deepEqual((await binding(ui)).air,first.air)
});

function fastTurn(){
 const c=camera();
 for(const v of c.frames){
  const a=.65*Math.sin((v.frame-90)*.16),s=Math.sin(a),d=Math.cos(a);
  v.r=[d,0,s,0,1,0,-s,0,d];v.t=[-.24*s,.04*s,.15*s];v.f=180
 }
 return c
}
test('急转新建仍固定，旧工程朝向、检查最斜帧、显式覆盖和动态模糊的开关、失败、撤销与无损成片',async t=>{
 const ui=await fixture(t),{el,click,key,evaluate}=ui;
 await input(ui,fastTurn());await wait(ui);
 assert.equal(await el('#spMotion').inputValue(),'65');
 assert.equal(await el('#spFacing').count(),0);await apply(ui);
 assert.equal((await binding(ui)).air.facing,false);
 await loadLegacyFacing(t,ui);
 const old=await snapshot(ui);
 await click('#anchorCamera');await wait(ui);
 assert.ok(await el('#spFacing').isChecked());
 await click('#spWorst');await wait(ui);
 assert.doesNotMatch(await el('#spFrame').innerText(),/源帧 90\D/);
 assert.match(await el('#spInfo').innerText(),/整段正对/);
 await click('#spFacing');await set(ui,'#spSize',105);
 assert.equal(await el('#spFacing').isChecked(),false);
 await set(ui,'#spMotion',201);assert.ok(await el('#spApply').isDisabled());
 assert.match(await el('#spInfo').innerText(),/200%/);
 await set(ui,'#spMotion',0);
 assert.equal(await el('#spStrength').inputValue(),'0');
 await click('#spCancel');assert.equal(await snapshot(ui),old);
 await click('#anchorCamera');await wait(ui);await set(ui,'#spMotion',0);await apply(ui);
 const off=await binding(ui);
 assert.ok(off.air.facing);assert.equal(off.air.blur??0,0);
 const pixels=()=>evaluate(async()=>{await previewFrames.ready();return canvas.toDataURL()});
 const first=await pixels();
 await click('#anchorCamera');await wait(ui);
 assert.equal(await el('#spMotion').inputValue(),'0');
 await evaluate(()=>{$('spStrength').value=110;$('spStrength').dispatchEvent(new Event('input'))});
 assert.equal(await el('#spMotion').inputValue(),'110');await apply(ui);
 const on=await binding(ui),after=await pixels();
 assert.equal(on.air.blur,110);
 assert.deepEqual(on,{...off,air:{...off.air,blur:110}});
 assert.ok(first!==after,'急转中的字面应该有动态模糊');
 await key('Control+z');assert.deepEqual(await binding(ui),off);assert.ok(first===await pixels());
 await key('Control+Shift+z');assert.deepEqual(await binding(ui),on);assert.ok(after===await pixels());
 await click('[data-lock="t"]');assert.ok(await el('#anchorCamera').isDisabled());await click('[data-lock="t"]');
 await ui.load(await ui.save());await click('.clip.caption');await ui.jump(90);
 assert.deepEqual(await binding(ui),on);assert.ok(after===await pixels());
 await compare(ui,90)
});

test('贴墙整段检查仅更改一个墙面尺寸，取消、两模式独立强度、撤销和保存重开',async t=>{
 const ui=await fixture(t),{click,el,key}=ui;
 const tr=track();
 for(const p of tr.frames){
  const x=15*Math.sin((p.frame-90)*.3);
  p.corners=[[59+x,28],[289+x,81],[289+x,128],[59+x,190]];
  p.matrix=A.matrix(p.corners)
 }
 await input(ui,tr);await el('#anchorCalibrate').waitFor();
 const old=await snapshot(ui);
 const setup=async()=>{
  await click('#anchorCalibrate');await wait(ui);
  await points(ui,tr.frames[90].corners);
  await set(ui,'#spRatio',2);await set(ui,'#spMotion',90);
  assert.ok(await el('#spReduce').isEnabled());
  await click('#spReduce');await wait(ui);
  assert.ok(await el('#spReduce').isDisabled());
  const size=Number(await el('#spSize').inputValue());assert.ok(size>0&&size<100)
 };
 await setup();await click('#spCancel');assert.equal(await snapshot(ui),old);
 await setup();await apply(ui);const wall=await binding(ui);
 assert.equal(wall.wall.blur,90);
 assert.ok(A.spatial.distortion(wall).taper<=1.5);
 await key('Control+z');assert.equal(await snapshot(ui),old);
 await key('Control+Shift+z');assert.deepEqual(await binding(ui),wall);
 await compare(ui,90);
 await input(ui,camera());await wait(ui);await set(ui,'#spMotion',25);await apply(ui);
 const both=await binding(ui);
 assert.equal(both.air.blur,25);assert.deepEqual(both.wall,wall.wall);
 await click('#anchorPlane');await click('#anchorCalibrate');await wait(ui);
 assert.equal(await el('#spMotion').inputValue(),'90');
 await set(ui,'#spMotion',0);await apply(ui);
 const noWallBlur=await binding(ui);
 assert.equal(noWallBlur.wall.blur,0);assert.deepEqual(noWallBlur.air,both.air);
 await ui.load(await ui.save());await click('.clip.caption');await ui.jump(90);
 assert.deepEqual(await binding(ui),noWallBlur)
});

const value=async(ui,id)=>Number(await ui.el('#'+id).inputValue());
const fields=async(ui,kv)=>{for(const [id,n] of Object.entries(kv))await set(ui,'#'+id,n)};
const anchored=ui=>ui.evaluate(()=>Tracks.items(doc,false).filter(p=>p.source.anchor25).map(p=>({
 title:p.source.title,lane:p.lane,b:p.source.anchor25,box:AnchorRender.bounds(g,p,pool)
})));
async function dragHandle(ui,offset,delta){
 const box=await ui.el('#spCanvas').boundingBox(),k=box.width/1080;
 const x=box.x+box.width/2+offset[0]*k,y=box.y+box.height/2+offset[1]*k;
 await ui.page.mouse.move(x,y);await ui.page.mouse.down();
 await ui.page.mouse.move(x+delta[0]*k,y+delta[1]*k,{steps:4});await ui.page.mouse.up()
}
test('三轴、旋转环、旋转中心、数值和比例锁在同一草稿内编辑，失败取消不写入',async t=>{
 const ui=await fixture(t),{click,el,key}=ui;
 const old=await snapshot(ui);
 await input(ui,camera());await wait(ui);
 assert.equal(await value(ui,'spX'),0);
 await dragHandle(ui,[100,0],[27,12]);
 assert.ok(await value(ui,'spX')>.03);assert.equal(await value(ui,'spY'),0);
 await fields(ui,{spX:0});
 await dragHandle(ui,[0,81],[-8,-20]);assert.ok(await value(ui,'spY')<-.02);
 await fields(ui,{spY:0});
 await dragHandle(ui,[-62,53],[-18,16]);assert.ok(await value(ui,'spZ')>1.02);
 await fields(ui,{spZ:1});
 await click('#spRotate');
 // The edge-on Y ring and its label must not steal hits from the Z ring.
 await dragHandle(ui,[79,0],[0,23]);
 assert.ok(Math.abs(await value(ui,'spAngle'))>8);
 assert.equal(await value(ui,'spPitch'),0);assert.equal(await value(ui,'spYaw'),0);
 await click('#spZero');assert.equal(await value(ui,'spAngle'),0);
 await click('#spPivot');await dragHandle(ui,[0,0],[32,-11]);
 assert.ok(await value(ui,'spPivotX')>50);assert.ok(await value(ui,'spPivotY')<50);
 await click('#spCenter');assert.equal(await value(ui,'spPivotX'),50);
 await fields(ui,{spX:-.14,spY:.03,spZ:1.23,spWidth:125});
 assert.equal(await value(ui,'spSize'),125);
 await click('#spLockRatio');await fields(ui,{spSize:80});assert.equal(await value(ui,'spWidth'),125);
 await click('#spSuggest');
 const suggested=await value(ui,'spYaw');assert.ok(Math.abs(suggested)>1);
 await click('#spCheck');await wait(ui);
 assert.equal(await value(ui,'spYaw'),suggested);assert.equal(await value(ui,'spWidth'),125);
 await set(ui,'#spZ',0);assert.ok(await el('#spApply').isDisabled());
 await click('#spCancel');assert.equal(await snapshot(ui),old);
 await input(ui,camera());await wait(ui);
 await click('#spLockRatio');
 await fields(ui,{spX:-.14,spY:.03,spZ:1.23,spWidth:125,spSize:80,spPitch:23,spYaw:-38,spAngle:3});
 await apply(ui);
 const saved=await binding(ui);
 assert.equal(saved.air.card.lock,false);assert.equal(saved.air.card.wide,125/80);
 const D=A.spatial.card;
 const same=(a,b)=>a.forEach((v,i)=>assert.ok(Math.abs(v-b[i])<1e-7));
 same(D.position(saved.air),[-.14,.03,1.23]);
 await click('#anchorCamera');await wait(ui);
 assert.equal(await value(ui,'spWidth'),125);assert.equal(await value(ui,'spSize'),80);
 await fields(ui,{spPivotX:115,spPivotY:-28});
 await apply(ui);const shifted=await binding(ui);
 assert.deepEqual(shifted.air.card.pivot,[1.15,-.28]);
 for(const n of [0,90,170,359])same(A.sample(saved,n).corners.flat(),A.sample(shifted,n).corners.flat());
 await key('Control+z');assert.deepEqual(await binding(ui),saved);
 await key('Control+Shift+z');assert.deepEqual(await binding(ui),shifted);
 await ui.load(await ui.save());await click('.clip.caption');await ui.jump(90);
 assert.deepEqual(await binding(ui),shifted);await compare(ui,90)
});

test('新建四个字面复用一个镜头，不串改位置、朝向或文字，保存重开与无损输出一致',async t=>{
 const ui=await fixture(t),{click,el,key}=ui;
 const angles=[[12,-28,4],[-22,32,15],[45,-55,3],[0,75,-27]];
 for(const [i,[spPitch,spYaw,spAngle]] of angles.entries()){
  const before=await anchored(ui);
  if(!i){await input(ui,camera());await wait(ui)}
  else{
   await click('.clip.vid');await ui.jump(90);await click('#anchorAdd');
   await el('#anchorText').fill('Text '+i);await key('Enter');await click('#anchorReuse');await wait(ui);
   assert.ok(await el('#spOthers').isChecked());await click('#spOthers');await click('#spOthers')
  }
  assert.equal(await el('#spFacing').count(),0);
  await fields(ui,{spX:i%2?.23:-.23,spY:i<2?-.16:.16,spZ:.85+.16*i,spPitch,spYaw,spAngle,spMotion:30+i});
  if(!i)await fields(ui,{spSize:56});
  else assert.equal(await value(ui,'spSize'),56);
  await apply(ui);
  const after=await anchored(ui);
  assert.equal(after.length,i+1);
  assert.deepEqual(after.slice(0,i),before);
  const {air}=after[i].b;
  assert.equal(air.facing,false);assert.deepEqual(air.camera,after[0].b.air.camera);
  assert.deepEqual([air.card.pitch,air.card.yaw,air.angle],angles[i]);assert.equal(air.blur,30+i)
 }
 const all=await anchored(ui);
 assert.equal(new Set(all.map(p=>p.lane)).size,4);
 const xyz=p=>A.spatial.card.position(p.b.air).map(v=>v.toFixed(5)).join(',');
 assert.equal(new Set(all.map(xyz)).size,4);
 await el('#anchorText').fill('NEW WORD');await key('Enter');
 const edited=await anchored(ui);
 assert.ok(edited[3].box.w>all[3].box.w);
 assert.deepEqual(edited.map(p=>p.b),all.map(p=>p.b));
 await key('Control+z');assert.deepEqual(await anchored(ui),all);
 await click('[data-lock="t4"]');assert.ok(await el('#anchorCamera').isDisabled());
 await click('[data-lock="t4"]');
 await ui.load(await ui.save());await ui.jump(90);assert.deepEqual(await anchored(ui),all);
 await compare(ui,159)
});

test('可见的极斜角、恰好侧面、背面与镜头裁切均可应用和重开',async t=>{
 const ui=await fixture(t),{click,el,evaluate}=ui;
 await input(ui,camera());await wait(ui);
 let edge;
 for(const [i,yaw] of [89.99999,90,164,-70].entries()){
  if(i){await click('#anchorCamera');await wait(ui)}
  await fields(ui,{spYaw:yaw,spMotion:0});
  if(i===3)await fields(ui,{spSize:1400});
  assert.ok(await el('#spApply').isEnabled());
  await apply(ui);
  const b=await binding(ui),pose=A.sample(b,90);
  assert.equal(b.air.card.yaw,yaw);
  if(i===1){
   assert.ok(!pose);assert.ok(await el('#anchorMove').isDisabled());
   edge=await evaluate(()=>canvas.toDataURL())
  }
  if(i>=2){
   assert.ok(i===2?pose.back:pose.clipped);
   assert.ok(edge!==await evaluate(()=>canvas.toDataURL()));
   await compare(ui,90)
  }
  await ui.load(await ui.save());await click('.clip.caption');await ui.jump(90);
  assert.deepEqual(await binding(ui),b)
 }
});

const waitFix=(ui,frame=90)=>ui.page.waitForFunction(t=>$('afCanvas')?.dataset.frame===String(t),frame);
const openFix=async (ui,frame=90)=>{await ui.click('#anchorCorrect');await waitFix(ui,frame)};
const closeFix=async (ui,id='#afApply')=>{
 await ui.click(id);await ui.el('#afCanvas').waitFor({state:'detached'});await ui.evaluate(()=>previewFrames.ready())
};
const fixPixels=ui=>ui.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve($('afCanvas').toDataURL()))));
const output=ui=>ui.evaluate(async()=>{await previewFrames.ready();return canvas.toDataURL()});
test('手动修正 · 贴墙画布、放大、键盘、过渡、删除、取消、锁、撤销及重开无损一致',async t=>{
 const ui=await fixture(t),{page,el,click,key,evaluate}=ui;
 await input(ui,track());await click('#anchorCalibrate');await wait(ui);await points(ui,ruler);await apply(ui);
 const old=await snapshot(ui),raw=await output(ui),wall=await binding(ui);
 await openFix(ui);
 assert.equal(await el('#afLens').count(),0);assert.ok(await el('#afApply').isDisabled());
 await click('#afGuides');assert.ok(raw===await fixPixels(ui));
 const rect=await el('#afCanvas').boundingBox(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
 await page.mouse.move(x,y);await page.mouse.wheel(0,-100);
 await page.waitForFunction(()=>!!$('afCanvas'));
 await page.mouse.down();await page.mouse.move(x+rect.width/16,y-rect.height/16,{steps:4});await page.mouse.up();
 const dx=await value(ui,'af-dx'),dy=await value(ui,'af-dy');
 assert.ok(dx>0&&dy<0);await key('ArrowRight');await key('Shift+ArrowDown');
 assert.ok(Math.abs(await value(ui,'af-dx')-dx-1)<.001&&Math.abs(await value(ui,'af-dy')-dy-10)<.001);
 await click('#afFit');assert.ok(raw!==await fixPixels(ui));await click('#afCompare');assert.ok(raw===await fixPixels(ui));
 await click('#afCompare');await set(ui,'#af-scale',0);assert.ok(await el('#afApply').isDisabled());
 await set(ui,'#af-scale',100);await set(ui,'#af-radius',61);assert.ok(await el('#afApply').isDisabled());
 await fields(ui,{'af-dx':1550,'af-dy':-13.125,'af-radius':5});
 assert.ok(await el('#afApply').isDisabled());
 await set(ui,'#af-dx',2.75);
 assert.equal(await value(ui,'af-dy'),-13.125);assert.equal(await value(ui,'af-radius'),5);
 await click('#afNext');await waitFix(ui,91);await click('#afPrev');await waitFix(ui);
 assert.equal(await value(ui,'af-dx'),2.75);assert.equal(await value(ui,'af-dy'),-13.125);
 await closeFix(ui,'#afCancel');assert.equal(await snapshot(ui),old);assert.ok(await output(ui)===raw);
 await openFix(ui);
 await fields(ui,{'af-radius':3,'af-dx':12,'af-dy':-3.5,'af-roll':4.6,'af-scale':105});
 await click('#afNext');await waitFix(ui,91);assert.equal(await value(ui,'af-dx'),10.125);
 assert.ok(await el('#afDelete').isDisabled());await click('#afNext');await waitFix(ui,92);
 await click('#afZero');await click('#afBack');await waitFix(ui);
 assert.equal(await value(ui,'af-dx'),12);await click('#afForward');await waitFix(ui,92);
 assert.equal(await value(ui,'af-dx'),0);await click('#afDelete');
 assert.equal(await value(ui,'af-dx'),6);await click('#afBack');await waitFix(ui);
 await click('#afGuides');const intended=await fixPixels(ui);
 await closeFix(ui);assert.ok(intended===await output(ui));assert.ok(intended!==raw);
 const edited=await binding(ui);
 assert.deepEqual(edited.wall.fix,{v:1,keys:[{frame:90,radius:3,dx:12,dy:-3.5,roll:4.6,scale:105}]});
 assert.deepEqual({...edited,wall:A.spatial.correction.replace(edited.wall,'fix')},wall);
 assert.equal(await evaluate(()=>document.querySelectorAll('.clip.caption .anchor-key').length),1);
 await key('Control+z');assert.equal(await snapshot(ui),old);
 await key('Control+Shift+z');assert.deepEqual(await binding(ui),edited);
 await click('[data-lock="t"]');assert.ok(await el('#anchorCorrect').isDisabled());await click('[data-lock="t"]');
 await ui.load(await ui.save());await click('.clip.caption');await ui.jump(90);
 assert.deepEqual(await binding(ui),edited);assert.ok(intended===await output(ui));await compare(ui,90);
 await openFix(ui);await click('#afClear');await closeFix(ui);
 assert.deepEqual(await binding(ui),wall);assert.ok(raw===await output(ui))
});

test('手动修正 · 单层与镜头作用域独立，同机位复用、整批撤销、失效保护及原始相机导出',async t=>{
 const ui=await fixture(t),{page,el,click,key,evaluate}=ui;
 await input(ui,camera());await wait(ui);await fields(ui,{spYaw:55,spPitch:25});await apply(ui);
 const before=await binding(ui),original=await output(ui);
 await openFix(ui);
 await set(ui,'#af-dx',-4.25);await click('#afLens');await fields(ui,{'af-roll':-1,'af-yaw':1.3,'af-pitch':.8});
 await click('#afLocal');assert.equal(await value(ui,'af-dx'),-4.25);
 await key('Escape');assert.deepEqual(await binding(ui),before);assert.ok(original===await output(ui));
 await openFix(ui);await set(ui,'#af-dx',-4.25);
 await click('#afLens');await fields(ui,{'af-roll':-1,'af-yaw':1.3,'af-pitch':.8});await closeFix(ui);
 const first=await binding(ui);
 assert.deepEqual(first.air.camera,before.air.camera);assert.deepEqual(first.air.card,before.air.card);
 await click('.clip.vid');await ui.jump(90);await click('#anchorAdd');await click('#anchorReuse');await wait(ui);
 await fields(ui,{spYaw:-48,spX:.26,spY:-.07});await apply(ui);
 const second=await binding(ui);
 assert.deepEqual(second.air.lensFix,first.air.lensFix);assert.ok(!Object.hasOwn(second.air,'fix'));
 const old=await anchored(ui),oldPixels=await output(ui);
 await click('[data-lock="t"]');await openFix(ui);assert.ok(await el('#afLens').isDisabled());
 await closeFix(ui,'#afCancel');await click('[data-lock="t"]');
 await openFix(ui);await click('#afLens');await set(ui,'#af-dx',9);
 await evaluate(()=>{doc.lock.t=true});await closeFix(ui);await evaluate(()=>{doc.lock.t=false});
 assert.deepEqual(await anchored(ui),old);
 await openFix(ui);await click('#afLens');await fields(ui,{'af-dx':9,'af-yaw':2,'af-scale':93});
 await click('#afLocal');await set(ui,'#af-dy',7);await click('#afGuides');
 const picture=await fixPixels(ui);await closeFix(ui);assert.ok(picture===await output(ui));assert.ok(oldPixels!==picture);
 const edited=await anchored(ui),[one,two]=edited.map(p=>p.b.air);
 assert.deepEqual(one.fix,first.air.fix);assert.equal(two.fix.keys[0].dy,7);
 assert.deepEqual(one.lensFix,two.lensFix);assert.equal(one.lensFix.keys[0].dx,9);
 for(const [i,{b}] of edited.entries()){
  const {fix,lensFix,...props}=b.air,{fix:prev,lensFix:parent,...expected}=old[i].b.air;
  assert.deepEqual(props,expected)
 }
 await key('Control+z');assert.deepEqual(await anchored(ui),old);
 await key('Control+Shift+z');assert.deepEqual(await anchored(ui),edited);
 const [download]=await Promise.all([page.waitForEvent('download'),click('#anchorSaveCamera')]);
 assert.deepEqual(JSON.parse(fs.readFileSync(await download.path())),before.air.camera);
 await ui.load(await ui.save());await ui.jump(90);assert.deepEqual(await anchored(ui),edited);
 assert.ok(picture===await output(ui));await compare(ui,90);
 await click('[data-lane="t2"] .clip.caption');await ui.jump(90);
 await openFix(ui);await click('#afDelete');await closeFix(ui);
 const restored=await anchored(ui);assert.deepEqual(restored[0],edited[0]);assert.ok(!restored[1].b.air.fix);
 assert.deepEqual(restored[1].b.air.lensFix,one.lensFix)
});

test('手动修正 · 慢放、反向与跳转命中同一源帧，连续快速切帧不残留旧画面',async t=>{
 const ui=await fixture(t),{el,evaluate,click}=ui;
 await input(ui,camera());await wait(ui);await apply(ui);
 await evaluate(()=>{
  const c=picture().c;
  c.time={v:1,spans:[TimeMap.segment(0,180,45,135),TimeMap.segment(180,360,135,45)]};
  if(c.d!==360||!TimeMap.valid(c,pool[c.asset],false))throw Error('变速夹具无效');
  render()
 });
 await ui.jump(90);const original=await output(ui);
 await openFix(ui);await set(ui,'#af-dx',8.5);await click('#afNext');await waitFix(ui,91);
 assert.equal(await value(ui,'af-dx'),8.5);assert.ok(await el('#afDelete').isEnabled());
 await click('#afNext');await waitFix(ui,92);assert.equal(await value(ui,'af-dx'),0);
 await click('#afForward');await waitFix(ui,268);
 assert.equal(await value(ui,'af-dx'),8.5);assert.match(await el('#afFrame').innerText(),/源帧 90$/);
 await evaluate(()=>{
  for(const n of [0,271,60,311,174,133,269]){
   $('afSeek').value=n;$('afSeek').dispatchEvent(new Event('input'))
  }
 });
 await waitFix(ui,269);await click('#afGuides');
 const final=await fixPixels(ui);
 assert.equal(await value(ui,'af-dx'),8.5);
 await closeFix(ui);
 assert.equal(await evaluate(()=>f),90);assert.ok(original!==await output(ui));
 await ui.jump(269);assert.ok(final===await output(ui));
 const b=await binding(ui);assert.equal(b.air.fix.keys.length,1);assert.equal(b.air.fix.keys[0].frame,90);
 await openFix(ui,269);await click('#afDelete');await closeFix(ui);
 await ui.jump(90);assert.ok(original===await output(ui))
});
