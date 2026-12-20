// Only the embedded worker, weights and WebAssembly module are accepted.
// They are decoded lazily, never from project data, a preset or a URL.
const SubjectUI=(()=>{
 let active=null;
 const available=()=>!!($('subjectNet')&&globalThis.Worker&&globalThis.WebAssembly&&globalThis.DecompressionStream);
 async function unpack(id){
  const text=$(id).textContent;
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(text):Uint8Array.from(atob(text),s=>s.charCodeAt(0));
  const raw=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(raw).arrayBuffer())
 }
 function stop(){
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
   if(job===active)stop();
   throw err
  }finally{clearTimeout(job.timer);job.reject=null}
 }
 return {infer,stop,available}
})();
