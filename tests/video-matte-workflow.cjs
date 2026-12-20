const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {write,name,w,h,image}=require('./tracking-card.cjs');
const {compare}=require('./offline-check.cjs');
const VM=require('../ui/src/video-matte.js');

// Compare the contours produced by the actual embedded models with the
// authored silhouette at each native timestamp, including background pixels.
function fit(track,n){
 const {runs}=VM.region(track,n),alpha=image(n).alpha;
 const pixels=new Uint8Array(track.w*track.h);
 for(let i=0;i<runs.length;i+=2)pixels.fill(1,runs[i],runs[i]+runs[i+1]);
 let hit=0,union=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=Math.floor((x+.5)*track.w/w),v=Math.floor((y+.5)*track.h/h);
  const found=pixels[v*track.w+u],expected=alpha[y*w+x];
  if(found&&expected)hit++;
  if(found||expected)union++
 }
 return hit/union
}
test('离线逐帧跟踪 · 轮廓贴合、区间、隐藏、撤销、重开与无损导出',async t=>{
 const ui=await editor(t,1480,940);
 const {add,click,el,jump,evaluate,page,key,save,load}=ui;
 const remote=[];
 page.on('request',req=>{if(/^https?:/.test(req.url()))remote.push(req.url())});
 write();await add(name);await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await jump(18);await click('#maskBox');
 await page.waitForFunction(()=>$('penHint').textContent.includes('图割'));
 const b=await el('#penCanvas').boundingBox();
 await page.mouse.move(b.x+.34*b.width,b.y+.04*b.height);await page.mouse.down();
 await page.mouse.move(b.x+.66*b.width,b.y+.97*b.height,{steps:8});await page.mouse.up();
 await click('#penApply');
 const before=await evaluate(()=>doc);
 await click('#videoTrack');await click('#trackCancel');assert.deepEqual(await evaluate(()=>doc),before);
 await el('#trackDirection').selectOption('earlier');await el('#videoRange').selectOption('15');
 await click('#videoTrack');
 await page.waitForFunction(()=>!$('trackApply').disabled||$('trackHint').textContent.includes('未修改'),null,{timeout:180000});
 assert.equal(await el('#trackApply').isDisabled(),false,await el('#trackHint').innerText());
 assert.deepEqual(await evaluate(()=>doc),before);
 t.diagnostic(await el('#videoHint').innerText());await click('#trackApply');
 const track=await evaluate(()=>doc.clips[0].mask.track);
 assert.ok(VM.valid(track));assert.equal(track.samples.at(-1)[1],'anchor');
 assert.deepEqual(track.samples.map(s=>s[0]),Array.from({length:16},(_,i)=>6+2*i));
 for(const n of [6,16,26,36]){
  const score=fit(track,n);t.diagnostic('源帧 '+n+' IoU '+score.toFixed(3));assert.ok(score>.7)
 }
 assert.deepEqual(VM.region(track,4).runs,[]);assert.deepEqual(VM.region(track,38).runs,[]);
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),before);await key('Control+Shift+z');
 await jump(10);await click('#hideFrame');
 const hidden=await evaluate(()=>doc.clips[0].mask.track);
 assert.deepEqual(VM.at(hidden,20),[20,'hidden',0,'']);
 assert.deepEqual(VM.at(hidden,22),VM.at(track,22));
 await click('#leaveMask');const saved=await save();
 await page.reload();await load(saved);
 assert.deepEqual(await evaluate(()=>doc.clips[0].mask.track),hidden);
 await compare(ui,10);await compare(ui,11);
 assert.deepEqual(remote,[])
});
