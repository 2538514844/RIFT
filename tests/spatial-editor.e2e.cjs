const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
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
 await click('#spFacing');await apply(ui);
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
