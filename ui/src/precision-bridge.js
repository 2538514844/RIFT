// A local WebView can pass a user-selected File by reference. Reopened
// projects carry a Blob slice. Pass its bytes unchanged, never a canvas.
const PrecisionBridge=(()=>{
 const VM=VideoMatte;
 const native=window.riftLocal===1&&window.chrome?.webview;
 const local=!!native;
 let serial=0;
 function analyze(asset,config,old,notify,signal){
  return local?desktop(original(asset),config,old,notify,signal):quick(asset,config,notify,signal)
 }
 const sources=new WeakMap(),ids=new WeakMap();
 let nextFile=0;
 function release(asset){
  const file=asset.file||sources.get(asset);
  if(file&&ids.has(file)){
   const id=ids.get(file);ids.delete(file);
   if(local)try{native.postMessage({id,op:'release'})}catch{}
  }
  sources.delete(asset)
 }
 function original(asset){
  if(asset.file)return asset.file;
  if(!sources.has(asset)){
   if(asset.kind!=='image'||!asset.src?.startsWith('data:image/'))throw Error('原图不可用');
   sources.set(asset,new Blob([VM.bytes(asset.src.slice(asset.src.indexOf(',')+1))]))
  }
  return sources.get(asset)
 }
 function revise(asset,config,notify,signal){
  if(!local)throw Error('局部模型和运动传播请使用本机版');
  return desktop(original(asset),config,null,notify,signal)
 }
 function anchor(asset,config,notify,signal){
  if(!local)throw Error('请用 RIFT-Local.exe 跟踪，或导入已有轨迹 JSON');
  return desktop(original(asset),config,null,notify,signal,true)
 }
 function desktop(file,config,old,notify,signal,tracking=false){
  return new Promise((resolve,reject)=>{
   const id=++serial,draft=tracking||config.edit||config.polish?null:Precision.draft(config,old),edits=new Map();
   const edgeDraft=config.edgeMode==='AB'?Precision.draft(config):null;
   let pos=0,ended=false,report,started=false,tracks;
   const send=message=>native.postMessage({id,...message});
   function done(error){
    if(ended)return;
    ended=true;
    signal.removeEventListener('abort',cancel);
    native.removeEventListener('message',receive);
    if(error){
     try{send({op:'cancel'})}catch{}
     reject(error)
    }else{
     try{
      if(!report)throw Error('分析器未能完成，请检查本机运行库');
      if(tracking){
       if(!tracks||report.count!==config.source.end-config.source.start)throw Error('锚点响应不完整');
       resolve({tracks,report});return
      }
      if(!draft){
       if(edits.size!==report.count||config.polish&&edits.size!==config.polish.length)throw Error('精修响应不完整');
       resolve({edits,report});return
      }
      const track=draft.finish();
      const inclusive=draft.inclusive.size?draft.finish(true):null;
      resolve({track,inclusive,report,edgeB:edgeDraft?.finish()})
     }catch(e){reject(e)}
    }
   }
   function cancel(){done(new DOMException('已取消','AbortError'))}
   async function receive({data:m}){
    if(ended||m?.id!==id)return;
    try{
     if(m.type==='error')throw Error(m.data);
     if(m.type==='more'){
      if(pos>=file.size||started)throw Error('原片读取进度无效');
      const bytes=new Uint8Array(await file.slice(pos,pos+768*1024).arrayBuffer());
      if(ended)return;
      if(!bytes.length)throw Error('无法读取原片');
      pos+=bytes.length;
      notify({message:'正在读取原片 · '+Math.floor(100*pos/file.size)+'%',progress:.01*pos/file.size});
      send({op:'chunk',data:VM.encode(bytes)})
     }else if(m.type==='running'){
      started=true;
      notify({message:'正在启动本机分析器',progress:.01})
     }else if(m.type==='event'){
      const e=JSON.parse(m.data);
      if(e.error)throw Error(e.error);
      if(e.anchor){
       if(!tracking||tracks)throw Error('锚点响应无效');
       tracks=e.anchor
      }
      if(e.patch){
       const [n,mask,value,tint]=e.patch;
       if(!config.edit||!Number.isInteger(n)||n<config.first||n>config.last||edits.has(n)||
          !Array.isArray(e.patch)||![3,4].includes(e.patch.length)||
          e.patch.length===4&&(!(config.edit.mode==='recompute'||config.edit.mode==='propagate'&&config.edit.tint)||
            !Array.isArray(tint)||tint.length!==3)||
          ![mask,value,...(tint||[])].every(alpha=>VM.validAlpha({w:config.w,h:config.h,alpha})))throw Error('局部结果无效');
       edits.set(n,{mask,value,...(tint?{tint}:{})})
      }
      if(e.polished){
       const [n,d]=e.polished;
       if(!config.polish||config.polish[edits.size]?.[0]!==n||edits.has(n)||
         !VM.validDetail(d,config.w,config.h))throw Error('重算图层无效');
       edits.set(n,d)
      }
      if(e.sample){
       draft.add(e.sample,e.inclusive,e.detail);
       if(edgeDraft){
        const layer=e.edgeB?.layers?.[0];
        if(!layer||!e.detail||layer.base!==e.detail.layers[0].base)throw Error('A/B 缺帧或原始蒙版不一致');
        edgeDraft.add([...e.sample.slice(0,3),layer.auto??layer.base],undefined,e.edgeB)
       }
      }
      if(e.report)report=e.report;
      notify(e)
     }else if(m.type==='exit')done()
    }catch(error){done(error)}
   }
   if(signal.aborted)return cancel();
   signal.addEventListener('abort',cancel,{once:true});
   native.addEventListener('message',receive);
   if(!ids.has(file))ids.set(file,++nextFile);
   const request={op:tracking?'beginAnchor':'begin',id,cache:ids.get(file),size:file.size,config:JSON.stringify(config)};
   try{
    if(file instanceof File&&typeof native.postMessageWithAdditionalObjects==='function'){
     try{native.postMessageWithAdditionalObjects(request,[file]);return}catch{}
    }
    native.postMessage(request)
   }catch(error){done(error)}
  })
 }
 // The standalone HTML keeps a lower-resolution route using its bundled
 // cutout model and the existing video worker. It never replaces a v3 track.
 async function quick(asset,cfg,notify,signal){
  if(!cfg.box)throw Error('原片续算请打开 RIFT-Local.exe');
  const start=performance.now(),{origin,first,last}=cfg;
  const scale=Math.min(1,768/Math.max(cfg.w,cfg.h),Math.sqrt(262144/(cfg.w*cfg.h)));
  const w=Math.max(16,Math.floor(cfg.w*scale)),h=Math.max(16,Math.floor(cfg.h*scale));
  const reader=createVideoReader(false);
  let session=SubjectUI.session(),cpu=false;
  const close=()=>session.close();
  signal.addEventListener('abort',close,{once:true});
  const ctx=new OffscreenCanvas(w,h).getContext('2d',{willReadFrequently:true});
  const count=last-first+1,rows=[];
  async function pixels(n){
   signal.throwIfAborted();
   const img=await reader.read(asset,n);
   signal.throwIfAborted();
   ctx.drawImage(img,0,0,w,h);
   return ctx.getImageData(0,0,w,h).data
  }
  function add(row){
   signal.throwIfAborted();rows.push(row);
   notify({sample:row,version:2,w,h,message:'快速跟踪 · '+rows.length+' / '+count,progress:rows.length/count})
  }
  try{
   const source=await pixels(origin);
   const box=cfg.box.map((v,i)=>v/(i%2?cfg.h:cfg.w));
   notify({message:'正在分离选框内的主体',progress:.01});
   const base=LocalCut.suggest(source,w,h,box);
   add([origin,'anchor',100,VM.pack(base.runs)]);
   const infer=(pixels,anchor)=>session.run({kind:'video',w,h,pixels,anchor,cpu},['encodeNet','segmentNet','storeNet']);
   let device='CPU';
   for(const direction of [1,-1]){
    const target=direction===1?last:first;
    if(target===origin)continue;
    let init;
    try{init=await infer(source,base.runs)}
    catch(e){
     signal.throwIfAborted();
     if(cpu||!/webgpu|OrtRun|backend|device|GPU|shader|超时/i.test(e.message))throw e;
     notify({message:'显卡初始化失败，正在改用 CPU'});
     close();session=SubjectUI.session();cpu=true;
     init=await infer(source,base.runs)
    }
    device=init.gpu?'WebGPU':'CPU';
    const batch=direction===1?1:12;
    for(let i=origin+direction;(target-i)*direction>=0;i+=direction*batch){
     const chunk=[];
     for(let j=Math.max(first,i-batch+1);j<=i;j++)chunk.push([j,await pixels(j)]);
     for(const [n,p] of chunk.reverse()){
      const r=await infer(p);
      add([n,r.state,r.score,VM.pack(r.runs)])
     }
    }
   }
   const track={v:2,w,h,samples:rows.sort((a,b)=>a[0]-b[0])};
   if(!VM.valid(track)||rows.length!==count)throw Error('快速跟踪数据不完整，请缩短范围');
   return {track,report:{device,seconds:(performance.now()-start)/1000,count}}
  }finally{signal.removeEventListener('abort',close);close();await reader.close()}
 }
 return {local,analyze,revise,anchor,release}
})();
