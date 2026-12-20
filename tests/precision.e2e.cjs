const test=require('node:test');
const assert=require('node:assert/strict');
const {editor}=require('./browser.cjs');
const {write,name}=require('./tracking-card.cjs');

// Simulate the documented bridge to fault-inject missing rows and stale IDs.
// Real GPU inference and project export are covered separately by HostCheck.
async function fixture(t){
 const ui=await editor(t,1280,790);
 const {page,add,click,el,jump,evaluate}=ui;
 await page.addInitScript(()=>{
  window.riftLocal=1;
  window.jobs=[];
  const target=new EventTarget();
  window.chrome.webview=target;
  target.postMessageWithAdditionalObjects=(m,files)=>{
   if(!(files[0] instanceof File)||files[0].size!==m.size)throw Error('原片未收到');
   window.jobs.push({id:m.id,cfg:JSON.parse(m.config),bytes:m.size})
  };
  target.postMessage=m=>{if(m.op==='cancel')window.jobs.find(j=>j.id===m.id).cancel=true};
  window.emitResult=(id,reason='')=>{
   const job=window.jobs.find(j=>j.id===id);
   const {w,h,first,last,origin}=job.cfg;
   const send=(type,data)=>target.dispatchEvent(new MessageEvent('message',{data:{id,type,data}}));
   const event=msg=>send('event',JSON.stringify(msg));
   if(reason==='failure'){send('error','分析器加载失败');return}
   const data=new Uint8Array(w*h);data.fill(255,66*w,152*w);data[0]=111;
   const code=VideoMatte.packAlpha(data);
   data.fill(255,24*w,66*w);
   const inclusive=VideoMatte.packAlpha(data);
   event({preview:[origin,'anchor',100,code],progress:.1});
   for(let i=first;i<=last;i++)if(i!==origin||reason!=='missing'){
    event({sample:[i,i===origin?'anchor':i===31?'review':'auto',i===origin?100:70,code],
      ...(reason==='part'&&i===origin?{inclusive}:{})})
   }
   event({report:{device:'TEST',seconds:4}});send('exit',null)
  }
 });
 await page.reload();
 write();await add(name);await click('[data-asset="8"] .asset-info');await click('#startAsset');
 await evaluate(()=>{doc.clips[0].sourceIn=14;doc.clips[0].d=9;render()});
 await jump(4);
 async function draw(n,point=false){
  await page.waitForFunction(n=>$('precisionCanvas')?.dataset.frame===String(n),n);
  const a=await el('#precisionCanvas').boundingBox();
  assert.ok(a.width>480&&Math.abs(a.width/a.height-16/9)<.02);
  await page.mouse.move(a.x+a.width*(point?.5:.8),a.y+a.height*(point?.5:.9));
  await page.mouse.down();
  if(!point)await page.mouse.move(a.x+a.width*.15,a.y+a.height*.1,{steps:5});
  await page.mouse.up()
 }
 return {...ui,draw}
}
test('原片交互 · 反向拖框、补框、单击、边界、撤回补框与一次提交',async t=>{
 const {draw,click,el,page,evaluate,key}=await fixture(t);
 const original=await evaluate(()=>doc);
 await click('#precisionOpen');await draw(36);
 assert.deepEqual(await evaluate(()=>window.jobs[0].cfg),{
  w:384,h:216,fps:60,nativeFrames:72,first:28,last:45,origin:36,box:[58,22,307,194]
 });
 await click('#precisionBack');await evaluate(()=>emitResult(1));await click('#precisionDock');
 await click('#precisionNext');
 await page.waitForFunction(()=>$('precisionCanvas').dataset.frame==='31');
 await click('#precisionAdd');await click('#precisionReturn');
 await click('#precisionAdd');await draw(31,true);
 const next=await evaluate(()=>window.jobs[1].cfg);
 assert.equal(next.first,28);assert.equal(next.last,35);assert.deepEqual(next.point,[192,108]);
 await evaluate(()=>emitResult(2));
 assert.equal(await el('#precisionReturn').innerText(),'撤回补框');
 await click('#precisionReturn');
 assert.equal(await el('#precisionReturn').isVisible(),false);
 assert.match(await el('#precisionAt').innerText(),/待复核/);
 await click('#precisionAdd');await draw(31,true);
 assert.deepEqual(await evaluate(()=>window.jobs[2].cfg),next);
 await evaluate(()=>emitResult(3));
 await el('#precisionSeek').fill('33');await click('#precisionAdd');await draw(33);
 const third=await evaluate(()=>window.jobs[3].cfg);
 assert.equal(third.first,32);assert.equal(third.last,35);
 await evaluate(()=>emitResult(4));
 assert.deepEqual(await evaluate(()=>doc),original);
 await click('#precisionGo');
 const result=await evaluate(()=>doc.parts.at(-1).mask.track);
 assert.equal(result.v,3);
 assert.deepEqual(result.samples.filter(s=>s[1]==='anchor').map(s=>s[0]),[31,33,36]);
 assert.equal(result.samples.length,18);
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),original)
});
test('原片交互 · 播放和跟随放大，保留独立物件无需重算，工程只保存选中版本',async t=>{
 const {draw,click,evaluate,el,page,key}=await fixture(t);
 await click('#precisionOpen');await draw(36);await evaluate(()=>emitResult(1,'part'));
 await click('#precisionPlay');
 await page.waitForFunction(()=>Number($('precisionCanvas').dataset.frame)>36);
 await page.waitForFunction(()=>$('precisionPlay').textContent==='播放');
 assert.equal(await el('#precisionSeek').inputValue(),'45');
 await el('#precisionSeek').fill('36');
 await page.waitForFunction(()=>$('precisionCanvas').dataset.frame==='36');
 await click('#precisionZoom');
 assert.equal(await el('#precisionZoom').innerText(),'2×');
 const before=await evaluate(()=>$('precisionCanvas').toDataURL());
 await click('#precisionInclude');
 assert.notEqual(await evaluate(()=>$('precisionCanvas').toDataURL()),before);
 await click('#precisionAdd');await click('#precisionReturn');
 assert.equal(await el('#precisionInclude').isChecked(),true);
 assert.equal(await evaluate(()=>jobs.length),1);
 await click('#precisionGo');
 assert.deepEqual(await evaluate(()=>{
  const t=doc.parts.at(-1).mask.track;
  return [36,37].map(n=>VideoMatte.alphaInto(VideoMatte.region(t,n),new Uint8Array(t.w*t.h))[32*t.w])
 }),[255,0]);
 await key('Control+z')
});
test('原片交互 · 原地改入点拒绝提交，打开另一工程即终止后台分析',async t=>{
 const {draw,click,evaluate,el}=await fixture(t);
 await click('#precisionOpen');await draw(36);await click('#precisionBack');
 await evaluate(()=>{doc.clips[0].sourceIn=11;emitResult(1)});
 await click('#precisionDock');await click('#precisionGo');
 assert.match(await el('#toast').innerText(),/改动/);
 assert.equal(await evaluate(()=>doc.parts?.length||0),0);
 await click('#precisionCancel');
 await click('#precisionOpen');await draw(30);await click('#precisionBack');
 await evaluate(()=>{newDoc(seed(),[],270);emitResult(2)});
 assert.equal(await evaluate(()=>jobs[1].cancel),true);
 assert.equal(await el('#precisionDock').count(),0);
 assert.deepEqual(await evaluate(()=>doc),await evaluate(()=>seed()))
});
test('原片交互 · 取消、晚到、失败、缺帧及背景剪辑冲突不提交',async t=>{
 const {click,draw,evaluate,el,key}=await fixture(t);
 const original=await evaluate(()=>doc);
 await click('#precisionOpen');await draw(36);await key('Escape');
 assert.equal(await evaluate(()=>jobs[0].cancel),true);
 await click('#precisionOpen');await draw(36);
 await evaluate(()=>{emitResult(1);emitResult(2,'failure')});
 assert.match(await el('#precisionStatus').innerText(),/加载失败/);
 await draw(36);await evaluate(()=>emitResult(3,'missing'));
 assert.match(await el('#precisionStatus').innerText(),/未完成/);
 assert.equal(await el('#precisionGo').isVisible(),false);
 assert.deepEqual(await evaluate(()=>doc),original);
 await draw(36);await click('#precisionBack');
 await evaluate(()=>{mutate(()=>{doc.clips[0]={...doc.clips[0],sourceIn:13}},'v');emitResult(4)});
 const edited=await evaluate(()=>doc);
 await click('#precisionDock');await click('#precisionGo');
 assert.match(await el('#toast').innerText(),/改动/);
 await click('#precisionCancel');
 assert.deepEqual(await evaluate(()=>doc),edited);
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),original)
});
