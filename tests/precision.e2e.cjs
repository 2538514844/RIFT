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
  target.postMessage=m=>{
   // Reopened projects pass a Blob by chunks rather than a File by reference.
   if(m.op==='begin')window.jobs.push({id:m.id,cfg:JSON.parse(m.config),bytes:m.size,blob:true});
   if(m.op==='cancel')window.jobs.find(j=>j.id===m.id).cancel=true
  };
  window.emitResult=(id,reason='')=>{
   const job=window.jobs.find(j=>j.id===id);
   const {w,h,first,last,origin}=job.cfg;
   const send=(type,data)=>target.dispatchEvent(new MessageEvent('message',{data:{id,type,data}}));
   const event=msg=>send('event',JSON.stringify(msg));
   if(job.cfg.polish){
    for(const [n,...layers] of job.cfg.polish){
     event({polished:[n,{layers:layers.map(base=>({base}))}]})
    }
    event({report:{count:job.cfg.polish.length,seconds:.02}});send('exit',null);return
   }
   if(job.cfg.edit){
    const {mask,value}=job.cfg.edit;
    if(reason==='color-patch'){
     const color=new Uint8Array(w*h);color.fill(160);
     event({patch:[origin,mask,value,[VideoMatte.packAlpha(color),'','']]});
     event({report:{count:1,seconds:.02}});send('exit',null);return
    }
    let count=0;
    for(let n=first;n<=last;n++)if(n!==origin){event({patch:[n,mask,value]});count++}
    event({report:{count,seconds:.03}});send('exit',null);return
   }
   if(reason==='failure'){send('error','分析器加载失败');return}
   const data=new Uint8Array(w*h);data.fill(255,66*w,152*w);data[0]=111;
   const code=VideoMatte.packAlpha(data);
   data.fill(255,24*w,66*w);
   const inclusive=VideoMatte.packAlpha(data);
   event({preview:[origin,'anchor',100,code],progress:.1});
   for(let i=first;i<=last;i++)if(i!==origin||reason!=='missing'){
    if(job.cfg.edgeMode){
     const detail={layers:[{base:code}]};
     const edgeB={layers:[{base:code,auto:inclusive}],tint:[code,'','']};
     const b=job.cfg.edgeMode==='B';
     event({sample:[i,i===origin?'anchor':'auto',i===origin?100:75,b?inclusive:code],detail:b?edgeB:detail,
       ...(job.cfg.edgeMode==='AB'&&!(reason==='partial'&&i===origin)?{edgeB}:{})});
     continue
    }
    if(reason==='scene'){
     const region=new Uint8Array(w*h);region.fill(255,66*w,120*w);
     const scene=VideoMatte.packAlpha(region);
     region.fill(120,119*w,120*w);
     const auto=VideoMatte.packAlpha(region);
     const detail={layers:[{base:code,scene,auto}]};
     event({sample:[i,i===origin?'anchor':'auto',i===origin?100:75,auto],detail});
     continue
    }
    if(reason==='refine'||reason==='sparse'){
     const hand=new Uint8Array(w*h);hand.fill(255,24*w,66*w);
     const edge=new Uint8Array(w*h);edge.fill(255,66*w,151*w);edge[0]=111;
     const detail={layers:[{base:code,auto:VideoMatte.packAlpha(edge)},{base:VideoMatte.packAlpha(hand)}]};
     if(reason==='sparse'&&i!==38)detail.layers.pop();
     else edge.fill(255,24*w,66*w);
     event({sample:[i,i===origin?'anchor':'auto',i===origin?100:70,VideoMatte.packAlpha(edge)],detail});
     continue
    }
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
 async function drawLayered(){
  await click('#precisionOpen');
  await el('#precisionEdges').selectOption('');
  assert.equal(await el('#precisionEdges').inputValue(),'');
  await draw(36)
 }
 return {...ui,draw,drawLayered}
}
test('抠图 V1 · 新建默认只算 B，手工修正后双向传播并重开',async t=>{
 const {draw,click,el,page,evaluate,save,load}=await fixture(t);
 await click('#precisionOpen');
 assert.equal(await el('#precisionEdges').inputValue(),'B');
 await draw(36,true);
 assert.equal(await evaluate(()=>jobs[0].cfg.edgeMode),'B');
 await evaluate(()=>emitResult(1));await click('#precisionCancel');
 await click('#precisionOpen');await draw(36);
 assert.equal(await evaluate(()=>jobs[1].cfg.edgeMode),'B');
 await evaluate(()=>emitResult(2));
 assert.equal(await el('#precisionPair').isVisible(),false);
 await click('#rfAdvanced');
 assert.equal(await el('#rfDirection').inputValue(),'both');
 assert.equal(await el('#rfAuto').isChecked(),false);
 await click('[data-brush="keep"]');
 const rect=await el('#precisionCanvas').boundingBox();
 await page.mouse.click(rect.x+rect.width/2,rect.y+rect.height*180/216);
 await click('#rfPropagate');
 await page.waitForFunction(()=>jobs.length===3);
 assert.deepEqual(await evaluate(()=>{
  const {first,origin,last,edit,edgeMode}=jobs[2].cfg;
  return [first,origin,last,edit.mode,!!edgeMode]
 }),[28,36,45,'propagate',false]);
 await evaluate(()=>emitResult(3));
 await click('#precisionGo');await el('#precisionView').waitFor({state:'detached'});
 const track=await evaluate(()=>doc.parts.at(-1).mask.track);
 assert.deepEqual(await evaluate(()=>{
  const t=doc.parts.at(-1).mask.track;
  return [35,36,37].map(n=>MatteRecipe.decode(t,VideoMatte.at(t,n)[3])[180*t.w+192])
 }),[255,255,255]);
 const file=await save();await page.reload();await load(file);
 assert.deepEqual(await evaluate(()=>doc.parts.at(-1).mask.track),track)
});
test('边缘对比 · 同帧切换只分析一次，独立强度，保留 B 的颜色，撤销和重开',async t=>{
 const {draw,click,el,page,evaluate,save,load,key}=await fixture(t);
 const original=await evaluate(()=>doc);
 await click('#precisionOpen');
 assert.equal(await el('#precisionEdges').inputValue(),'B');
 await el('#precisionEdges').selectOption('AB');
 await draw(36);
 assert.equal(await evaluate(()=>jobs[0].cfg.edgeMode),'AB');
 await evaluate(()=>emitResult(1));
 await click('#precisionRight');
 await page.waitForFunction(()=>$('precisionCanvas').dataset.frame==='37');
 await el('#precisionMode').selectOption('alpha');
 const pixel=()=>evaluate(()=>$('precisionCanvas').getContext('2d').getImageData(5,30,1,1).data[0]);
 assert.equal(await pixel(),0);
 await el('#rfStrength').fill('43');
 await click('#precisionEdgeB');
 assert.equal(await pixel(),255);
 await click('#rfCompare');assert.equal(await pixel(),0);
 await click('#precisionEdgeA');
 assert.equal(await el('#rfStrength').inputValue(),'43');
 await click('#precisionBack');await click('#precisionDock');
 await page.waitForFunction(()=>$('precisionCanvas').dataset.frame==='37');
 await click('#precisionEdgeB');
 assert.equal(await pixel(),255);
 assert.equal(await evaluate(()=>jobs.length),1);
 assert.deepEqual(await evaluate(()=>doc),original);
 await click('#precisionGo');
 const track=await evaluate(()=>doc.parts.at(-1).mask.track);
 assert.ok(track.refine.frames.every((f,i)=>f.tint[0]&&f.layers[0].auto===track.samples[i][3]));
 assert.equal(track.refine.strength,100);
 const file=await save();
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),original);
 await load(file);
 assert.deepEqual(await evaluate(()=>doc.parts.at(-1).mask.track),track)
});
test('边缘对比 · B 缺帧禁止应用，单独 A/B 可取消',async t=>{
 const {draw,click,el,evaluate}=await fixture(t);
 const original=await evaluate(()=>doc);
 for(const [i,mode] of ['AB','A','B'].entries()){
  await click('#precisionOpen');assert.equal(await el('#precisionEdges').inputValue(),'B');
  await el('#precisionEdges').selectOption(mode);
  await draw(36);assert.equal(await evaluate(i=>jobs[i].cfg.edgeMode,i),mode);
  await evaluate(i=>emitResult(i+1,'partial'),i);
  if(i===0)assert.match(await el('#precisionStatus').innerText(),/缺帧/);
  assert.equal(await el('#precisionPair').isVisible(),false);
  assert.equal(await el('#precisionGo').isVisible(),i!==0);
  await click('#precisionCancel')
 }
 assert.deepEqual(await evaluate(()=>doc),original)
});
test('原片交互 · 反向拖框、补框、单击、边界、撤回补框与一次提交',async t=>{
 const {drawLayered,draw,click,el,page,evaluate,key}=await fixture(t);
 const original=await evaluate(()=>doc);
 await drawLayered();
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
 assert.ok(await el('#subjectCurves').isVisible());
 assert.equal(await evaluate(()=>$('inspector').scrollTop),0);
 const result=await evaluate(()=>doc.parts.at(-1).mask.track);
 assert.equal(result.v,3);
 assert.deepEqual(result.samples.filter(s=>s[1]==='anchor').map(s=>s[0]),[31,33,36]);
 assert.equal(result.samples.length,18);
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),original)
});
test('原片交互 · 播放和跟随放大，保留独立物件无需重算，工程只保存选中版本',async t=>{
 const {drawLayered,click,evaluate,el,page,key}=await fixture(t);
 await drawLayered();await evaluate(()=>emitResult(1,'part'));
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

test('精修 · 原始对照、附属物、局部画笔、保护、撤销、强度、保存与重开',async t=>{
 const {drawLayered,click,el,page,evaluate,save,load,key}=await fixture(t);
 const original=await evaluate(()=>doc);
 await drawLayered();await evaluate(()=>emitResult(1,'refine'));
 await el('#rfBar').waitFor();
 await el('#precisionMode').selectOption('alpha');
 const alpha=(x,y)=>evaluate(([x,y])=>$('precisionCanvas').getContext('2d').getImageData(x,y,1,1).data[0],[x,y]);
 assert.ok(await el('#precisionInclude').isChecked());
 assert.equal(await alpha(5,30),255);assert.equal(await alpha(5,151),0);
 await click('#rfCompare');assert.equal(await alpha(5,151),255);
 await click('#rfCompare');await click('#rfEnabled');assert.equal(await alpha(5,151),255);
 await click('#rfEnabled');await el('#rfStrength').fill('40');assert.equal(await alpha(5,151),153);
 await click('#precisionInclude');assert.equal(await alpha(5,30),0);
 await click('#precisionInclude');await click('#rfAdvanced');
 await el('#rfLayer').selectOption('1');await click('#rfSolo');assert.equal(await alpha(5,80),0);
 await click('#rfSolo');await click('[data-brush="erase"]');
 const paint=async(x,y)=>{
  const box=await el('#precisionCanvas').boundingBox();
  await page.mouse.click(box.x+x*box.width/384,box.y+y*box.height/216);
  await page.waitForFunction(()=>!$('precisionGo').disabled)
 };
 await paint(52,42);
 assert.equal(await alpha(52,42),0);assert.equal(await alpha(150,42),255);
 await click('#rfUndo');assert.equal(await alpha(52,42),255);
 await click('#rfRedo');assert.equal(await alpha(52,42),0);
 await click('#rfResetFrame');assert.equal(await alpha(52,42),255);
 await key('Control+z');assert.equal(await alpha(52,42),0);
 await click('[data-brush="sample"]');await paint(131,25);await paint(222,108);
 assert.ok(await page.locator('#rfSwatches button').count()>0);
 await el('#rfTolerance').fill('75');
 for(const mode of ['black','white','custom','cut','image','tint','alpha'])await el('#precisionMode').selectOption(mode);
 assert.equal(await evaluate(()=>jobs.length),1);
 assert.deepEqual(await evaluate(()=>doc),original);
 await click('#precisionGo');await el('#precisionView').waitFor({state:'detached'});
 const edited=await evaluate(()=>doc),track=edited.parts.at(-1).mask.track;
 assert.equal(track.refine.strength,40);
 assert.ok(track.refine.frames.find(x=>x.n===36).layers[1].guard);
 const path=await save();
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),original);
 await load(path);assert.deepEqual(await evaluate(()=>doc),edited);
 const lane=edited.parts.at(-1).lane;
 await click('[data-part="'+lane+'"]');await click('#editMask');await click('#precisionEdit');
 await page.waitForFunction(()=>$('precisionCanvas').dataset.frame==='36');
 await el('#precisionMode').selectOption('alpha');
 assert.equal(await alpha(52,42),0);await click('#rfReset');assert.equal(await alpha(52,42),255);
 await click('#precisionCancel');assert.deepEqual(await evaluate(()=>doc),edited);
 await click('#hideFrame');await click('#precisionEdit');
 await page.waitForFunction(()=>$('precisionCanvas').dataset.frame==='36');
 await el('#precisionMode').selectOption('alpha');
 await el('#rfStrength').fill('100');assert.equal(await alpha(50,86),0);
 await click('#rfUnmute');
 assert.equal(await alpha(50,86),255);assert.equal(await alpha(52,42),0);
 await click('#rfUndo');assert.equal(await alpha(50,86),0);
 await click('#precisionCancel');await key('Control+z');
 assert.deepEqual(await evaluate(()=>doc),edited)
});
test('精修 · 取消传播、双向范围、锁定像素、已提交工程重选与撤回补框',async t=>{
 const {drawLayered,draw,click,el,page,evaluate,key}=await fixture(t);
 const raw=await evaluate(()=>doc);
 await drawLayered();await evaluate(()=>emitResult(1,'refine'));
 await click('#rfAdvanced');await el('#precisionMode').selectOption('alpha');
 const alpha=()=>evaluate(()=>$('precisionCanvas').getContext('2d').getImageData(145,111,1,1).data[0]);
 async function seek(n){
  await el('#precisionSeek').fill(String(n));
  await page.waitForFunction(n=>+$('precisionCanvas').dataset.frame===n,n)
 }
 const paint=async tool=>{
  await click('[data-brush="'+tool+'"]');
  const b=await el('#precisionCanvas').boundingBox();
  await page.mouse.click(b.x+145*b.width/384,b.y+111*b.height/216)
 };
 await seek(34);await paint('protect');await page.waitForFunction(()=>!$('precisionGo').disabled);
 await seek(36);
 await click('#rfAuto');await el('#rfSpan').selectOption('6');
 await paint('erase');await page.waitForFunction(()=>jobs.length===2);
 assert.ok(await el('#precisionOffset').isDisabled());
 assert.ok(await el('#precisionLeft').isDisabled());
 assert.ok(await el('#precisionRight').isDisabled());
 await click('#rfAbort');await page.waitForFunction(()=>!$('precisionGo').disabled);
 assert.ok(await evaluate(()=>jobs[1].cancel));assert.equal(await alpha(),255);
 await paint('erase');await page.waitForFunction(()=>jobs.length===3);
 assert.deepEqual(await evaluate(()=>[jobs[2].cfg.first,jobs[2].cfg.last]),[30,42]);
 await evaluate(()=>{emitResult(2);emitResult(3)});
 await page.waitForFunction(()=>!$('precisionGo').disabled);
 for(const n of [29,30,34,36,42,43]){
  await seek(n);assert.equal(await alpha(),[29,34,43].includes(n)?255:0)
 }
 await key('Control+z');await seek(42);assert.equal(await alpha(),255);
 await key('Control+y');assert.equal(await alpha(),0);
 await el('#rfStrength').fill('40');await click('#precisionInclude');
 await click('#precisionAdd');await page.waitForFunction(()=>$('precisionGo').hidden||!$('precisionGo').disabled);
 assert.ok(await evaluate(()=>$('precisionGo').hidden),await el('#precisionStatus').innerText());
 await draw(42);await page.waitForFunction(()=>jobs.length===4);
 await evaluate(()=>emitResult(4,'refine'));
 assert.equal(await el('#rfStrength').inputValue(),'40');
 assert.equal(await el('#precisionInclude').isChecked(),false);
 assert.equal(await alpha(),0);
 await click('#precisionReturn');await page.waitForFunction(()=>!$('rfPane').hidden);
 assert.equal(await alpha(),0);assert.deepEqual(await evaluate(()=>doc),raw);
 await click('#precisionGo');await el('#precisionView').waitFor({state:'detached'});
 assert.equal(await evaluate(()=>doc.parts.at(-1).mask.track.refine.strength),40);
 await key('Control+z');assert.deepEqual(await evaluate(()=>doc),raw)
});
test('精修 · 定位不在起始帧的物件，笔刷直径匹配缩放，中键平移不留下笔画',async t=>{
 const {drawLayered,click,el,page,evaluate,key}=await fixture(t);
 await drawLayered();await evaluate(()=>emitResult(1,'sparse'));
 await click('#rfAdvanced');await el('#rfLayer').selectOption('1');
 await click('#rfLocate');
 await page.waitForFunction(()=>$('precisionCanvas').dataset.frame==='38');
 assert.equal(await el('#rfLocate').isVisible(),false);
 await click('#precisionZoom');await click('#precisionZoom');
 const view=await el('#precisionView').boundingBox();
 const x=view.x+view.width*.5,y=view.y+view.height*.5;
 await page.mouse.move(x,y);
 await key(']');
 assert.equal(await el('#rfSize').inputValue(),'36');
 const width=(await el('#precisionCanvas').boundingBox()).width;
 assert.ok(Math.abs((await el('#rfCursor').boundingBox()).width-width*36/384)<1);
 const left=await evaluate(()=>$('precisionView').scrollLeft);
 await page.mouse.down({button:'middle'});
 await page.mouse.move(x-60,y-8,{steps:4});
 await page.mouse.up({button:'middle'});
 assert.ok(await evaluate(()=>$('precisionView').scrollLeft)>left+50);
 const focus=()=>evaluate(()=>{
  const view=$('precisionView'),canvas=$('precisionCanvas');
  return [(view.scrollLeft+view.clientWidth/2)/canvas.offsetWidth,
   (view.scrollTop+view.clientHeight/2)/canvas.offsetHeight]
 });
 const point=await focus();
 for(const [width,height] of [[1520,940],[1024,736],[760,690],[1280,790]]){
  await page.setViewportSize({width,height});
  await evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  const current=await focus();
  for(let i=0;i<2;i++)assert.ok(Math.abs(current[i]-point[i])<.01,[width,current,point].join(' · '))
 }
 assert.ok(await el('#rfUndo').isDisabled());
 assert.equal(await evaluate(()=>jobs.length),1);
 await click('#precisionCancel')
})

test('精修 · 从 0 开始定位选段内任一源帧，单帧微调与强度撤回不重新推理',async t=>{
 const {drawLayered,click,el,page,evaluate,key}=await fixture(t);
 const original=await evaluate(()=>doc);
 await drawLayered();await evaluate(()=>emitResult(1,'refine'));
 const offset=el('#precisionOffset');
 const check=async n=>{
  await page.waitForFunction(n=>+$('precisionCanvas').dataset.frame===n,n);
  assert.equal(await offset.inputValue(),String(n-28));
  assert.equal(await el('#precisionSeek').inputValue(),String(n));
  assert.match(await el('#precisionAt').innerText(),new RegExp('源帧 '+n))
 };
 await check(36);assert.equal(await offset.getAttribute('max'),'17');
 await offset.fill('5');await key('Enter');await check(33);
 await click('#precisionLeft');await check(32);await key('ArrowRight');await check(33);
 await click('#precisionRight');await check(34);await key('ArrowLeft');await check(33);
 await offset.fill('0');await key('Escape');await check(33);
 await offset.fill('');await key('Enter');await check(33);
 await offset.fill('5.5');await key('Enter');await check(33);
 await offset.fill('120');await key('Enter');await check(45);
 assert.equal(await el('#precisionRight').isDisabled(),true);
 await offset.fill('-4');await key('Enter');await check(28);
 assert.equal(await el('#precisionLeft').isDisabled(),true);
 await el('#rfStrength').fill('40');await key('Control+z');
 assert.equal(await el('#rfStrength').inputValue(),'100');
 await key('Control+y');assert.equal(await el('#rfStrength').inputValue(),'40');
 await click('#rfAdvanced');await offset.fill('7');await key('Enter');await check(35);
 assert.equal(await evaluate(()=>jobs.length),1);
 await click('#precisionCancel');assert.deepEqual(await evaluate(()=>doc),original)
});

test('精修 · 从透明处取色找回，确认后可撤销、重做、重开与传播',async t=>{
 const {drawLayered,click,el,page,evaluate,save,load}=await fixture(t);
 await drawLayered();await evaluate(()=>emitResult(1,'refine'));
 await click('#rfAdvanced');
 const point=async brush=>{
  await click('[data-brush="'+brush+'"]');
  const box=await el('#precisionCanvas').boundingBox();
  await page.mouse.click(box.x+box.width*.5,box.y+box.height*.84)
 };
 await point('sampleFg');
 await el('#rfTolerance').fill('12');
 await point('recover');
 await page.waitForFunction(()=>!$('precisionGo').disabled);
 await click('#rfUndo');await click('#rfRedo');
 await click('#precisionGo');await el('#precisionView').waitFor({state:'detached'});
 const inspect=()=>evaluate(()=>{
  const t=doc.parts.at(-1).mask.track,r=t.refine,f=r.frames.find(f=>f.layers[0].originalRGB);
  if(!f)return null;
  const a=f.layers[0],parts=MatteRecipe.confirmations(t,r,a);
  const resolved=MatteRecipe.resolve(t,r,a);
  const k=MatteRecipe.decode(t,a.originalRGB).findIndex((v,i)=>v&&resolved[i]===255);
  return [r.foreground.length,MatteRecipe.decode(t,a.base)[k],resolved[k],
   parts.some(p=>p.originalRGB),MatteRecipe.decode(t,a.guard)[k]]
 });
 assert.deepEqual(await inspect(),[1,0,255,true,255]);
 const path=await save();
 await page.reload();await load(path);
 assert.deepEqual(await inspect(),[1,0,255,true,255])
});
test('精修 · 双吸管与颜色净化结果在取消、撤销、重算、存档和重开后仍可独立编辑',async t=>{
 const {drawLayered,click,el,page,evaluate,save,load}=await fixture(t);
 await drawLayered();await evaluate(()=>emitResult(1,'refine'));
 await click('#rfAdvanced');
 const stamp=async(tool,x,y)=>{
  await click('[data-brush="'+tool+'"]');
  const box=await el('#precisionCanvas').boundingBox();
  await page.mouse.click(box.x+x*box.width/384,box.y+y*box.height/216)
 };
 await stamp('sample',12,12);await stamp('sampleFg',190,101);
 assert.equal(await page.locator('#rfSwatches button').count(),1);
 assert.equal(await page.locator('#rfForeground button').count(),1);
 await click('#rfUndo');assert.equal(await page.locator('#rfForeground button').count(),0);
 await click('#rfRedo');assert.equal(await page.locator('#rfForeground button').count(),1);
 await el('#rfTolerance').fill('15');
 await stamp('key',30,152);
 await page.waitForFunction(()=>!$('precisionGo').disabled);
 const color=()=>evaluate(()=>Array.from($('precisionCanvas').getContext('2d').getImageData(165,128,1,1).data));
 await el('#precisionMode').selectOption('black');
 const before=await color();
 await stamp('recompute',165,128);
 await page.waitForFunction(()=>jobs.length===2);
 await evaluate(()=>emitResult(2,'color-patch'));
 await page.waitForFunction(()=>!$('precisionGo').disabled);
 const cleaned=await color();
 assert.deepEqual(cleaned,[Math.min(255,before[0]+32),...before.slice(1)]);
 await click('#rfUndo');assert.deepEqual(await color(),before);
 await click('#rfRedo');assert.deepEqual(await color(),cleaned);
 await click('#rfEnabled');assert.deepEqual(await color(),cleaned);
 await click('#precisionGo');await el('#precisionView').waitFor({state:'detached'});
 const project=await evaluate(()=>doc),path=await save();
 const track=project.parts.at(-1).mask.track;
 const layer=track.refine.frames.find(x=>x.n===36).layers[0];
 assert.ok(layer.shiftR);assert.equal(track.refine.v,2);
 assert.equal(track.refine.foreground.length,1);
 await page.reload();await load(path);
 assert.deepEqual(await evaluate(()=>doc),project);
 await click('[data-part="'+project.parts.at(-1).lane+'"]');await click('#editMask');await click('#precisionEdit');
 await page.waitForFunction(()=>$('precisionCanvas').dataset.frame==='36');
 await el('#precisionMode').selectOption('black');
 assert.deepEqual(await color(),cleaned);
 await click('#rfReset');assert.deepEqual(await color(),before);
 await click('#precisionCancel');assert.deepEqual(await evaluate(()=>doc),project)
});

test('精修 · 双向场景复查写盘，重新精修保留场景分割和初始值',async t=>{
 const {drawLayered,click,page,evaluate,save,load,el}=await fixture(t);
 await drawLayered();
 await evaluate(()=>emitResult(1,'scene'));
 await page.waitForFunction(()=>!$('precisionGo').disabled);
 const commit=async()=>{
  await click('#precisionGo');await el('#precisionView').waitFor({state:'detached'});
  return evaluate(()=>doc.parts.at(-1))
 };
 const part=await commit(),old=part.mask.track;
 assert.equal(old.refine.v,2);
 const before=old.refine.frames[8].layers[0];
 assert.notEqual(before.scene,before.base);
 assert.notEqual(before.scene,before.auto);
 const path=await save();
 await page.reload();await load(path);
 const saved=await evaluate(()=>doc.parts.at(-1).mask.track);
 assert.deepEqual(saved,old);
 await click('[data-part="'+part.lane+'"]');await click('#editMask');await click('#precisionEdit');
 await page.waitForFunction(()=>$('precisionCanvas').dataset.frame==='36');
 if(!await el('#rfPolish').isVisible())await click('#rfAdvanced');
 await click('#rfPolish');await page.waitForFunction(()=>jobs.length>0);
 assert.ok(await evaluate(()=>jobs[0].blob));
 assert.equal(await evaluate(()=>jobs[0].cfg.polish[8][1]),before.scene);
 await evaluate(()=>emitResult(jobs[0].id));
 await page.waitForFunction(()=>!$('precisionGo').disabled);
 const updated=(await commit()).mask.track;
 for(const f of updated.refine.frames)assert.deepEqual(f.layers[0],{...before,auto:before.scene});
 for(const s of updated.samples)assert.equal(s[3],before.scene)
});
