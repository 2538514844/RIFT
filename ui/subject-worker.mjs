// Installed after the bundled runtime inside an isolated worker.
function installSubjectModel(ort){
 let session;
 self.onmessage=async({data:{model,wasm,pixels}})=>{
  try{
   if(!session){
    ort.env.wasm.numThreads=1;
    ort.env.wasm.proxy=false;
    ort.env.wasm.wasmBinary=wasm;
    session=await ort.InferenceSession.create(model,{executionProviders:['wasm']})
   }
   const n=320*320,src=new Float32Array(3*n);
   const mean=[.485,.456,.406],std=[.229,.224,.225];
   let peak=1;
   for(let j=0;j<n;j++)peak=Math.max(peak,pixels[j*4],pixels[j*4+1],pixels[j*4+2]);
   for(let c=0;c<3;c++)for(let j=0;j<n;j++)src[c*n+j]=(pixels[4*j+c]/peak-mean[c])/std[c];
   const input=new ort.Tensor('float32',src,[1,3,320,320]),name=session.outputNames[0];
   const result=await session.run({[session.inputNames[0]]:input},[name]);
   const alpha=result[name].data;
   let min=1,max=0;
   for(const a of alpha){min=Math.min(min,a);max=Math.max(max,a)}
   if(!(max-min>.05))throw Error('画面缺少清晰的主体，请缩小识别范围');
   const map=Uint8Array.from(alpha,a=>Math.round(255*(a-min)/(max-min)));
   self.postMessage({map},[map.buffer])
  }catch(e){self.postMessage({error:String(e.message||e).slice(0,180)})}
 }
}
