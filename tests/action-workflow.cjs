// Standalone test on the two encoded scenes shared with mix-workflow.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {editor}=require('./browser.cjs');
const {clips,generate}=require('./mix-media.cjs');
const {file}=require('./fixtures.cjs');
const {metrics}=require('./subject-card.cjs');
const {shot,compare}=require('./offline-check.cjs');

// Reference tracing in the native 960 by 540 picture at the hit frame.
const outline=[[413,68],[547,68],[547,176],[558,186],[558,202],[598,202],[598,332],[560,332],
 [560,359],[548,359],[548,434],[556,446],[556,478],[486,478],[486,359],[474,359],[474,478],
 [404,478],[404,446],[412,434],[412,359],[400,359],[400,332],[362,332],[362,202],[402,202],[402,186],[413,176]];
function reference(w,h){
 const result=new Uint8Array(w*h);
 for(let i=0;i<w*h;i++){
  const x=(i%w+.5)/w*960,y=(Math.floor(i/w)+.5)/h*540;
  for(let k=0;k<outline.length;k++){
   const [u,v]=outline[k],[p,q]=outline[(k+1)%outline.length];
   if((v>y)!==(q>y)&&x<(p-u)*(y-v)/(q-v)+u)result[i]^=1
  }
 }
 return result
}
test('两段 60 fps 对战视频一键选择，运动候选、定格、非中心、撤销、取消与真导出',async t=>{
 if(!clips.every(n=>fs.existsSync(file(n))))await generate();
 const ui=await editor(t,1510,960);
 const {page,add,el,click,jump,evaluate,save,load,key}=ui;
 const remote=[];page.on('request',req=>{if(/^https?:/.test(req.url()))remote.push(req.url())});
 await add(...clips);
 async function select(){
  await click('#maskAuto');
  await page.waitForFunction(()=>!$('penApply').disabled||$('penHint').textContent.includes('可拖框'),null,{timeout:35000});
  assert.equal(await el('#penApply').isDisabled(),false,await el('#penHint').innerText())
 }
 for(const i of [0,1]){
  const id=i+8;
  await click('[data-asset="'+id+'"] .asset-info');await click('#startAsset');await jump(36);
  const old=await evaluate(()=>doc);
  await click('#maskAuto');await page.waitForFunction(()=>$('penHint').textContent.includes('相邻帧'));
  await click('#penCancel');assert.deepEqual(await evaluate(()=>doc),old);
  await select();
  assert.match(await el('#penOther').innerText(),/换成整图/);
  if(!i)await shot(ui,'#dialog','a6-dialog');
  await click('#penOther');assert.match(await el('#penOther').innerText(),/换成运动/);
  await click('#penUndo');assert.match(await el('#penOther').innerText(),/换成整图/);
  await click('#penApply');
  const r=await evaluate(()=>doc.clips[0].mask.region);
  const {iou,selected}=metrics(r,reference(r.w,r.h));
  t.diagnostic(clips[i]+' 自动选区 IoU '+iou.toFixed(4));
  assert.ok(iou>.90);
  assert.equal(selected[Math.floor(.45*r.h)*r.w+Math.floor(.5*r.w)],1);
  await click('#leaveMask');await compare(ui,36);
  const path=await save(),expected=await evaluate(()=>doc);await page.reload();await load(path);
  assert.deepEqual(await evaluate(()=>doc),expected);
  await key('Escape');await jump(14);await select();await click('#penApply');
  const off=await evaluate(()=>doc.clips[0].mask.region);
  const mask=metrics(off,new Uint8Array(off.w*off.h)).selected;
  const sum=mask.reduce((s,v,j)=>s+v*(j%off.w+.5),0);
  const x=sum/mask.reduce((s,v)=>s+v,0)/off.w*960;
  t.diagnostic('偏心选区 X '+x.toFixed(1));assert.ok(Math.abs(x-(i?541:419))<55);
  await click('#leaveMask')
 }
 await jump(36);await click('#freezeFrame');
 const target=await evaluate(()=>trackUI.selection.lane);
 await evaluate(()=>$('subjectNet').remove());
 await select();await click('#penApply');
 const matte=await evaluate(lane=>doc.parts.find(p=>p.lane===lane).mask.region,target);
 assert.ok(metrics(matte,reference(matte.w,matte.h)).iou>.90);
 assert.deepEqual(remote,[])
});
