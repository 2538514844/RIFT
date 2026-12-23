const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {editor}=require('./browser.cjs');
const {compare,preview}=require('./offline-check.cjs');

const handle=id=>'[data-anchor-handle="'+id+'"]';
const state=ui=>ui.evaluate(()=>{
 const p=Tracks.find(doc,trackUI.selection),b=p.source.anchor25,t=Anchor25.active(b);
 return {mode:b.mode,n:t.manual.length,pose:AnchorRender.current(doc,f,pool,b),keys:t.manual}
});
async function move(ui,id,x,y,cancel){
 const {page,key}=ui,el=ui.el(handle(id));
 await ui.evaluate(()=>previewFrames.ready());
 const rect=await el.boundingBox();
 assert.ok(rect,'手柄不可见 · '+id);
 const a=rect.x+rect.width/2,b=rect.y+rect.height/2;
 await page.mouse.move(a,b);await page.mouse.down();await page.mouse.move(a+x,b+y,{steps:5});
 assert.ok(await ui.evaluate(()=>AnchorUI.dragging));
 if(cancel==='Escape')await key(cancel);
 else if(cancel==='blur')await ui.evaluate(()=>window.dispatchEvent(new Event('blur')));
 else if(cancel)await ui.el('#anchorGuides').dispatchEvent(cancel,{pointerId:1});
 await page.mouse.up();await ui.evaluate(()=>previewFrames.ready());
 assert.ok(!await ui.evaluate(()=>AnchorUI.dragging))
}
function track(){
 return {version:'rift.anchor/1',mode:'pin',engine:'lk',source:{width:384,height:216,fps:30,start:0,end:360},
  frames:Array.from({length:360},(_,frame)=>({frame,position:[192,108],scale:100,rotation:0,
   held:frame===120,occluded:false,confidence:frame===120?0:frame>125&&frame<131?.53:.98})),reference:0,manual:[]}
}
const input=(ui,data)=>ui.el('#anchorFile').setInputFiles({name:'track.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
async function open(ui){
 await ui.add('clock.mp4');
 await ui.evaluate(()=>{showAsset(8);$('startAsset').click()});
 await ui.jump(90);await ui.click('#anchorAdd');
 await ui.el('#anchorText').fill('RIFT 25');await ui.key('Enter');
 assert.ok(await ui.evaluate(()=>$('anchorPin').classList.contains('on')));
 await input(ui,track());
 await ui.el('#anchorNext').waitFor()
}

test('离线编辑器 · 钉点与四角拖放、预警、取消、锁定、撤销、重开与 JSON',async t=>{
 const ui=await editor(t,1440,900),{el,evaluate,click,jump,key,page}=ui;
 await open(ui);
 assert.equal((await state(ui)).mode,'pin');
 assert.equal(await page.locator('.anchor-alert').count(),2);
 await click('#anchorNext');assert.equal(await evaluate(()=>f),120);
 assert.match(await el('#anchorState').innerText(),/保持/);
 const original=await state(ui);
 for(const why of ['Escape','blur','lostpointercapture','pointercancel']){
  await move(ui,'move',22,11,why);assert.deepEqual(await state(ui),original)
 }
 await move(ui,'move',21,9);
 const moved=await state(ui);
 assert.equal(moved.n,1);assert.ok(moved.pose.position[0]>192);assert.ok(moved.pose.position[1]>108);
 assert.equal(moved.pose.confidence,0);assert.equal(await page.locator('.anchor-key').count(),1);
 for(const n of [119,121]){
  await jump(n);const x=(await state(ui)).pose.position[0];assert.ok(x>192&&x<moved.pose.position[0])
 }
 await jump(120);await key('Control+z');assert.deepEqual(await state(ui),original);
 await key('Control+Shift+z');assert.deepEqual(await state(ui),moved);
 await move(ui,'turn',16,15);
 const turned=await state(ui);assert.ok(turned.pose.rotation>0&&turned.pose.scale>100);assert.equal(turned.n,1);
 await click('#anchorPlane');assert.equal((await state(ui)).n,0);
 const before=await state(ui);
 await move(ui,1,20,-9);const after=await state(ui);
 assert.equal(after.n,1);assert.notDeepEqual(before.pose.corners[1],after.pose.corners[1]);
 assert.deepEqual(before.pose.corners[0],after.pose.corners[0]);
 assert.equal(await page.locator('[data-anchor-handle]').count(),5);
 await move(ui,1,-180,120);assert.deepEqual(await state(ui),after);
 await click('[data-lock="t"]');assert.ok(await el('#anchorPin').isDisabled());
 assert.ok(!await el(handle('move')).isVisible());await click('[data-lock="t"]');
 const [d]=await Promise.all([page.waitForEvent('download'),click('#anchorExport')]);
 const file=JSON.parse(fs.readFileSync(await d.path()));
 assert.deepEqual(file.manual,after.keys);assert.notDeepEqual(file.frames[120].corners,after.keys[0].corners);
 assert.ok(require('../ui/src/anchor.js').validTrack(file));
 await click('#anchorUndo');assert.equal((await state(ui)).n,0);
 await key('Control+z');assert.deepEqual(await state(ui),after);
 await click('#anchorPin');assert.deepEqual(await state(ui),turned);
 const saved=await ui.save();await ui.load(saved);
 await click('.clip.caption');await jump(120);
 assert.deepEqual(await state(ui),turned);
 await click('#anchorPlane');assert.deepEqual(await state(ui),after);
 await input(ui,{...file,version:'unknown'});
 await page.waitForFunction(()=>$('toast').textContent.includes('无效'));
 assert.deepEqual(await state(ui),after);
 await click('#anchorClear');assert.ok(!await el(handle('move')).isVisible());
 await input(ui,file);await el('#anchorNext').waitFor();assert.deepEqual(await state(ui),after);
 await compare(ui,120)
});

test('叠画用同一套轨迹，四角在真实导出中跟随主画面',async t=>{
 const ui=await editor(t,1366,810);
 const {evaluate,click,jump}=ui;
 await ui.add('clock.mp4','still.png');
 await evaluate(()=>{showAsset(8);$('startAsset').click();addLayer(9,'ov',0)});
 await jump(15);
 await click('#anchorBlock summary');
 await input(ui,track());await ui.el('#anchorNext').waitFor();
 await click('#anchorPlane');await move(ui,2,17,10);
 const p=await state(ui);assert.equal(p.n,1);
 const shown=await preview(ui,15);
 await click('[data-hide="ov"]');const off=await preview(ui,15);
 assert.notEqual(Buffer.compare(shown,off),0);
 await click('[data-hide="ov"]');await compare(ui,15)
});

test('本机消息 · 真实鼠标框选、取消、迟到、缺帧与原片变动不提交',async t=>{
 const ui=await editor(t,1280,790),{page,el,click,evaluate,jump}=ui;
 await page.addInitScript(()=>{
  window.riftLocal=1;
  const bridge=window.chrome.webview=new EventTarget();
  window.requests=[];
  bridge.postMessageWithAdditionalObjects=(m,files)=>{
   if(m.op!=='beginAnchor'||files[0].size!==m.size)throw Error('原片引用或消息错误');
   requests.push({id:m.id,cfg:JSON.parse(m.config)})
  };
  bridge.postMessage=m=>{
   if(m.op==='cancel')requests.find(o=>o.id===m.id).cancelled=true
  };
  window.reply=(data,fail,refined=false)=>{
   const {id,cfg}=requests.at(-1);
   const send=(type,data)=>bridge.dispatchEvent(new MessageEvent('message',{data:{id,type,data}}));
   const t={...data,reference:cfg.reference,engine:cfg.engine},b=Anchor25.imported(t,8,120,65);
   b.tracks.support=t.frames.map(()=>[96,100]);
   if(fail)b.tracks.plane.frames.pop();
   if(refined)b.tracks.breaks=[120,121];
   send('event',JSON.stringify({anchor:b.tracks,report:{count:360,seconds:.1,refined}}));send('exit')
  }
 });
 await page.reload();await ui.add('clock.mp4');
 await evaluate(()=>{showAsset(8);$('startAsset').click()});
 await jump(35);await click('#anchorAdd');await el('#anchorText').fill('TEST');
 await click('#anchorPlane');await el('#anchorEngine').selectOption('lk');
 await click('#anchorGlow');
 assert.ok(await evaluate(()=>$('anchorPlane').classList.contains('on')&&$('anchorSpot').hidden));
 assert.equal(await el('#anchorEngine').inputValue(),'lk');
 await click('#anchorPin');await el('#anchorEngine').selectOption('cotracker3');
 const start=async()=>{
  await click('#anchorTrack');
  const r=await el('#anchorGuides').boundingBox();
  await page.mouse.move(r.x+r.width*.23,r.y+r.height*.35);await page.mouse.down();
  await page.mouse.move(r.x+r.width*.67,r.y+r.height*.72,{steps:5});await page.mouse.up();
  await el('#anchorProgress').waitFor()
 };
 await start();const original=await evaluate(()=>doc);
 const config=await evaluate(()=>requests[0].cfg);
 assert.equal(config.engine,'cotracker3');assert.equal(config.reference,35);
 assert.equal(config.alpha.length,360);
 assert.ok(Math.abs(config.region[0][0]-88)<=1);
 await click('#anchorCancel');await evaluate(data=>reply(data),track());
 assert.ok(await evaluate(()=>requests[0].cancelled));
 assert.deepEqual(await evaluate(()=>doc),original);
 await start();await evaluate(data=>reply(data,true),track());
 await page.waitForFunction(()=>$('shade').hidden);
 assert.deepEqual(await evaluate(()=>doc),original);
 await start();await evaluate(data=>{picture().c.d--;reply(data)},track());
 await page.waitForFunction(()=>$('shade').hidden);
 await evaluate(()=>{picture().c.d++});assert.deepEqual(await evaluate(()=>doc),original);
 await el('#anchorEngine').selectOption('lk');
 await start();await evaluate(data=>reply(data),track());
 await el('#anchorNext').waitFor();
 assert.equal((await state(ui)).mode,'pin');await click('#anchorPlane');
 await click('#anchorMove');
 const r=await el('#anchorGuides').boundingBox();
 await page.mouse.click(r.x+r.width*.7,r.y+r.height*.4);
 assert.equal((await state(ui)).n,1);
 assert.equal(await evaluate(()=>requests.length),4);
 await click('#undo');await click('#undo');await click('#undo');
 assert.deepEqual(await evaluate(()=>doc),original);
 await click('#anchorSpot');
 const stage=await el('#anchorGuides').boundingBox();
 await page.mouse.click(stage.x+stage.width*.3,stage.y+stage.height*.23);
 await el('#anchorProgress').waitFor();
 const req=await evaluate(()=>requests.at(-1).cfg);
 assert.ok(Math.abs(req.spot[0]-115)<=1&&Math.abs(req.spot[1]-50)<=1);
 assert.ok(req.alpha.every(([,code])=>code===''));
 await evaluate(data=>reply(data,false,true),track());
 await el('#anchorNext').waitFor();
 assert.deepEqual((await state(ui)).pose.position,req.spot);
 assert.ok(await evaluate(()=>$('anchorWhole').classList.contains('on')));
 for(const n of [0,35,205,359]){
  await jump(n);assert.deepEqual((await state(ui)).pose.position,req.spot)
 }
 await click('#anchorPlane');await click('#anchorPin');
 assert.deepEqual((await state(ui)).pose.position,req.spot);
 assert.equal(await evaluate(()=>requests.length),5);
 await jump(120);await click('#anchorFine');await move(ui,'move',14,9);
 assert.equal((await state(ui)).n,1);
 await jump(121);assert.deepEqual((await state(ui)).pose.position,req.spot)
});

test('本机双轨工程 · 60p 原片正放、倒放与变速，逐帧核对文字、主体和原片', {skip:!process.env.RIFT_ANCHOR_PROJECT},async t=>{
 const ui=await editor(t);
 await ui.load(process.env.RIFT_ANCHOR_PROJECT);
 const counts=await ui.evaluate(()=>{
  const caption=doc.parts.find(q=>q.anchor25),b=caption.anchor25;
  const asset=pool[b.asset],first=105,end=243;
  if(asset.fps!==60||doc.clips.length!==1)throw Error('需要 60p 近战样片');
  const fg=doc.parts.find(q=>q.mask?.track?.v===3);
  if(!fg)throw Error('工程缺少精修前景');
  const cases=[];
  for(const [speed,count] of [[.5,138],[1,69],[.25,276]])for(const reverse of [false,true]){
   const [a,z]=reverse?[end/2,first/2]:[first/2,end/2];
   const time={v:1,spans:[TimeMap.segment(0,count,a,z)]};
   const clip={...doc.clips[0],d:count,time};
   const project={...doc,clips:[clip],parts:doc.parts.map(q=>q===fg?{...q,d:count,time}:{...q,d:count})};
   for(let n=0;n<count;n++){
    const i=Math.floor(2*speed*n),native=reverse?end-1-i:first+i;
    const sources=videoSources(project,n,pool);
    if(sources.length!==2||sources.some(src=>src.frame!==native||src.asset!==asset))
     throw Error('主体或原片帧号不符 · '+n+' / '+native);
    for(const mode of ['pin','plane']){
     const binding={...b,mode},pose=AnchorRender.current(project,n,pool,binding);
     const direct=Anchor25.sample(binding,native);
     if(!pose||pose.frame!==native||JSON.stringify(pose)!==JSON.stringify(direct))
      throw Error('文字锚点帧号不符 · '+mode+' · '+n+' / '+native)
    }
   }
   cases.push(count)
  }
  return cases
 });
 assert.deepEqual(counts,[138,138,69,69,276,276])
});

test('本机双轨工程 · 前景穿行、任意帧修偏、预览与导出同帧',{skip:!process.env.RIFT_ANCHOR_PROJECT},async t=>{
 const ui=await editor(t,1440,900),{load,evaluate,click,jump,page}=ui;
 page.setDefaultTimeout(30000);
 await load(process.env.RIFT_ANCHOR_PROJECT);
 await click('.clip.caption');await jump(78);
 assert.match(await ui.el('#anchorTip').innerText(),/同源 V1/);
 assert.ok(await page.locator('.anchor-alert').count()>0);
 assert.equal((await state(ui)).pose.frame,183);
 const lane=await evaluate(()=>doc.parts.find(p=>p.mask?.track?.v===3).lane);
 const fg='[data-hide="'+lane+'"]',title='[data-hide="t"]';
 for(const mode of ['pin','plane']){
  await click(mode==='pin'?'#anchorPin':'#anchorPlane');
  const frame=mode==='pin'?99:78;
  await jump(frame);await move(ui,mode==='pin'?'move':1,9,1);
  assert.equal((await state(ui)).n,1);
  const sandwich=await preview(ui,frame);
  await click(fg);const full=await preview(ui,frame);
  await click(title);const raw=await preview(ui,frame);
  await click(fg);await click(title);
  let visible=0,covered=0;
  for(let i=0;i<raw.length;i+=3){
   if(Math.abs(raw[i]-full[i])<32)continue;
   if(Math.abs(sandwich[i]-raw[i])<=2)covered++;
   else if(Math.abs(sandwich[i]-full[i])<=2)visible++
  }
  assert.ok(visible>50&&covered>50,JSON.stringify({mode,visible,covered}));
  console.log({mode,frame,visible,covered});
  await compare(ui,frame)
 }
});

test('整段摆放、撤销重做和同镜头复用，贴墙与悬空可同时独立编辑',async t=>{
 const ui=await editor(t,1440,900),{jump,page,click,evaluate,key,el}=ui;
 await open(ui);
 await click('#anchorWhole');
 await move(ui,'move',35,-18);
 const floated=await state(ui);
 assert.equal(floated.n,0);assert.ok(floated.pose.position[0]>192);
 await key('Control+z');assert.deepEqual((await state(ui)).pose.position,[192,108]);
 assert.ok(await evaluate(()=>$('anchorWhole').classList.contains('on')));
 await key('Control+Shift+z');assert.deepEqual(await state(ui),floated);
 assert.ok(await evaluate(()=>$('anchorWhole').classList.contains('on')));
 await click('#anchorLevel');await click('#anchorFixed');await click('#anchorGlow');
 for(const id of ['anchorLevel','anchorFixed','anchorWhole','anchorGlow']){
  assert.ok(await evaluate(id=>$(id).classList.contains('on'),id),id)
 }
 for(const n of [10,211,322]){
  await jump(n);assert.deepEqual((await state(ui)).pose.position,floated.pose.position)
 }
 await click('#anchorPlane');await click('#anchorFit');await move(ui,0,-12,-8);
 const wall=await state(ui);assert.equal(wall.n,0);
 await click('#anchorPin');assert.deepEqual((await state(ui)).pose.position,floated.pose.position);
 await click('.clip.vid');await click('#anchorAdd');
 await el('#anchorText').fill('SECOND');await key('Enter');
 await click('#anchorPlane');await click('#anchorReuse');
 assert.equal((await state(ui)).mode,'plane');
 assert.notDeepEqual((await state(ui)).pose.corners,wall.pose.corners);
 await click('#anchorFit');await move(ui,'move',-32,9);
 const second=await state(ui);assert.equal(second.n,0);
 await click('#anchorFine');await move(ui,1,8,11);
 assert.equal((await state(ui)).n,1);
 const layers=()=>evaluate(()=>doc.parts.filter(p=>p.anchor25).map(p=>({
  title:p.title,mode:p.anchor25.mode,position:AnchorRender.current(doc,f,pool,p.anchor25).position,
  keys:Anchor25.active(p.anchor25).manual.length,layout:p.anchor25.layout
 })));
 const both=await layers();
 assert.equal(both.length,2);assert.deepEqual(both.map(q=>q.mode),['pin','plane']);
 assert.equal(both[1].title,'SECOND');assert.deepEqual(both[0].position,floated.pose.position);
 assert.deepEqual(both.map(q=>q.keys),[0,1]);
 const file=await ui.save();await ui.load(file);
 assert.equal(await page.locator('.clip.caption').count(),2);
 assert.deepEqual(await layers(),both);
 await compare(ui,322)
});

test('逐帧试播可中止和重开，锁定时逐帧播放、慢放、定位不改工程',async t=>{
 const ui=await editor(t,1280,740),{el,evaluate,click,jump,page,key}=ui;
 page.setDefaultTimeout(40000);
 await open(ui);await jump(203);await click('[data-lock="t"]');
 const before=await evaluate(()=>{edits.clear();return doc});
 await click('#anchorReviewOpen');await key('Escape');
 assert.ok(await evaluate(()=>!$('arView')&&$('shade').hidden&&f===203));
 await evaluate(()=>{
  $('anchorReviewOpen').click();
  window.seenFrames=[];
  const view=$('arView');
  window.pictureNumbers=[];
  const c=new OffscreenCanvas(384,216).getContext('2d',{willReadFrequently:true});
  new MutationObserver(()=>{
   seenFrames.push(Number(view.dataset.frame));
   c.drawImage(view,0,0,384,216);
   let n=0;
   for(let i=0;i<10;i++)if(c.getImageData(26+36*i,18,1,1).data[0]>130)n|=1<<i;
   pictureNumbers.push(n)
  }).observe(view,{attributeFilter:['data-frame']})
 });
 await page.waitForFunction(()=>$('arPlay')?.textContent==='播放');
 assert.deepEqual(await evaluate(()=>seenFrames),Array.from({length:180},(_,i)=>113+i));
 assert.deepEqual(await evaluate(()=>pictureNumbers),Array.from({length:180},(_,i)=>113+i));
 assert.equal(await evaluate(()=>f),203);
 await el('#arRate').selectOption('0.25');
 await click('#arPlay');await click('#arPlay');
 assert.ok(await evaluate(()=>Number($('arView').dataset.frame)<200));
 await evaluate(()=>{$('arSeek').value=7;$('arSeek').dispatchEvent(new Event('input'))});
 assert.match(await el('#arStatus').innerText(),/源帧 120.*保持/);
 await click('#arPrev');assert.equal(await el('#arView').getAttribute('data-frame'),'119');
 await click('#arNext');await click('#arLocate');
 assert.ok(await evaluate(()=>!$('arView')&&$('shade').hidden&&f===120&&!edits.canUndo));
 assert.deepEqual(await evaluate(()=>doc),before);
 await compare(ui,120)
});

test('悬空试播 · 亚像素位移和连续缩放用高质量采样，不改后续图层',async t=>{
 const ui=await editor(t);
 await open(ui);await ui.jump(90);
 const result=await ui.evaluate(()=>{
  const p=Tracks.find(doc,trackUI.selection);
  const context=()=>new OffscreenCanvas(640,360).getContext('2d',{willReadFrequently:true});
  const source=context(),actual=context(),expected=context();
  const scratch={take:()=>source,release:()=>{}};
  // A fixed asymmetric edge pattern isolates the final title transform
  // from platform font substitution and changes in the background.
  source.fillStyle='white';
  for(let x=288;x<348;x+=7)source.fillRect(x,164,3,16+(x%13));
  const images=[];
  for(const [i,scale] of [77,95,100,103,117,140].entries()){
   const position=[192+i*.37,108-i*.21];
   const anchor25=Anchor25.setKey(p.source.anchor25,90,{position,scale,rotation:0});
   actual.clearRect(0,0,640,360);actual.imageSmoothingQuality='low';
   AnchorRender.draw(actual,doc,90,pool,null,{...p,source:{...p.source,anchor25}},scratch,()=>{});
   if(actual.imageSmoothingQuality!=='low')throw Error('采样设置泄漏');
   expected.clearRect(0,0,640,360);
   expected.save();expected.imageSmoothingQuality='high';
   expected.translate(position[0]*640/384,position[1]*360/216);
   expected.scale(scale/100,scale/100);
   expected.drawImage(source.canvas,-320,-180);expected.restore();
   const a=actual.getImageData(240,100,160,160).data,b=expected.getImageData(240,100,160,160).data;
   if(!a.some(x=>x))throw Error('悬空层消失');
   images.push(a.reduce((m,x,j)=>Math.max(m,Math.abs(x-b[j])),0))
  }
  return images
 });
 assert.deepEqual(result,[0,0,0,0,0,0])
});

test('空间字播放 · 分块声音时钟下的 60、90、120 和 144 Hz 刷新与断点',async t=>{
 const ui=await editor(t);
 const result=await ui.evaluate(()=>{
  let unstable=0,raw=0,maxLead=0,maxLag=0,windows=0;
  for(const hz of [60,90,120,144])for(const block of [128,384,480,512]){
   for(let phase=0;phase<20;phase++){
    const token={},low=Math.floor(hz/FPS),high=Math.ceil(hz/FPS);
    let previous,plain,at,first;
    for(let i=0;i<hz*5;i++){
     const ms=i*1000/hz;
     const frame=10+phase/20+ms*FPS/1000;
     // Quantized audio with a little variation in the callback time.
     const clock=Math.floor((frame+.035*Math.sin(.71*i))*48000/FPS/block)*block*FPS/48000;
     const display=anchorClock(token,ms,clock);
     maxLead=Math.max(maxLead,display-clock);maxLag=Math.max(maxLag,clock-display);
     const target=Math.floor(display+.500001),instant=Math.floor(clock+.5);
     if(target!==previous){
      if(at>0){
       if(i-at<low||i-at>high)unstable++;
       windows++
      }
      previous=target;at=i
     }
     if(instant!==plain){
      if(first>0&&(i-first<low||i-first>high))raw++;
      plain=instant;first=i
     }
    }
   }
  }
  const token={};
  anchorClock(token,0,4);
  const jump=anchorClock(token,16,12),back=anchorClock(token,33,9);
  const after=anchorClock(token,800,37);
  for(let i=1;i<120;i++)anchorClock(token,800+i*1000/120,37);
  return {unstable,raw,maxLead,maxLag,windows,jump,back,after,held:token.tick.display}
 });
 assert.ok(result.windows>45000&&result.raw>5000);
 assert.ok(result.unstable<result.windows/500,JSON.stringify(result));
 assert.ok(result.maxLead<=1/3+1e-6&&result.maxLag<.5);
 assert.deepEqual([result.jump,result.back,result.after],[12,9,37]);
 assert.ok(result.held>=37&&result.held<37.5)
});

test('空间字实时预览在首帧后起钟，取消预热不启动声音，循环和暂停恢复原分辨率',async t=>{
 const ui=await editor(t,1366,810),{evaluate,click,jump,page}=ui;
 await open(ui);await jump(357);
 assert.deepEqual(await evaluate(async()=>{
  window.started=[];
  const playAudio=Music.play;
  Music.play=(...args)=>{
   started.push([args[0],Number(canvas.dataset.frame),$('anchorGuides').hidden]);
   return playAudio(...args)
  };
  play();stop();await previewFrames.ready();
  return [started,playing,anchorPlayback===null,f,Number(canvas.dataset.frame)]
 }),[[],false,true,357,357]);
 await evaluate(()=>{if(!loop)$('loop').click()});
 await click('#play');
 await page.waitForFunction(()=>started.length>=2);
 assert.deepEqual(await evaluate(()=>started.slice(0,2)),[[357,357,true],[0,0,true]]);
 assert.match(await ui.el('#leftTag').innerText(),/360p/);
 await click('#play');
 const result=await evaluate(async()=>{
  await previewFrames.ready();
  return [playing,anchorPlayback===null,f,Number(canvas.dataset.frame),$('leftTag').hidden,renderSurfaces.get(g).width]
 });
 assert.deepEqual(result,[false,true,result[2],result[2],true,1920]);
 await compare(ui,result[2])
});

test('空间字快速预览 · 原片软前景、跨行像素和空帧与全幅路径一致',async t=>{
 const ui=await editor(t);
 const result=await ui.evaluate(()=>{
  const ctx=new OffscreenCanvas(640,360).getContext('2d',{willReadFrequently:true});
  let count=0,peak=0,total=0,entered=false;
  const walk=VideoMatte.walk;
  VideoMatte.walk=(...args)=>{entered=true;return walk(...args)};
  try{
   for(const [w,h] of [[1920,1080],[384,216],[641,377]]){
    const src=new OffscreenCanvas(w,h).getContext('2d',{alpha:false,willReadFrequently:true});
    const texture=src.createLinearGradient(0,0,w,h);
    texture.addColorStop(0,'#ee4dc9');texture.addColorStop(1,'#3af7cc');
    src.fillStyle=texture;src.fillRect(0,0,w,h);
    const a=new Uint8Array(w*h);
    function compare(angle=0,flip=false){
     const region={w,h,alpha:VideoMatte.packAlpha(a)};
     const mask={...MaskModel.create('polygon'),region};
     const rect={x:320,y:180,w:640,h:360,opacity:100,rot:angle,flipX:flip};
     function draw(live){
      ctx.clearRect(0,0,640,360);
      if(live)liveVideoFrames.add(src.canvas);else liveVideoFrames.delete(src.canvas);
      Composite.paint(ctx,src.canvas,rect,[{mask,box:rect}],[],{});
      return ctx.getImageData(0,0,640,360).data
     }
     const base=draw(false),fast=draw(true);
     let max=0,sum=0;
     for(let i=0;i<base.length;i++){
      const d=Math.abs(base[i]-fast[i]);max=Math.max(max,d);sum+=d
     }
     if(max>0)throw Error('源帧 '+w+'×'+h+' · '+count+' · 通道差 '+max+'，总差 '+sum);
     peak=Math.max(peak,max);total+=sum;count++
    }
    a.fill(255,0,w+14);a.fill(178,w*9-4,w*12+6);a.fill(128,w*(h-1)+30);compare();
    a.fill(0);
    for(let y=44;y<134;y++)a.fill(217,y*w+41,y*w+100);
    a[99*w+39]=1;compare();compare(0,true);compare(17);
    a.fill(0);compare();
    a.fill(33,0,5);a.fill(95,w*h-6);compare();
    a.fill(0);a.fill(154,88*w+53,88*w+74);compare()
   }
  }finally{VideoMatte.walk=walk}
  return {count,peak,total,entered}
 });
 assert.deepEqual(result,{count:21,peak:0,total:0,entered:true})
});

test('音乐剪辑 · 空间字预读在十分之一速按整帧打点，不能提前半帧',async t=>{
 const ui=await editor(t,1366,810);
 await open(ui);await ui.jump(43);await ui.click('[data-mode="rhythm"]');await ui.click('[data-rate="0.1"]');
 const result=await ui.evaluate(async()=>{
  const elapsed=Music.elapsed,playAudio=Music.play,reads=[];
  let seconds=0;
  try{
   Music.play=()=>true;Music.elapsed=()=>seconds;
   play();await previewFrames.ready();
   for(const clock of [.68,1.8,2.1,3.55]){
    seconds=clock/(FPS*.1);
    await new Promise(requestAnimationFrame);await previewFrames.ready();
    document.body.dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}));
    reads.push([f,+canvas.dataset.frame,doc.rhythm.hits.at(-1).at,playing,!!anchorPlayback]);
    await previewFrames.ready()
   }
  }finally{stop();Music.elapsed=elapsed;Music.play=playAudio}
  return reads
 });
 assert.deepEqual(result,[43,44,45,46].map(n=>[n,n,n,true,true]))
});

test('空间字预读 · 只显示当前帧，声音时钟小幅回退、跳转、暂停和重播不串帧',async t=>{
 const ui=await editor(t,1366,810);
 await open(ui);await ui.jump(43);
 const result=await ui.evaluate(async()=>{
  const elapsed=Music.elapsed,playAudio=Music.play,present=presentScene;
  const c=new OffscreenCanvas(384,216).getContext('2d',{willReadFrequently:true});
  const reads=[],hits=[];
  function number(src){
   c.drawImage(src,0,0,384,216);
   let n=0;
   for(let i=0;i<10;i++)if(c.getImageData(26+36*i,18,1,1).data[0]>130)n|=1<<i;
   return n
  }
  async function check(){
   await previewFrames.ready();
   reads.push([f,Number(canvas.dataset.frame),number(canvas),anchorPlayback?.frame??null])
  }
  try{
   let clock=0;
   Music.play=()=>true;Music.elapsed=()=>clock/FPS;
   presentScene=(ctx,src,gesture)=>{
    if(ctx===g&&src===anchorPlayback?.out?.canvas)hits.push(number(src));
    return present(ctx,src,gesture)
   };
   if(loop)$('loop').click();
   play();await check();
   clock=1;await new Promise(requestAnimationFrame);await check();
   clock=0;await new Promise(requestAnimationFrame);await check();
   go(141);go(177);await check();
   stop();await check();
   go(203);await previewFrames.ready();play();await check();
   clock=3;await new Promise(requestAnimationFrame);clock=1;await check();
   clock=9;await new Promise(requestAnimationFrame);await check();
   stop();await check();
   return {reads,hits}
  }finally{stop();Music.elapsed=elapsed;Music.play=playAudio;presentScene=present}
 });
 assert.deepEqual(result.reads,[[43,43,43,44],[44,44,44,45],[44,44,44,45],[177,177,177,178],
  [177,177,177,null],[203,203,203,204],[204,204,204,205],[212,212,212,213],[212,212,212,null]]);
 assert.deepEqual(result.hits,[44,204])
});

test('空间字只占半段时，进出标题都不换解码器，原片、暂停和短区间仍独立',async t=>{
 const ui=await editor(t,1366,810);
 await open(ui);await ui.jump(0);
 await ui.evaluate(async()=>{
  const title=doc.parts.find(p=>p.anchor25);
  title.start=4;title.d=6;
  // The two adjacent clips share a file. Do not precompose across
  // their boundary, even if their requested native frames are consecutive.
  if(!cutClip(doc,7,Tracks.nextId(doc)))throw Error('无法分割测试视频');
  if(loop)$('loop').click();
  render();await previewFrames.ready();
 });
 // Splitting also queues thumbnail jobs for both strips. They open their
 // own file asynchronously and are not part of the preview decoder.
 await ui.page.waitForFunction(()=>{
  const strips=Array.from(document.querySelectorAll('.clip.vid .strip'));
  return strips.length===2&&strips.every(strip=>Array.from(strip.children).every(
   (img,i)=>img.dataset.frame===strip.dataset.frames.split(',')[i]))
 });
 const result=await ui.evaluate(async()=>{
  const elapsed=Music.elapsed,playAudio=Music.play,draw=paintResolved,input=MediaFiles.inputFor;
  const makeSink=playbackSink;
  const c=new OffscreenCanvas(384,216).getContext('2d',{willReadFrequently:true});
  const pictures=[],quick=[],prepared=[],openings=[];
  let clock=0,readers=0,streams=0;
  try{
   Music.play=()=>true;Music.elapsed=()=>clock/FPS;
   MediaFiles.inputFor=(...args)=>{readers++;return input(...args)};
   playbackSink=(...args)=>{
    const sink=makeSink(...args);
    return {canvases(start){streams++;return sink.canvases(start)}}
   };
   paintResolved=(project,n,images,fast,ready)=>{
    draw(project,n,images,fast,ready);
    if(!playing)return;
    openings.push(readers);
    if(fast)quick.push(n);
    if(ready)prepared.push(n);
    c.drawImage(canvas,0,0,384,216);
    let id=0;
    for(let j=0;j<10;j++)if(c.getImageData(26+36*j,18,1,1).data[0]>130)id|=1<<j;
    pictures.push([n,id])
   };
   play();await previewFrames.ready();
   for(let n=1;n<13;n++){
    clock=n+.01;await new Promise(requestAnimationFrame);await previewFrames.ready()
   }
   const continuous={readers,streams};
   stop();await previewFrames.ready();
   paintResolved=draw;
   const paused=!anchorPlayback&&Number(canvas.dataset.frame)===12&&renderSurfaces.get(g).width===1920;
   clock=0;
   play(false,{start:0,end:3});const short=!!anchorPlayback;stop();await previewFrames.ready();
   raw=true;play();const original=!!anchorPlayback;stop();await previewFrames.ready();
   raw=false;
   go(12);await previewFrames.ready();$('loop').click();play();await previewFrames.ready();
   const looping=!!anchorPlayback;
   stop();await previewFrames.ready();
   return {pictures,quick,prepared,openings,continuous,paused,short,original,looping}
  }finally{stop();Music.elapsed=elapsed;Music.play=playAudio;paintResolved=draw;MediaFiles.inputFor=input;playbackSink=makeSink}
 });
 assert.deepEqual(result.pictures,Array.from({length:13},(_,i)=>[i,i]));
 assert.deepEqual(result.quick,[4,5,6,7,8,9]);assert.deepEqual(result.prepared,[4,5,6,8,9]);
 assert.equal(new Set(result.openings).size,1);assert.ok(result.openings[0]>0);
 assert.deepEqual(result.continuous,{readers:1,streams:1});
 assert.ok(result.paused&&!result.short&&!result.original&&result.looping)
});
