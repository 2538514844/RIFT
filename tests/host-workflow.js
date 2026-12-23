// Loaded by the hidden test build only, after the production editor boots.
(()=>{
 const parts=[],events=[],errors=[];
 const qa=(name,value)=>chrome.webview.postMessage({qa:name,value});
 const check=(ok,message)=>{if(!ok)throw Error(message)};
 const wait=async(fn,ms=20000)=>{
  const until=Date.now()+ms;
  while(!fn()){
   if(Date.now()>until)throw Error('超时 · '+fn+' · '+($('precisionStatus')?.textContent||$('toast')?.textContent));
   await new Promise(r=>setTimeout(r,60))
  }
 };
 window.addEventListener('error',e=>errors.push(e.message));
 window.addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
 window.testChunk=chunk=>parts.push(VideoMatte.bytes(chunk));
 const output=ext=>ext==='mp4'?window.testMovie:window.testProject;
 window.testSize=ext=>output(ext)?.size||0;
 window.testRead=async (offset,ext)=>{
  window.testBlock=null;
  const bytes=await output(ext).slice(offset,offset+512*1024).arrayBuffer();
  window.testBlock=VideoMatte.encode(new Uint8Array(bytes))
 };
 // Reopen a saved v3 layer. Exercise either an edit.18 upgrade with a
 // confirmed region, or a new object with a single propagated brush.
 async function recoverProject(cfg,started,operations){
  const project=await ProjectFile.load(new Blob(parts.splice(0)));
  newDoc(project.doc,project.pool,project.frame);
  await previewFrames.ready();
  const original=JSON.stringify(doc),p=doc.parts.at(-1),old=p.mask.track;
  const priorRecipe=MatteRecipe.start(old),target=old.samples[cfg.offset][0],index=priorRecipe.visible.length;
  const asset=pool[p.asset],initial=priorRecipe.frames;
  let reads=0;
  chrome.webview.addEventListener('message',e=>{
   const m=e.data;
   if(m.type==='more')reads++;
   if(m.type!=='event')return;
   const event=JSON.parse(m.data);
   if(event.error)errors.push(event.error);
   if(event.report)operations.push({...event.report,reads});
   if(event.message)qa('status',event.message)
  });
  PrecisionUI.open(EditModel.item(doc,{lane:p.lane,id:p.id}),true,false,true);
  const canvas=$('precisionCanvas'),offset=$('precisionOffset');
  await wait(()=>!!canvas?.dataset.frame);
  offset.value=cfg.offset;offset.onchange();
  await wait(()=>+canvas.dataset.frame===target);
  const change=(id,value)=>{
   const el=$(id);el.value=value;
   el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'))
  };
  change('precisionMode','alpha');
  const shot=()=>canvas.toDataURL(),before=shot();
  if(cfg.polish)check(!old.refine,'请使用尚未精修的原片工程');
  else{
   $('rfCreate').click();
   check(+$('rfLayer').value===index,'未新建独立物件');
   change('rfSpan',cfg.span);$('rfAuto').click();
   check($('rfAuto').checked,'未启用自动传播')
  }
  change('rfSize',cfg.diameter);
  canvas.setPointerCapture=()=>{};
  const hit=(type,[x,y])=>{
   const rect=canvas.getBoundingClientRect();
   canvas.dispatchEvent(new PointerEvent(type,{button:0,pointerId:2,
    clientX:rect.x+rect.width*x/old.w,clientY:rect.y+rect.height*y/old.h,cancelable:true}))
  };
  if(cfg.samples){
   for(const [tool,x,y] of cfg.samples){
    check(['sample','sampleFg'].includes(tool),'取色类型无效');
    document.querySelector('[data-brush="'+tool+'"]').click();
    hit('pointerdown',[x,y]);hit('pointerup',[x,y])
   }
   change('rfTolerance',cfg.tolerance)
  }
  const tool=cfg.polish?'protect':cfg.samples?'recover':'infer';
  document.querySelector('[data-brush="'+tool+'"]').click();
  hit('pointerdown',cfg.points[0]);
  cfg.points.slice(1).forEach(pt=>hit('pointermove',pt));
  hit('pointerup',cfg.points.at(-1));
  await wait(()=>!$('precisionGo').disabled,180000);
  if(cfg.polish){
   check(before===shot()&&operations.length===0,'确认保护改变了原始轮廓');
   $('rfPolish').click();
   await wait(()=>!$('precisionGo').disabled,900000)
  }
  const after=shot();
  qa('repair',$('precisionStatus').innerText);
  check(after!==before&&operations.length===(cfg.polish||cfg.samples?1:2)&&!$('precisionStatus').classList.contains('warn'),$('precisionStatus').innerText);
  check(operations[0].reads===reads,'传播重复传输原片');
  $('rfUndo').click();check(shot()===before,'撤回补笔失败');
  $('rfRedo').click();check(shot()===after,'补笔重做失败');
  if(cfg.polish){
   $('rfCompare').click();check(shot()===before,'与旧版本初始帧不一致');
   $('rfCompare').click();check(shot()===after,'恢复精修后不一致')
  }else{
   $('rfShow').click();check(shot()===before,'隐藏补充物件不一致');
   $('rfUndo').click();check(shot()===after,'重新显示不一致')
  }
  check(JSON.stringify(doc)===original,'草稿影响工程');
  $('precisionGo').click();
  await wait(()=>!$('precisionView')||!$('precisionGo').disabled,120000);
  check(!$('precisionView'),'应用失败 · '+$('toast').innerText);
  const track=doc.parts.at(-1).mask.track,saved=JSON.stringify(doc);
  check(doc.parts.length===project.doc.parts.length&&VideoMatte.valid(track),'未原位更新主体层');
  historyStep(true);check(JSON.stringify(doc)===original,'应用撤回失败');
  historyStep(false);check(JSON.stringify(doc)===saved,'应用重做失败');
  const {blob}=ProjectFile.save(doc,pool,f),loaded=await ProjectFile.load(blob);
  check(JSON.stringify(loaded.doc)===saved&&loaded.pool[p.asset-8].file.size===asset.file.size,'重开后工程改变');
  const changed=[];
  let protectedPixels=0,protectedChanges=0;
  for(const [i,row] of track.refine.frames.entries()){
   const layer=row.layers[index],prior=initial[i];
   check(JSON.stringify(MatteRecipe.output(track,track.refine,row))===JSON.stringify(track.samples[i]),'重组不一致 '+i);
   if(cfg.polish){
    const body=row.layers[0];
    check(body.base===old.samples[i][3]&&row.layers.length===1,'改变旧工程原始蒙版 '+i);
    check((row.n===target)===!!body.guard,'确认区域范围异常 '+i);
    if(track.samples[i][3]!==body.base)changed.push(i);
    if(body.guard){
     const guard=MatteRecipe.decode(track,body.guard),raw=MatteRecipe.decode(track,body.base);
     const actual=MatteRecipe.decode(track,track.samples[i][3]),auto=MatteRecipe.decode(track,body.auto??body.base);
     for(let j=0;j<guard.length;j++)if(guard[j]){
      check(raw[j]===actual[j],'自动精修改写了已确认像素 '+j);
      protectedPixels++;if(raw[j]!==auto[j])protectedChanges++
     }
    }
    continue
   }
   check(JSON.stringify(prior)===JSON.stringify({...row,layers:row.layers.slice(0,prior.layers.length)}),'改变已有图层 '+i);
   if(layer?.mask){
    check(row.n===target?!!layer.guard:!layer.guard,'传播确认区错误 '+i);
    check(!cfg.span||Math.abs(row.n-target)<=cfg.span,'超出指定范围 '+i);
    changed.push(i)
   }else check(JSON.stringify(track.samples[i])===JSON.stringify(old.samples[i]),'未传播帧发生变化 '+i)
  }
  if(cfg.polish)check(operations[0].count===initial.length&&protectedChanges>0&&changed.length>0,'旧工程确认区内没有验证到变化');
  else{
   check(changed.includes(cfg.offset)&&changed.length===operations[cfg.samples?0:1].count+1,'传播数量与工程不符');
   if(cfg.samples){
    check(track.refine.foreground.length&&track.refine.frames[cfg.offset].layers[index].originalRGB,'前景取色未保存');
    check(changed.some(i=>i<cfg.offset)&&changed.some(i=>i>cfg.offset),'未验证双向传播')
   }
  }
  window.testProject=blob;
  window.testResult={pass:!errors.length,operations,changed,protectedPixels,protectedChanges,reads,errors,frames:initial.length,
   bytes:blob.size,elapsed:(Date.now()-started)/1000}
 }
 // Use an already analyzed project to exercise the actual desktop inspector.
 async function curvesProject(started){
  const project=await ProjectFile.load(new Blob(parts.splice(0)));
  newDoc(project.doc,project.pool,project.frame);
  await previewFrames.ready();
  check(PrecisionBridge.local&&$('openSubjectCurves'),'未找到本机主体入口');
  $('openSubjectCurves').click();
  await previewFrames.ready();
  const before=canvas.toDataURL(),source=selectedMedia().source;
  check(source.mask.track.v===3&&!source.mix?.effects.length,'需要未添加特效的原片主体');
  const pick=kind=>document.querySelector('[data-accent="'+kind+'"]').click();
  pick('outline');pick('outer');
  const value=$('scValue');
  value.value='87';value.dispatchEvent(new Event('change'));
  await previewFrames.ready();
  const after=canvas.toDataURL(),p=selectedMedia();
  check(p.source.mask===source.mask&&p.source.gain===source.gain,'原片蒙版或增益改变');
  check(before!==after&&$('scPlot').querySelectorAll('[data-p]').length===3,'曲线或预览缺失');
  const amount=()=>SceneFX.at(selectedMedia().source.mix.effects[1],'amount',f-p.start);
  check(amount()===87,'峰值未保存');
  $('undo').click();check(amount()===95,'调节撤销失败');
  $('redo').click();check(amount()===87,'调节重做失败');
  const {blob}=ProjectFile.save(doc,pool,f),loaded=await ProjectFile.load(blob);
  newDoc(loaded.doc,loaded.pool,loaded.frame);
  await previewFrames.ready();
  check(canvas.toDataURL()===after,'本机重开预览像素不同');
  window.testProject=blob;
  window.testResult={pass:!errors.length,errors,frame:f,keys:p.source.mix.effects[1].keys.amount,
   samples:source.mask.track.samples.length,bytes:blob.size,elapsed:(Date.now()-started)/1000}
 }
 async function rhythmProject(started){
  const project=await ProjectFile.load(new Blob(parts.splice(0)));
  newDoc(project.doc,project.pool,0);
  const {clips,parts:layers,marks}=doc;
  check(PrecisionBridge.local&&span(doc)>=90&&!doc.rhythm,'需要至少 3 秒且没有音乐卡点的本机工程');
  const press=key=>document.body.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));
  const timings=[];
  document.querySelector('[data-mode="rhythm"]').click();
  $('play').click();
  for(const [rate,key] of [[1,' '],[.5,'j'],[.1,' ']]){
   const from=f;
   document.querySelector('[data-rate="'+rate+'"]').click();
   await wait(()=>playing&&f>=from+3);
   const at=f,start=performance.now();
   press(key);
   timings.push({rate,at,hit:doc.rhythm?.hits.at(-1)?.at,ms:performance.now()-start});
   check(playing&&clockRate===rate&&doc.rhythm?.hits.length===timings.length,'打点打断了播放或未写入');
   check(timings.at(-1).hit>=at&&timings.at(-1).hit<=at+1,'卡点与播放头错位');
   if(rate===.1)check(timings.at(-1).hit===at,'十分之一速打点偏差');
   await wait(()=>f>at)
  }
  press('Enter');check(!playing,'回车未停播');
  $('undo').click();check(doc.rhythm.hits.length===2,'卡点撤销失败');
  $('redo').click();check(doc.rhythm.hits.length===3,'卡点重做失败');
  check(doc.clips===clips&&doc.parts===layers&&doc.marks===marks,'原图层、运镜或标记发生变化');
  const black=doc.rhythm.hits.find(h=>h.kind==='black');
  go(black.at+5);await previewFrames.ready();
  const pixels=g.getImageData(0,0,canvas.width,canvas.height).data;
  for(let i=0;i<pixels.length;i+=4)if(pixels[i]||pixels[i+1]||pixels[i+2])throw Error('全黑帧仍有可见像素');
  go(doc.rhythm.hits[0].at);await previewFrames.ready();
  const image=canvas.toDataURL(),{blob}=ProjectFile.save(doc,pool,f);
  const reopened=await ProjectFile.load(blob);
  newDoc(reopened.doc,reopened.pool,reopened.frame);await previewFrames.ready();
  check(canvas.toDataURL()===image,'本机重开振动画面发生变化');
  window.testProject=blob;
  window.testResult={pass:!errors.length,errors,timings,frames:span(doc),bytes:blob.size,elapsed:(Date.now()-started)/1000}
 }
 async function cameraProject(cfg,started){
  const project=await ProjectFile.load(new Blob(parts.splice(0)));
  newDoc(project.doc,project.pool,project.frame);await previewFrames.ready();
  const part=Tracks.items(doc,false).find(q=>Tracks.isTitle(q.lane)&&q.source.anchor25);
  if(part){
   trackUI.select(part);mode='edit';panel='controls';inspect();buttons()
  }else $('anchorAdd').click();
  if(cfg.title){
   $('anchorText').value=cfg.title;$('anchorText').dispatchEvent(new Event('change'))
  }
  const binding=()=>Tracks.find(doc,trackUI.selection).source.anchor25;
  const original=JSON.stringify(doc);
  const reports=[],summary={};
  chrome.webview.addEventListener('message',({data:m})=>{
   if(m.type!=='event')return;
   const e=JSON.parse(m.data);
   if(e.report)reports.push(e.report);
   if(e.error)errors.push(e.error);
   if(e.message)qa('camera',e.message)
  });
  function start(){
   $('anchorCamera').click();check($('cameraLens'),'未打开相机设置');
   if(cfg.fov){
    $('cameraLens').value=cfg.rotation?'rotation':'fixed';$('cameraLens').dispatchEvent(new Event('change'));
    $('cameraFov').value=cfg.fov
   }
   $('cameraStart').click();
   check($('anchorCancel')&&!$('shade').hidden,'未启动相机')
  }
  if(cfg.cancel){
   start();$('anchorCancel').click();
   check(JSON.stringify(doc)===original,'取消相机写入历史');
   await new Promise(r=>setTimeout(r,500))
  }
  start();
  await wait(()=>$('shade').hidden||$('spCanvas')&&!$('spApply').disabled||errors.length,240000);
  check(!$('shade').hidden&&$('spCanvas')&&reports.length,'未收到解算 · '+$('toast').textContent);
  check(JSON.stringify(doc)===original,'相机草稿写入了工程');
  check(reports.at(-1).engine==='camera','相机分析报告错误');
  if(cfg.depth){
   $('spDepth').value=cfg.depth;$('spDepth').dispatchEvent(new Event('input'))
  }
  if(cfg.scale){
   $('spSize').value=cfg.scale;$('spSize').dispatchEvent(new Event('input'))
  }
  if(cfg.spot){
   const el=$('spCanvas'),r=el.getBoundingClientRect(),a=pool[picture().c.asset],k=Math.min(el.width/a.width,el.height/a.height);
   el.setPointerCapture=()=>{};
   for(const name of ['pointerdown','pointerup'])el.dispatchEvent(new PointerEvent(name,{pointerId:8,button:0,
    clientX:r.left+r.width*(.5+(cfg.spot[0]-a.width/2)*k/el.width),
    clientY:r.top+r.height*(.5+(cfg.spot[1]-a.height/2)*k/el.height)}))
  }
  check(!$('spFacing'),'新建悬空不应提供旧版转向开关');
  $('spCheck').click();
  await wait(()=>!$('spApply').disabled,20000);
  summary.check=$('spFrame').textContent;
  check(JSON.stringify(doc)===original,'换角度写入工程');
  $('spApply').click();
  check($('shade').hidden,'提交失败 · '+$('spInfo')?.textContent);
  await previewFrames.ready();
  const b=binding();
  check(b?.v===3&&b.mode==='pin'&&Anchor25.valid(b,pool[b.asset]),'相机绑定无效');
  check(b.air.card?.v===1&&!b.air.facing,'新建悬空必须固定世界朝向');
  const placed=JSON.stringify(doc);
  $('undo').click();
  check(JSON.stringify(doc)===original,'相机撤销错误');
  $('redo').click();await previewFrames.ready();
  check(JSON.stringify(doc)===placed,'相机重做错误');
  const camera=b.air.camera;
  summary.points=camera.samples.length;
  summary.ref=camera.reference;
  summary.solved=camera.frames.length;
  summary.depth=b.air.depth;
  summary.center=b.air.center;
  if(cfg.spot)check(Math.hypot(...summary.center.map((v,i)=>v-cfg.spot[i]))<.1,'悬空位置没有落在点击位置');
  summary.placementSeconds=(Date.now()-started)/1000;
  if(cfg.review)await reviewAnchor(summary);
  await finishAnchor(cfg,started,reports,summary)
 }
 async function anchorProject(cfg,started){
  const project=await ProjectFile.load(new Blob(parts.splice(0)));
  newDoc(project.doc,project.pool,project.frame);
  await previewFrames.ready();
  if(cfg.replay){
   const before=JSON.stringify(doc),summary={};
   const part=Tracks.items(doc,false).find(p=>Tracks.isTitle(p.lane)&&p.source.anchor25);
   check(part,'工程没有已定位的标题');
   trackUI.select(part);mode='edit';panel='controls';inspect();buttons();
   check(PrecisionBridge.local&&$('anchorReviewOpen'),'请用含空间字的本机工程复测');
   await reviewAnchor(summary);
   check(JSON.stringify(doc)===before,'试播不应写入工程');
   window.testResult={pass:!errors.length,errors,summary,elapsed:(Date.now()-started)/1000};
   return
  }
  check(PrecisionBridge.local&&$('anchorAdd'),'需要有主体的本机视频工程');
  const reports=[];
  chrome.webview.addEventListener('message',({data:m})=>{
   if(m.type!=='event')return;
   const e=JSON.parse(m.data);
   if(e.report)reports.push(e.report);
   if(e.error)errors.push(e.error);
   if(e.message)qa('status',e.message)
  });
  $('anchorAdd').click();
  if(cfg.title){
   $('anchorText').value=cfg.title;
   $('anchorText').dispatchEvent(new Event('change'));
   $('anchorGlow').click();
   check($('anchorGlow').classList.contains('on'),'文字发光未启用')
  }
  check($('anchorPin').classList.contains('on'),'应默认悬空');
  const binding=()=>Tracks.find(doc,trackUI.selection)?.source.anchor25;
  const el=$('anchorGuides');
  el.setPointerCapture=()=>{};
  const point=(event,[x,y])=>{
   const a=pool[picture().c.asset],box=mainBox(doc,f,pool),rect=canvas.getBoundingClientRect();
   const pt=AnchorRender.toScene(box,a,[x,y]);
   el.dispatchEvent(new PointerEvent(event,{button:0,pointerId:5,cancelable:true,
    clientX:rect.left+(pt.x+960)*rect.width/1920,clientY:rect.top+(pt.y+540)*rect.height/1080}))
  };
  function track(engine){
   $('anchorEngine').value=engine;
   $(cfg.spot?'anchorSpot':'anchorTrack').click();check(!el.hidden,'未能进入选框');
   point('pointerdown',cfg.spot||cfg.region[0]);
   if(!cfg.spot)point('pointermove',cfg.region[1]);
   point('pointerup',cfg.spot||cfg.region[1]);
   check(!!$('anchorProgress'),'未发起追踪')
  }
  if(!cfg.movie){
   track('lk');$('anchorCancel').click();check(!binding(),'取消仍然提交')
  }
  for(const engine of cfg.engines){
   track(engine);
   await wait(()=>$('shade').hidden,300000);
   check(binding()?.tracks.pin.engine===engine,'未收到 '+engine+' · '+$('toast').textContent);
   check(binding().mode==='pin'&&binding().tracks.plane.mode==='plane','双模式缺失');
   const report=reports.at(-1);
   check(report?.refined&&binding().refined&&binding().v===2,'未收到精定位轨迹');
   check(cfg.noMatte?report.foreground===0:report.foreground>0,'反选前景计数错误');
   if(cfg.spot){
    const pose=AnchorRender.current(doc,f,pool,binding());
    check(pose.position.every((v,i)=>Math.abs(v-cfg.spot[i])<=1),'未在点击处放字')
   }
   $('anchorPlane').click();
   await previewFrames.ready();
   check(binding().mode==='plane','未切换到四角');
   $('anchorPin').click()
  }
  if(cfg.mode==='plane')$('anchorPlane').click();
  if(cfg.fixed)$('anchorFixed').click();
  if(cfg.corners){
   check($('anchorWhole').classList.contains('on'),'未默认整段摆放');
   for(const id of cfg.order||[0,1,2,3]){
    const pose=AnchorRender.current(doc,f,pool,binding());
    const button=el.querySelector('[data-anchor-handle="'+id+'"]');
    const pt=AnchorRender.toScene(mainBox(doc,f,pool),pool[picture().c.asset],pose.corners[id]);
    const rect=canvas.getBoundingClientRect();
    button.dispatchEvent(new PointerEvent('pointerdown',{button:0,pointerId:5,cancelable:true,bubbles:true,
     clientX:rect.left+(pt.x+960)*rect.width/1920,clientY:rect.top+(pt.y+540)*rect.height/1080}));
    point('pointermove',cfg.corners[id]);point('pointerup',cfg.corners[id]);
    const after=AnchorRender.current(doc,f,pool,binding());
    check(after.corners[id].every((v,i)=>Math.abs(v-cfg.corners[id][i])<.1),'角点摆放失败 · '+id)
   }
  }
  const b=binding(),rows=b.tracks.pin.frames;
  const summary={alerts:rows.filter(q=>Anchor25.sample(b,q.frame).reason).length,
   holds:rows.filter(q=>Anchor25.sample(b,q.frame).hold).length,frames:rows.length,
   mode:b.mode,edits:Anchor25.active(b).manual.length};
  check(!summary.edits,'整段摆放不应生成局部修正');
  await previewFrames.ready();
  if(cfg.review)await reviewAnchor(summary);
  await finishAnchor(cfg,started,reports,summary)
 }
 async function reviewAnchor(summary){
   const at=f,count=span(doc),seen=[],live=[],refresh=[],start=performance.now();
   let prev=start,ready=0,longest=0;
   $('anchorReviewOpen').click();
   const view=$('arView');
   const monitor=new MutationObserver(()=>{
    const time=performance.now();
    if(seen.length)longest=Math.max(longest,time-prev);
    else ready=time-start;
    prev=time;seen.push(Number(view.dataset.frame))
   });
   monitor.observe(view,{attributeFilter:['data-frame']});
   await wait(()=>$('arPlay')?.textContent==='播放',90000);
   monitor.disconnect();
   check(seen.length===count&&seen.every((n,i)=>n===i),'逐帧试播漏帧');
   summary.review={frames:seen.length,ready,play:prev-start-ready,longest};
   $('close').click();
   check(f===at&&!$('arView'),'试播关闭后播放头改变');
   go(0);await previewFrames.ready();
   if(loop)$('loop').click();
   let raf;
   function sample(){
    if(!playing)return;
    const n=Number(canvas.dataset.frame);
    if(n!==refresh.at(-1)?.[0])refresh.push([n,performance.now()]);
    raf=requestAnimationFrame(sample)
   }
   const watcher=new MutationObserver(()=>{
    if(!playing)return;
    live.push(Number(canvas.dataset.frame));
    if(!raf)raf=requestAnimationFrame(sample)
   });
   watcher.observe(canvas,{attributeFilter:['data-frame']});
   $('play').click();
   await wait(()=>!playing,45000);
   await previewFrames.ready();watcher.disconnect();cancelAnimationFrame(raf);
   check($('frameError').hidden&&live[0]===0&&Number(canvas.dataset.frame)===count-1&&
    live.every((n,i)=>!i||n>=live[i-1]),'实时播放帧序错误');
   const indices=Array.from({length:count},(_,i)=>i),displayed=new Set(refresh.map(s=>s[0]));
   const delays=refresh.slice(2).map((s,i)=>s[1]-refresh[i+1][1]).sort((a,b)=>a-b);
   summary.live={frames:new Set(live).size,missing:indices.filter(n=>!live.includes(n)),
    missedRefresh:indices.filter(n=>!displayed.has(n)),p95:delays[Math.floor(delays.length*.95)],longest:delays.at(-1)};
   qa('reviewed',{live:summary.live,review:summary.review});
   go(at);await previewFrames.ready()
 }
 async function finishAnchor(cfg,started,reports,summary){
  const before=canvas.toDataURL(),{blob}=ProjectFile.save(doc,pool,f),loaded=await ProjectFile.load(blob);
  newDoc(loaded.doc,loaded.pool,loaded.frame);
  await previewFrames.ready();
  check(canvas.toDataURL()===before,'锚点工程重开像素不同');
  window.testProject=blob;
  if(cfg.movie){
   // Use the regular export dialog and encoder. Only replace the OS file picker.
   const create=URL.createObjectURL,files=new Map();
   URL.createObjectURL=file=>{
    const url=create.call(URL,file);
    files.set(url,file);
    return url
   };
   const capture=e=>{
    if(e.target.download?.endsWith('.mp4')){
     e.preventDefault();
     window.testMovie=files.get(e.target.href)
    }
   };
   document.addEventListener('click',capture,true);
   const begin=Date.now();
   $('export').click();
   check($('movieSize').value==='1080'&&$('movieQuality').value==='high','导出设置错误');
   summary.sound=$('movieAudio').checked;
   qa('encoding',summary);
   $('makeMovie').click();
   try{
    await wait(()=>window.testMovie||$('movieInfo').classList.contains('invalid')||errors.length,300000)
   }finally{
    URL.createObjectURL=create;
    document.removeEventListener('click',capture,true)
   }
   check(window.testMovie?.size>10000,'导出未完成 · '+$('movieInfo').textContent);
   summary.bytes=window.testMovie.size;
   summary.encodeSeconds=(Date.now()-begin)/1000;
   qa('exported',summary)
  }
  window.testResult={pass:!errors.length,errors,reports,summary,elapsed:(Date.now()-started)/1000}
 }
 window.testStart=async raw=>{
  const started=Date.now();
  let report,dragged,previewSeconds,refine,reads=0;
  const itemFrames=new Set();
  const operations=[];
  try{
   const cfg=JSON.parse(raw);
   if(cfg.camera)return await cameraProject(cfg,started);
   if(cfg.rhythm)return await rhythmProject(started);
   if(cfg.anchor)return await anchorProject(cfg,started);
   if(cfg.curves)return await curvesProject(started);
   if(cfg.project)return await recoverProject(cfg,started,operations);
   const asset=new File(parts.splice(0),cfg.still?'Subject.jpg':'Subject.mp4',{type:cfg.still?'image/jpeg':'video/mp4'});
   await importMedia([asset]);
   check(pool.length===9,$('dialog').innerText||'素材未导入');
   showAsset(8);$('startAsset').click();
   const a=pool[8],c=doc.clips[0];
   c.d=cfg.d||c.d;if(!cfg.still)c.sourceIn=cfg.sourceIn||0;
   render();go(cfg.frame??Math.floor(c.d/2));
   await previewFrames.ready();
   check(validate(doc,ProjectFile.describe(pool)),'测试工程无效');
   const target=cfg.still?0:TimeMap.frame(c,f,a),original=JSON.stringify(doc);
   qa('source',[a.width,a.height,a.fps,a.nativeFrames,c.sourceIn,c.d,target]);
   chrome.webview.addEventListener('message',e=>{
    const m=e.data;
    if(m.type==='event'){
     const event=JSON.parse(m.data);
     if(event.sample&&event.detail?.layers.slice(1).some(l=>l.auto??l.base))itemFrames.add(event.sample[0]);
     if(event.preview){previewSeconds=(Date.now()-dragged)/1000;qa('previewSeconds',previewSeconds)}
     if(event.report){
      if(event.report.device)report=event.report;
      else operations.push(event.report)
     }
     if(event.error)errors.push(event.error);
     if(event.message&&events.at(-1)!==event.message){
      events.push(event.message);
      if(!event.message.includes(' / ')||events.length%18===0)qa('status',event.message)
     }
    }else if(m.type==='more')reads++;
    else qa('bridge',m.type)
   });
   async function draw(extra){
    if(extra){
     $('precisionSeek').value=extra.n;
     $('precisionSeek').oninput();
     $('precisionAdd').click()
    }else $('precisionOpen').click();
    await wait(()=>$('precisionCanvas')?.dataset.frame===String(extra?.n??target));
    const canvas=$('precisionCanvas'),r=canvas.getBoundingClientRect();
    const [x,y,u,v]=extra?.box||cfg.box||[.34*a.width,.04*a.height,.66*a.width,.97*a.height];
    // Synthetic events do not own an OS pointer capture.
    canvas.setPointerCapture=()=>{};
    const pt=(type,x,y)=>canvas.dispatchEvent(new PointerEvent(type,{pointerId:1,button:0,
     clientX:r.x+r.width*x/a.width,clientY:r.y+r.height*y/a.height,cancelable:true}));
    dragged=Date.now();
    pt('pointerdown',x,y);pt('pointermove',u,v);pt('pointerup',u,v);
    check(!$('precisionMeter').hidden,'未启动跟踪 · '+$('precisionStatus').innerText)
   }
   if(cfg.cancel){
    await draw();
    // The first event follows a cold start of the local Python / CUDA worker.
    await wait(()=>events.length>0||$('precisionStatus').classList.contains('warn'),120000);
    $('precisionCancel').click();
    check(JSON.stringify(doc)===original,'取消修改了工程');
    qa('cancel',true)
   }
   await draw();
   $('precisionBack').click();
   await wait(()=>$('precisionDock')&&!$('precisionDock').textContent.includes('%'),1500000);
   $('precisionDock').click();
   check(!$('precisionGo').hidden,$('precisionStatus').textContent);
   if(cfg.extra){
    itemFrames.clear();
    await draw(cfg.extra);
    await wait(()=>!$('precisionGo').hidden||$('precisionStatus').classList.contains('warn'),1500000);
    check(!$('precisionReturn').hidden&&$('precisionReturn').innerText==='撤回补框',$('precisionStatus').textContent);
    check($('precisionStatus').innerText.includes('2 处指定'),'额外指定未保留');
    check($('precisionCanvas').dataset.frame===String(cfg.extra.n)&&+$('precisionSeek').value===cfg.extra.n,'补框后复查帧与原片不对应');
    qa('correction',$('precisionStatus').innerText)
   }
   if(cfg.checkItem||report?.separated){
    // Completing a correction keeps the viewer on its own source frame.
    if(cfg.extra){
     $('precisionSeek').value=target;$('precisionSeek').oninput()
    }
    await wait(()=>$('precisionCanvas').dataset.frame===String(target));
    check(!$('precisionItems').hidden,'未提供完整轮廓');
    if(!cfg.checkItem&&target!==+$('precisionSeek').value)throw Error('复查帧与原片不对应');
    const at=cfg.checkItem||itemFrames.has(target)?target:[...itemFrames][0]??report.firstItem;
    if(at!==target){
     $('precisionSeek').value=at;$('precisionSeek').oninput();
     await wait(()=>$('precisionCanvas').dataset.frame===String(at))
    }
    const signature=()=>$('precisionCanvas').toDataURL();
    const before=signature();
    $('precisionInclude').click();
    check(signature()!==before,'切换手持物未生效');
    $('precisionInclude').click();
    check(signature()===before,'切回人物轮廓不一致');
    if(at!==target){
     $('precisionSeek').value=target;$('precisionSeek').oninput();
     await wait(()=>$('precisionCanvas').dataset.frame===String(target))
    }
    qa('toggle',report.separated)
   }
   if(cfg.refine){
    const beforeReads=reads;
    const spec=cfg.refine,canvas=$('precisionCanvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
    const mode=name=>{const sel=$('precisionMode');sel.value=name;sel.onchange({target:sel})};
    const seek=async n=>{
     $('precisionSeek').value=n;$('precisionSeek').oninput();
     await wait(()=>canvas.dataset.frame===String(n))
    };
    const change=(id,val)=>{
     const el=$(id);el.value=val;el.dispatchEvent(new Event('input'));el.dispatchEvent(new Event('change'))
    };
    const signature=()=>canvas.toDataURL();
    const stroke=async(tool,points,diameter=16,abort=false)=>{
     const brush=document.querySelector('[data-brush="'+tool+'"]');
     check(brush&&!$('rfPane').hidden,'未找到画笔 '+tool);
     brush.click();change('rfSize',diameter);
     const rect=canvas.getBoundingClientRect();
     canvas.setPointerCapture=()=>{};
     const hit=(e,[x,y])=>canvas.dispatchEvent(new PointerEvent(e,{button:0,pointerId:2,
      clientX:rect.x+rect.width*x/a.width,clientY:rect.y+rect.height*y/a.height,cancelable:true}));
     hit('pointerdown',points[0]);points.slice(1).forEach(p=>hit('pointermove',p));hit('pointerup',points.at(-1));
     if(abort){check(!$('rfAbort').hidden,'未出现停止计算');$('rfAbort').click()}
     await wait(()=>!$('precisionGo').disabled,120000);
     qa('stroke',[tool,$('precisionStatus').innerText]);
     check(!$('precisionStatus').classList.contains('warn'),tool+' · '+$('precisionStatus').textContent)
    };
    await seek(target);
    check(!$('rfBar').hidden&&$('rfEnabled').checked,'未默认精修');
    mode('alpha');
    const result=signature(),calls=operations.length;
    $('rfCompare').click();const raw=signature();$('rfCompare').click();
    check(raw!==result&&signature()===result,'原始结果和精修结果比对失败');
    change('rfStrength',0);check(signature()===raw,'强度 0 不等于原始');
    change('rfStrength',42);check(signature()!==raw&&signature()!==result,'强度混合无效');
    change('rfStrength',100);
    check(signature()===result&&operations.length===calls,'参数拖动更改默认轮廓或触发重算');
    $('rfAdvanced').click();
    for(const name of ['black','white','custom','cut','image','tint','alpha'])mode(name);
    $('precisionZoom').click();$('precisionZoom').click();check($('precisionZoom').innerText==='4×','未放大');
    $('precisionZoom').click();
    await stroke('sample',[[10,8]]);await stroke('sample',[[a.width/2,a.height/2]]);
    check($('rfSwatches').childElementCount===2,'吸管多色采样失败');
    await stroke('recompute',spec.edge,40,true);
    check(signature()===result&&$('precisionStatus').textContent.includes('停止'),'中止改变了草稿');
    await stroke('recompute',spec.edge,40);
    check(signature()!==result,'局部重算未改变边缘');
    $('rfUndo').click();check(signature()===result,'重算撤销不一致');
    $('rfPolish').click();
    await wait(()=>!$('precisionGo').disabled,120000);
    check(!$('precisionStatus').classList.contains('warn')&&operations.at(-1).count===report.count,
     '按原片重算失败 · '+$('precisionStatus').innerText);
    $('rfUndo').click();check(signature()===result,'撤销整段精修不一致');
    if(spec.missing){
     $('rfCreate').click();
     await stroke('infer',spec.missing,spec.diameter||32);
     check(signature()!==result,'新物件无效');
     const added=signature();
     $('rfShow').click();check(signature()===result,'隐藏新物件不一致');
     $('rfShow').click();check(signature()===added,'恢复新物件不一致');
     $('rfUndo').click();$('rfUndo').click();check(signature()===added,'逐步回退不一致');
     refine={added:true}
    }
    if(spec.patch){
     const pt=spec.patch;
     $('rfCreate').click();
     await stroke('transfer',pt,12);
     check(signature()===result,'拆分物件导致合成变化');
     $('rfShow').click();check(signature()!==result,'手工划入物件未生效');
     $('rfUndo').click();$('rfUndo').click();$('rfUndo').click();
     check(signature()===result,'撤回手工分层失败');
     change('rfLayer',0);
     change('rfSpan',6);
     if(spec.colors){
      // Sample the original frame and verify that both a normal brush and
      // its propagated version remain reversible together with RGB locks.
      await stroke('sample',pt);
      change('rfTolerance',60);
      await stroke('colorOut',pt,12);
      check(signature()!==result,'颜色排除没有擦除采样位置');
      $('rfUndo').click();
      check(signature()===result,'撤销颜色排除未恢复');
      const start=operations.length;
      $('rfAuto').click();
      await stroke('colorKeep',pt,12);
      check(operations.length===start+1&&operations.at(-1).count>0,'颜色保护传播失败');
      qa('protectColor',operations.at(-1));
      $('rfUndo').click();$('rfAuto').click();
      check(signature()===result,'撤销颜色保护传播未恢复')
     }
     const count=operations.length;
     await stroke('protect',pt,14);
     $('rfPropagate').click();
     await wait(()=>!$('precisionGo').disabled,120000);
     check(operations.length===count+1&&operations.at(-1).count>0,$('precisionStatus').innerText);
     qa('spread',operations.at(-1));
     $('rfUndo').click();$('rfUndo').click();
     check(signature()===result,'撤销传播未恢复');
     $('rfAuto').click();
     await stroke('erase',pt,10);
     check(operations.length===count+2&&operations.at(-1).count>0&&signature()!==result,'自动传播失败');
     const applied=signature();
     $('rfUndo').click();check(signature()===result,'未一次回退涂抹与双向传播');
     $('rfRedo').click();check(signature()===applied,'传播重做后不一致');
     refine={...refine,spread:operations.at(-1).count}
    }
    $('rfDone').click();
    check(reads===beforeReads,'局部编辑重复传输了原片');
    check(JSON.stringify(doc)===original,'精修污染原始工程')
   }
   check(JSON.stringify(doc)===original,'草稿影响工程');
   const lock=doc.lock;doc.lock={...lock,v:true};$('precisionGo').click();doc.lock=lock;
   check($('precisionView')&&JSON.stringify(doc)===original,'锁轨检查失败');
   if(!$('precisionIssues').hidden)$('precisionNext').click();
   $('precisionMode').value='cut';$('precisionMode').onchange({target:$('precisionMode')});
   $('precisionGo').click();
   await wait(()=>!$('precisionView')||!$('precisionGo').disabled,120000);
   check(!$('precisionView'),'创建透明层失败 · '+$('toast').innerText);
   const layer=doc.parts.at(-1),track=layer.mask.track;
   check(track.v===3&&VideoMatte.valid(track)&&track.w===a.width&&track.h===a.height,'输出轮廓无效');
   const ok=JSON.stringify(doc);
   check(layer.gain===0&&layer.inheritMotion&&JSON.stringify(c)===JSON.stringify(doc.clips[0]),'原片或声音改变');
   historyStep(true);check(JSON.stringify(doc)===original,'撤销不一致');
   historyStep(false);check(JSON.stringify(doc)===ok,'重做不一致');
   const {blob}=ProjectFile.save(doc,pool,f);
   window.testProject=blob;
   const loaded=await ProjectFile.load(blob);
   check(JSON.stringify(loaded.doc)===ok&&(cfg.still?loaded.pool[0].src===a.src:loaded.pool[0].file.size===asset.size),'重开后内容不符');
   if(track.refine){
    for(let i=0;i<track.samples.length;i++){
     const row=MatteRecipe.output(track,track.refine,track.refine.frames[i]);
     check(JSON.stringify(row)===JSON.stringify(track.samples[i]),'精修层与冻结轮廓不符 · '+row[0])
    }
    if(refine?.spread){
     const propagated=track.refine.frames.filter(s=>s.n!==target&&s.layers.some(l=>l.mask&&!l.guard));
     check(propagated.length===refine.spread,'传播帧数与工程不符');
     refine.before=propagated.filter(s=>s.n<target).length;
     refine.after=propagated.length-refine.before
    }
    if(refine?.added)check(track.refine.frames[0].layers.at(-1).guard,'独立补充层未保存')
   }
   check(await blob.slice(0,7).text()==='RIFT06\n','工程格式不符');
   const anchors=track.samples.filter(s=>s[1]==='anchor').map(s=>s[0]);
   const states=track.samples.map(s=>s[1]);
   qa('reopen',blob.size);
   check(previewSeconds>0,'未收到首帧轮廓');
   window.testResult={pass:!errors.length,report,operations,refine,errors,reads,anchors,states,previewSeconds,frames:track.samples.length,
    first:track.samples[0][0],last:track.samples.at(-1)[0],bytes:blob.size,elapsed:(Date.now()-started)/1000}
  }catch(e){
   window.testResult={pass:false,errors,message:e.message,stack:e.stack,report,operations,events:events.slice(-5)}
  }
 }
})();
