// Only the embedded worker, weights and WebAssembly module are accepted.
// They are decoded lazily, never from project data, a preset or a URL.
const SubjectUI=(()=>{
 let active=null;
 const cuts=new Set();
 const available=()=>!!($('subjectNet')&&globalThis.Worker&&globalThis.WebAssembly&&globalThis.DecompressionStream);
 async function unpack(id){
  const text=$(id).textContent;
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(text):Uint8Array.from(atob(text),s=>s.charCodeAt(0));
  const raw=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(raw).arrayBuffer())
 }
 function stop(){
  for(const cancel of cuts)cancel();
  promptJob?.close();promptJob=null;
  stopModel()
 }
 let promptJob;
 // Only use immutable code and weights embedded by the builder. One request
 // at a time bounds memory and makes cancellation discard the whole session.
 function session(){
  let closed=false,worker,url,pending;
  const loaded=new Set();
  const cancelled=()=>new DOMException('已取消','AbortError');
  function close(){
   closed=true;worker?.terminate();
   if(url)URL.revokeObjectURL(url);
   pending?.(cancelled())
  }
  async function run(input,models=[],transfer=[]){
   if(closed)throw cancelled();
   if(pending)throw Error('正在分析上一帧');
   const send={...input},files=models.filter(id=>!loaded.has(id));
   if(!worker)files.push('videoWorker','subjectWasm');
   if(files.some(id=>!$(id))||!globalThis.Worker||!globalThis.DecompressionStream)
    throw Error('当前环境无法启动离线分割模型');
   const bytes=await Promise.all(files.map(unpack));
   if(closed)throw cancelled();
   for(const [i,id] of files.entries()){
    if(id==='videoWorker'){
     url=URL.createObjectURL(new Blob([bytes[i]],{type:'text/javascript'}));
     worker=new Worker(url,{name:'RIFT 交互式分割'})
    }else{
     send[id]=bytes[i];transfer.push(bytes[i].buffer);loaded.add(id)
    }
   }
   let timer;
   try{
    return await new Promise((resolve,reject)=>{
     pending=reject;
     timer=setTimeout(()=>reject(Error('本机分割超时')),45000);
     worker.onerror=e=>{e.preventDefault();reject(Error(e.message||'离线分割加载失败'))};
     worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data);
     worker.postMessage(send,transfer)
    })
   }catch(e){close();throw e}
   finally{clearTimeout(timer);pending=null}
  }
  return {run,close}
 }
 async function prompt(pixels,w,h,points,prior,focus){
  const job=promptJob??=session();
  try{return (await job.run({kind:'click',pixels,w,h,points,prior,focus},['clickNet'])).region}
  catch(e){if(promptJob===job)promptJob=null;throw e}
 }
 function stopModel(){
  const job=active;active=null;
  if(!job)return;
  clearTimeout(job.timer);job.worker?.terminate();
  if(job.url)URL.revokeObjectURL(job.url);
  job.reject?.(new DOMException('已取消','AbortError'))
 }
 async function infer(pixels,w,h,bounds=[0,0,1,1]){
  if(!available())throw Error('当前环境无法启动本机模型');
  if(active?.reject)throw Error('正在识别');
  const job=active??={};
  let init={},transfer=[];
  try{
   if(!job.worker){
    const [code,model,wasm]=await Promise.all(['subjectWorker','subjectNet','subjectWasm'].map(unpack));
    if(job!==active)throw new DOMException('已取消','AbortError');
    job.url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    job.worker=new Worker(job.url,{name:'RIFT U2NetP'});
    init={model,wasm};transfer=[model.buffer,wasm.buffer]
   }
   const [l,t,r,b]=bounds;
   const source=new OffscreenCanvas(w,h);
   source.getContext('2d').putImageData(new ImageData(pixels,w,h),0,0);
   const view=new OffscreenCanvas(320,320).getContext('2d',{willReadFrequently:true});
   view.imageSmoothingQuality='high';
   view.drawImage(source,l*w,t*h,(r-l)*w,(b-t)*h,0,0,320,320);
   const input=view.getImageData(0,0,320,320).data;
   return await new Promise((resolve,reject)=>{
    job.reject=reject;
    job.timer=setTimeout(()=>reject(Error('本机模型超时')),30000);
    job.worker.onerror=e=>{e.preventDefault();reject(Error(e.message||'本机模型加载失败'))};
    job.worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.map);
    job.worker.postMessage({...init,pixels:input},[...transfer,input.buffer])
   })
  }catch(err){
   if(job===active)stopModel();
   throw err
  }finally{clearTimeout(job.timer);job.reject=null}
 }
 async function segment(pixels,w,h,input){
  if(!$('selectWorker')||!globalThis.Worker||!globalThis.DecompressionStream){
   if(input.near)return MotionCut.predict(pixels,w,h,input.near);
   return LocalCut.suggest(pixels,w,h,[0,0,1,1],input.map)
  }
  let url,worker,timer,abort;
  const cancel=()=>{cuts.delete(cancel);abort?.(new DOMException('已取消','AbortError'))};
  cuts.add(cancel);
  try{
   const bytes=await unpack('selectWorker');
   if(!cuts.has(cancel))throw new DOMException('已取消','AbortError');
   url=URL.createObjectURL(new Blob([bytes],{type:'text/javascript'}));
   worker=new Worker(url,{name:'RIFT 主体轮廓'});
   return await new Promise((resolve,reject)=>{
    abort=reject;
    timer=setTimeout(()=>reject(Error('主体轮廓分析超时')),20000);
    worker.onerror=e=>{e.preventDefault();reject(Error(e.message||'轮廓分析失败'))};
    worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.result);
    worker.postMessage({pixels,w,h,...input},input.near?.map(a=>a.buffer)||[])
   })
  }finally{
   cuts.delete(cancel);clearTimeout(timer);worker?.terminate();
   if(url)URL.revokeObjectURL(url)
  }
 }
 return {infer,segment,stop,available,prompt,session,refineWorker:()=>unpack('refineWorker')}
})();
