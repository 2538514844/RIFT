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
 window.testRead=async offset=>{
  window.testBlock=null;
  const bytes=await window.testProject.slice(offset,offset+512*1024).arrayBuffer();
  window.testBlock=VideoMatte.encode(new Uint8Array(bytes))
 };
 window.testStart=async raw=>{
  const started=Date.now();
  let report,dragged,previewSeconds;
  try{
   const cfg=JSON.parse(raw);
   const asset=new File(parts.splice(0),'Subject.mp4',{type:'video/mp4'});
   await importMedia([asset]);
   check(pool.length===9,$('dialog').innerText||'素材未导入');
   showAsset(8);$('startAsset').click();
   const a=pool[8],c=doc.clips[0];
   c.d=cfg.d||c.d;c.sourceIn=cfg.sourceIn||0;
   render();go(cfg.frame??Math.floor(c.d/2));
   await previewFrames.ready();
   check(validate(doc,ProjectFile.describe(pool)),'测试工程无效');
   const target=TimeMap.frame(c,f,a),original=JSON.stringify(doc);
   qa('source',[a.width,a.height,a.fps,a.nativeFrames,c.sourceIn,c.d,target]);
   chrome.webview.addEventListener('message',e=>{
    const m=e.data;
    if(m.type==='event'){
     const event=JSON.parse(m.data);
     if(event.preview){previewSeconds=(Date.now()-dragged)/1000;qa('previewSeconds',previewSeconds)}
     if(event.report)report=event.report;
     if(event.error)errors.push(event.error);
     if(event.message&&events.at(-1)!==event.message){
      events.push(event.message);
      if(!event.message.includes(' / ')||events.length%18===0)qa('status',event.message)
     }
    }else if(m.type!=='more')qa('bridge',m.type)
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
    await wait(()=>events.length>0||$('precisionStatus').classList.contains('warn'));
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
    await draw(cfg.extra);
    await wait(()=>!$('precisionGo').hidden||$('precisionStatus').classList.contains('warn'),1500000);
    check(!$('precisionReturn').hidden&&$('precisionReturn').innerText==='撤回补框',$('precisionStatus').textContent);
    check($('precisionStatus').innerText.includes('2 处指定'),'额外指定未保留');
    qa('correction',$('precisionStatus').innerText)
   }
   if(cfg.checkItem||report?.separated){
    await wait(()=>$('precisionCanvas').dataset.frame===String(target));
    check(!$('precisionItems').hidden,'未提供完整轮廓');
    const signature=()=>$('precisionCanvas').toDataURL();
    const before=signature();
    $('precisionInclude').click();
    check(signature()!==before,'切换手持物未生效');
    $('precisionInclude').click();
    check(signature()===before,'切回人物轮廓不一致');
    qa('toggle',report.separated)
   }
   check(JSON.stringify(doc)===original,'草稿影响工程');
   const lock=doc.lock;doc.lock={...lock,v:true};$('precisionGo').click();doc.lock=lock;
   check($('precisionView')&&JSON.stringify(doc)===original,'锁轨检查失败');
   if(!$('precisionIssues').hidden)$('precisionNext').click();
   $('precisionMode').value='cut';$('precisionMode').onchange({target:$('precisionMode')});
   $('precisionGo').click();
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
   check(JSON.stringify(loaded.doc)===ok&&loaded.pool[0].file.size===asset.size,'重开后内容不符');
   check(await blob.slice(0,7).text()==='RIFT06\n','工程格式不符');
   const anchors=track.samples.filter(s=>s[1]==='anchor').map(s=>s[0]);
   const states=track.samples.map(s=>s[1]);
   qa('reopen',blob.size);
   check(previewSeconds>0,'未收到首帧轮廓');
   window.testResult={pass:!errors.length,report,errors,anchors,states,previewSeconds,frames:track.samples.length,
    first:track.samples[0][0],last:track.samples.at(-1)[0],bytes:blob.size,elapsed:(Date.now()-started)/1000}
  }catch(e){
   window.testResult={pass:false,errors,message:e.message,stack:e.stack,report,events:events.slice(-5)}
  }
 }
})();
