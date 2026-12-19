// Keep a small, reusable set of low-resolution JPEGs. Never decode a full strip per frame.
const thumbnails=(()=>{
 const cache=new Map();
 let work=[],busy=false;
 function apply(img,url,frame){
  img.src=url;img.dataset.frame=frame
 }
 async function fill(asset,jobs){
  const input=MediaFiles.inputFor(asset.file);
  try{
   const sink=new Mediabunny.CanvasSink(await input.getPrimaryVideoTrack(),{width:160,height:90,fit:'cover',poolSize:1});
   const frames=[...jobs.keys()].sort((a,b)=>a-b);
   let i=0;
   for await(const result of sink.canvasesAtTimestamps(frames.map(n=>asset.origin+(n+.5)/(asset.fps||FPS)))){
    const frame=frames[i++],{key,imgs}=jobs.get(frame);
    if(!imgs[0].isConnected)break;
    if(!result||Math.round((result.timestamp-asset.origin)*(asset.fps||FPS))!==frame)continue;
    const url=await MediaFiles.thumbnail(result.canvas);
    if(!imgs[0].isConnected)break;
    cache.set(key,url);if(cache.size>240)cache.delete(cache.keys().next().value);
    for(const img of imgs)apply(img,url,frame)
   }
  }finally{input.dispose()}
 }
 async function run(){
  busy=true;
  while(work.length){
   try{await fill(...work.shift())}catch(error){console.warn('缩略图读取失败',error)}
  }
  busy=false
 }
 let sequence=0;
 const ids=new WeakMap();
 function mount(){
  const groups=new Map();
  for(const strip of all('.strip')){
   const asset=pool[+strip.dataset.src];
   if(!ids.has(asset))ids.set(asset,++sequence);
   const count=strip.children.length,frames=strip.dataset.frames?.split(',').map(Number);
   for(let i=0;i<count;i++){
    const img=strip.children[i];
    img.src=asset.src;
    if(asset.kind!=='video')continue;
    const frame=frames?.[i]??+strip.dataset.start+Math.floor(+strip.dataset.duration*i/count);
    const key=ids.get(asset)+'-'+frame;
    if(cache.has(key)){apply(img,cache.get(key),frame);continue}
    if(!groups.has(asset))groups.set(asset,new Map());
    const jobs=groups.get(asset);
    if(!jobs.has(frame))jobs.set(frame,{key,imgs:[]});
    jobs.get(frame).imgs.push(img)
   }
  }
  work=Array.from(groups);
  if(!busy)run()
 }
 return {mount,clear(){cache.clear();work=[]},get size(){return cache.size}}
})();
